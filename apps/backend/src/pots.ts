/**
 * Savings pots: the money in a savings account, divided over what it is for. A goal can be kept in
 * a savings account, and a pot sets money apart there without a target (a buffer, the taxes).
 * What is in no pot is free. Nothing moves at the bank: the pots are the user's own division.
 */
import type { PotAccount, PotsAnswer, PotView } from '@patpfm/api-contract';
import type { Client } from './db.js';
import { t } from './i18n.js';
import { money } from './values.js';

export interface PotRow extends PotView {
  /** The savings account it is in; null for a goal that is kept in none. */
  accountId: string | null;
}
export interface Ref {
  kind: 'goal' | 'pot';
  id: string;
}

/** A problem the user can solve; `status` is how the route answers it. */
export class PotError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400,
    readonly field?: string,
  ) {
    super(message);
  }
}

const view = ({ kind, id, name, balance, target }: PotRow): PotView => ({ kind, id, name, balance, target });

/** Each savings account with its pots and what is left free, and the goals that are in no account. */
export function arrange(accounts: { id: string; name: string; balance: number }[], rows: PotRow[]): PotsAnswer {
  const known = new Set(accounts.map((a) => a.id));
  return {
    accounts: accounts.map((a): PotAccount => {
      const pots = rows.filter((r) => r.accountId === a.id);
      const inPots = pots.reduce((sum, p) => sum + p.balance, 0);
      return {
        ...a,
        inPots,
        free: Math.max(0, a.balance - inPots),
        short: Math.max(0, inPots - a.balance),
        pots: pots.map(view),
      };
    }),
    loose: rows.filter((r) => r.kind === 'goal' && !(r.accountId && known.has(r.accountId))).map(view),
  };
}

const savingsAccounts = async (c: Pick<Client, 'query'>, userId: string, id?: string, lock = false) =>
  (
    await c.query(
      `SELECT id, name, balance::float8 AS balance FROM account
        WHERE user_id = $1 AND status = 'active' AND type = 'savings' AND is_own ${id ? 'AND id = $2' : ''}
        ORDER BY name, id ${lock ? 'FOR UPDATE' : ''}`,
      id ? [userId, id] : [userId],
    )
  ).rows as { id: string; name: string; balance: number }[];

const rows = async (c: Pick<Client, 'query'>, userId: string) =>
  (
    await c.query(
      `SELECT 'goal' AS kind, id, name, balance::float8 AS balance, target_amount::float8 AS target, account_id AS "accountId", 0 AS o
         FROM goal WHERE user_id = $1 AND status = 'active'
       UNION ALL
       SELECT 'pot', id, name, balance::float8, NULL, account_id, 1 FROM pot WHERE user_id = $1
       ORDER BY o, name, id`,
      [userId],
    )
  ).rows.map(({ o: _o, ...r }) => r) as PotRow[];

export const pots = async (c: Pick<Client, 'query'>, userId: string): Promise<PotsAnswer> =>
  arrange(await savingsAccounts(c, userId), await rows(c, userId));

/** The savings account of this user, locked so two changes to its pots go one after the other. */
async function account(c: Client, userId: string, accountId: string): Promise<PotAccount> {
  const [a] = await savingsAccounts(c, userId, accountId, true);
  if (!a) throw new PotError(t('Choose one of your savings accounts'), 404, 'accountId');
  return arrange([a], await rows(c, userId)).accounts[0]!;
}

export async function createPot(c: Client, userId: string, accountId: string, name: string, amount: number) {
  const a = await account(c, userId, accountId);
  if (amount > a.free)
    throw new PotError(
      a.free
        ? t('{amount} in {account} is not in a pot yet: that is the most you can put in', {
            amount: money(a.free),
            account: a.name,
          })
        : t('All the money in {account} is in a pot already', { account: a.name }),
      400,
      'amount',
    );
  await c.query(`INSERT INTO pot (user_id, account_id, name, balance) VALUES ($1, $2, $3, $4)`, [
    userId,
    accountId,
    name.trim(),
    amount,
  ]);
}

export const renamePot = async (c: Client, userId: string, id: string, name: string) =>
  !!(await c.query(`UPDATE pot SET name = $3 WHERE user_id = $1 AND id = $2`, [userId, id, name.trim()])).rowCount;

/** Takes the pot away; what was in it is in no pot again. */
export const removePot = async (c: Client, userId: string, id: string) =>
  !!(await c.query(`DELETE FROM pot WHERE user_id = $1 AND id = $2`, [userId, id])).rowCount;

/** Keeps a goal in a savings account, or in none. False when the goal is not this user's. */
export async function keepGoal(c: Client, userId: string, goalId: string, accountId: string | null) {
  if (accountId) await account(c, userId, accountId);
  return !!(
    await c.query(`UPDATE goal SET account_id = $3 WHERE user_id = $1 AND id = $2 AND status = 'active'`, [
      userId,
      goalId,
      accountId,
    ])
  ).rowCount;
}

/**
 * Moves an amount inside one savings account: between two pots, or between a pot and the money that
 * is in no pot (null). Answers whether a goal changed, so the caller can look at its milestones.
 */
export async function move(
  c: Client,
  userId: string,
  accountId: string,
  from: Ref | null,
  to: Ref | null,
  amount: number,
): Promise<boolean> {
  const a = await account(c, userId, accountId);
  const find = (r: Ref | null, field: string) => {
    if (!r) return null;
    const p = a.pots.find((p) => p.kind === r.kind && p.id === r.id);
    if (!p) throw new PotError(t('That is not in {account}', { account: a.name }), 404, field);
    return p;
  };
  const source = find(from, 'from');
  const target = find(to, 'to');
  if (source === target) throw new PotError(t('Choose two different places'), 400, 'to');
  const available = source ? source.balance : a.free;
  if (amount > available)
    throw new PotError(
      source
        ? t('There is {amount} in {pot}: that is the most you can take out', {
            amount: money(available),
            pot: source.name,
          })
        : available
          ? t('{amount} in {account} is not in a pot: that is the most you can put in', {
              amount: money(available),
              account: a.name,
            })
          : t('All the money in {account} is in a pot already', { account: a.name }),
      400,
      'amount',
    );
  const change = (p: PotView, by: number) =>
    c.query(`UPDATE ${p.kind === 'goal' ? 'goal' : 'pot'} SET balance = balance + $3 WHERE user_id = $1 AND id = $2`, [
      userId,
      p.id,
      by,
    ]);
  if (source) await change(source, -amount);
  if (target) await change(target, amount);
  return source?.kind === 'goal' || target?.kind === 'goal';
}
