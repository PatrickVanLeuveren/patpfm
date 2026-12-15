/**
 * What someone owns and owes, in one list: the accounts, the investment plans, the home, the
 * mortgage and the loans the app already knows, and what the user adds for everything it cannot
 * see: crypto, savings elsewhere, a car, study debt, pay-later. Figures only, no judgement.
 */
import type { Day } from './dates.js';
import type { Client } from './db.js';
import { loansOf } from './loans.js';
import { mortgageBook } from './mortgagebook.js';
import { portfolio } from './portfolio.js';

type Db = Pick<Client, 'query'>;
export type Side = 'asset' | 'debt';
export type Source = 'accounts' | 'investments' | 'home' | 'mortgage' | 'loans' | 'own';

/** What a user can add, per side, with the words the app shows. */
export const OWN_TYPES: Record<Side, { type: string; label: string }[]> = {
  asset: [
    { type: 'crypto', label: 'Crypto' },
    { type: 'investments', label: 'Investments elsewhere' },
    { type: 'savings', label: 'Savings elsewhere' },
    { type: 'vehicle', label: 'A car or other vehicle' },
    { type: 'other', label: 'Something else you own' },
  ],
  debt: [
    { type: 'study', label: 'Study debt' },
    { type: 'pay_later', label: 'Pay later' },
    { type: 'credit_card', label: 'Credit card' },
    { type: 'family', label: 'Borrowed from family or friends' },
    { type: 'other', label: 'Something else you owe' },
  ],
};

export interface WorthLine {
  id: string | null;
  source: Source;
  type: string;
  name: string;
  amount: number;
  note: string | null;
  valuedOn: Day | null;
  link: string | null;
}
export interface OwnItem {
  side: Side;
  type: string;
  name: string;
  amount: number;
}

export class WorthError extends Error {
  constructor(
    message: string,
    public field: 'type' | 'name',
  ) {
    super(message);
  }
}

/** What is accepted as something a user adds. */
export function readItem(b: OwnItem): OwnItem {
  const name = b.name.trim().replace(/\s+/g, ' ');
  if (!name) throw new WorthError('Give it a name', 'name');
  if (!OWN_TYPES[b.side].some((t) => t.type === b.type))
    throw new WorthError('Choose what kind of thing it is', 'type');
  return { side: b.side, type: b.type, name, amount: b.amount };
}

const line = (
  source: Source,
  type: string,
  name: string,
  amount: number,
  more: Partial<WorthLine> = {},
): WorthLine => ({
  id: null,
  source,
  type,
  name,
  amount: Math.round(amount),
  note: null,
  valuedOn: null,
  link: null,
  ...more,
});

/** The two sides with their totals: largest first, nothing of 0, pure so it can be tested without a database. */
export function balanceSheet(assets: WorthLine[], debts: WorthLine[]) {
  const tidy = (xs: WorthLine[]) =>
    xs.filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  const sum = (xs: WorthLine[]) => xs.reduce((a, x) => a + x.amount, 0);
  const a = tidy(assets),
    d = tidy(debts);
  return { assets: a, debts: d, totalAssets: sum(a), totalDebts: sum(d), net: sum(a) - sum(d) };
}

/** An account as a line: what is on it is owned, what it is in the red is owed. */
export function accountLine(a: { name: string; type: string; balance: number }): { side: Side; line: WorthLine } {
  return a.balance >= 0
    ? { side: 'asset', line: line('accounts', a.type === 'current' ? 'payment' : a.type, a.name, a.balance) }
    : {
        side: 'debt',
        line: line('accounts', a.type === 'credit_card' ? 'credit_card' : 'overdrawn', a.name, -a.balance, {
          note: a.type === 'credit_card' ? 'What is on the card' : 'In the red',
        }),
      };
}

export async function netWorth(c: Db, userId: string, t: Day) {
  const assets: WorthLine[] = [],
    debts: WorthLine[] = [];
  const accounts = await c.query<{ name: string; type: string; balance: number }>(
    `SELECT name, type, balance FROM account WHERE user_id = $1 AND status = 'active' AND is_own AND balance IS NOT NULL ORDER BY name`,
    [userId],
  );
  for (const a of accounts.rows) {
    const x = accountLine(a);
    (x.side === 'asset' ? assets : debts).push(x.line);
  }
  // An investment plan: at today's prices when the app knows the funds, else the user's own figure, else what went in.
  for (const p of (await portfolio(c, userId, t)).plans)
    assets.push(
      p.value != null
        ? line('investments', 'investments', p.name, p.value, { note: "At today's prices", link: 'investments' })
        : p.yours
          ? line('investments', 'investments', p.name, p.yours.value, {
              note: 'Your own figure',
              valuedOn: p.yours.on ?? null,
              link: 'investments',
            })
          : line('investments', 'investments', p.name, p.putIn, { note: 'What you put in', link: 'investments' }),
    );
  const book = await mortgageBook(c, userId, t);
  if (book.home)
    assets.push(
      line('home', 'home', book.home.name, book.home.marketValue, {
        note: { appraisal: 'Appraised', woz: 'The WOZ value', own_estimate: 'Your own estimate' }[book.home.valuation],
        valuedOn: book.home.valuedOn,
        link: 'mortgage',
      }),
    );
  if (book.totals.savings > 0)
    assets.push(
      line('mortgage', 'mortgage_savings', 'Built up to repay the mortgage', book.totals.savings, { link: 'mortgage' }),
    );
  if (book.totals.balance > 0)
    debts.push(line('mortgage', 'mortgage', 'Mortgage', book.totals.balance, { link: 'mortgage' }));
  for (const l of await loansOf(c, userId))
    debts.push(line('loans', l.view.kind, l.name, l.view.balance, { link: `recurring/${l.id}` }));
  const own = await c.query<OwnItem & { id: string; valuedOn: Day }>(
    `SELECT id, side, type, name, amount, valued_on AS "valuedOn" FROM worth_item WHERE user_id = $1`,
    [userId],
  );
  for (const o of own.rows)
    (o.side === 'asset' ? assets : debts).push(
      line('own', o.type, o.name, o.amount, { id: o.id, note: 'Your own figure', valuedOn: o.valuedOn }),
    );
  return { ...balanceSheet(assets, debts), types: OWN_TYPES };
}

export async function addItem(c: Db, userId: string, t: Day, i: OwnItem) {
  await c.query(
    `INSERT INTO worth_item (user_id, side, type, name, amount, valued_on) VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, i.side, i.type, i.name, i.amount, t],
  );
}

/** A new figure is a figure of today. False when the item is not the user's. */
export async function changeItem(c: Db, userId: string, t: Day, id: string, i: OwnItem) {
  const r = await c.query(
    `UPDATE worth_item SET side = $3, type = $4, name = $5, amount = $6, valued_on = CASE WHEN amount = $6 THEN valued_on ELSE $7::date END
      WHERE user_id = $1 AND id = $2`,
    [userId, id, i.side, i.type, i.name, i.amount, t],
  );
  return !!r.rowCount;
}

export const removeItem = async (c: Db, userId: string, id: string) =>
  !!(await c.query(`DELETE FROM worth_item WHERE user_id = $1 AND id = $2`, [userId, id])).rowCount;
