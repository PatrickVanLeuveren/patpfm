import { type Client } from './db.js';
import { addDays, diffDays, type Day } from './dates.js';
import { applyRollup } from './ledger.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { categoryByPath, UNCATEGORISED } from './reference.js';
import { checkIban, compareNames, formatIban, MAX_AMOUNT } from './payments.js';
import { isDay, money } from './values.js';
import { plural, t } from './i18n.js';

/**
 * Payment requests: a payment split over people. The user's own share is what counts in categories;
 * each other share is money someone is expected to pay back. It shows as expected income in the
 * outlook (free to spend does not count on it until it arrives), is recognised when it comes in,
 * and the user is reminded to ask again when it does not. The app never contacts the other person:
 * the user sends the reminder, with a text the app writes.
 */

/** How many days after the expected date a share stops being expected in the outlook. */
export const EXPECTED_FOR_DAYS = 14;
/** The second reminder, this many days after the first. */
export const SECOND_REMINDER_DAYS = 7;
const MAX_SHARES = 20;

export class SplitError extends Error {
  constructor(
    message: string,
    public field: string,
  ) {
    super(message);
  }
}
export interface ShareInput {
  name: string;
  amount: number;
  iban: string | null;
}
export interface Split {
  shares: ShareInput[];
  expectedOn: Day;
  note: string | null;
}

/**
 * Reads a split: up to twenty people, each with a name and an amount (cents), optionally an IBAN.
 * Together they may be at most the payment (`room`): what is left is the user's own share.
 */
export function readSplit(v: unknown, room: number, today: Day): Split {
  const b = (v ?? {}) as { shares?: unknown; expectedOn?: unknown; note?: unknown };
  if (!Array.isArray(b.shares) || !b.shares.length)
    throw new SplitError(t('Add at least one person who pays you back'), 'shares');
  if (b.shares.length > MAX_SHARES) throw new SplitError(t('At most {n} people', { n: MAX_SHARES }), 'shares');
  const shares = b.shares.map((x, i): ShareInput => {
    const s = (x ?? {}) as { name?: unknown; amount?: unknown; iban?: unknown };
    const name = typeof s.name === 'string' ? s.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 60)
      throw new SplitError(t('Person {n}: give a name of at most 60 characters', { n: i + 1 }), `shares[${i}].name`);
    if (typeof s.amount !== 'number' || !Number.isInteger(s.amount) || s.amount <= 0 || s.amount > MAX_AMOUNT)
      throw new SplitError(t('{name}: the amount must be more than €0', { name }), `shares[${i}].amount`);
    let iban: string | null = null;
    if (typeof s.iban === 'string' && s.iban.trim()) {
      const ib = checkIban(s.iban);
      if (!ib.ok) throw new SplitError(t('{name}: {problem}', { name, problem: ib.error }), `shares[${i}].iban`);
      iban = ib.iban;
    }
    return { name, amount: s.amount, iban };
  });
  const sum = shares.reduce((a, s) => a + s.amount, 0);
  if (sum > room)
    throw new SplitError(
      t('Together that is {sum}, more than the {room} that can be shared', { sum: money(sum), room: money(room) }),
      'shares',
    );
  if (!isDay(b.expectedOn) || b.expectedOn < today || b.expectedOn > addDays(today, 180))
    throw new SplitError(t('Expected back by must be a date from today up to half a year ahead'), 'expectedOn');
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 80) : null;
  return { shares, expectedOn: b.expectedOn, note };
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
/**
 * Whether an incoming payment's name is the person of a share. People are entered by first name, banks
 * give the full name: "Sam" fits "Sam de Jong" and "S. de Jong" fits "Sam de Jong".
 */
export function nameFits(share: string, counterparty: string | null): boolean {
  if (!counterparty) return false;
  if (compareNames(share, counterparty) !== 'no_match') return true;
  const s = plain(share),
    c = plain(counterparty);
  return (
    s.length > 0 &&
    s.every((w) => c.some((x) => x === w || (w.length === 1 && x.startsWith(w)) || (x.length === 1 && w.startsWith(x))))
  );
}

/** Sets what others pay back on a payment from its shares, and moves the rollups with it. */
export async function setShared(c: Client, userId: string, transactionId: string) {
  await applyRollup(c, userId, [transactionId], -1);
  await c.query(
    `UPDATE transaction SET shared_out = (SELECT coalesce(sum(amount), 0) FROM payment_share WHERE transaction_id = $2 AND user_id = $1 AND status IN ('open','paid')),
            is_split = EXISTS (SELECT 1 FROM payment_share WHERE transaction_id = $2 AND user_id = $1), updated_at = now() WHERE user_id = $1 AND id = $2`,
    [userId, transactionId],
  );
  await applyRollup(c, userId, [transactionId], 1);
  await c.query(`DELETE FROM spend_daily WHERE user_id = $1 AND txn_count = 0`, [userId]);
  await c.query(`DELETE FROM spend_monthly WHERE user_id = $1 AND txn_count = 0`, [userId]);
  await c.query(`UPDATE app_user SET data_version = data_version + 1 WHERE id = $1`, [userId]);
}

/** Puts an incoming payment under *Paid back to you* (a transfer, so not income), unless the user chose its category. */
export async function markPaidBack(c: Client, userId: string, transactionId: string, on: boolean) {
  const cat = categoryByPath(on ? 'transfers.paid_back' : UNCATEGORISED);
  if (!cat) return;
  const r = (
    await c.query(`SELECT category_source FROM transaction WHERE user_id = $1 AND id = $2`, [userId, transactionId])
  ).rows[0];
  if (!r || (r.category_source === 'user' && on)) return;
  await applyRollup(c, userId, [transactionId], -1);
  await c.query(
    `UPDATE transaction SET category_id = $3, category_source = 'system', updated_at = now() WHERE user_id = $1 AND id = $2`,
    [userId, transactionId, cat.id],
  );
  await applyRollup(c, userId, [transactionId], 1);
}

/** Open shares as expected incomes: on their date, or today once that passed, until two weeks after it. */
export async function applyShares(c: Client, userId: string, today: Day) {
  await c.query(`DELETE FROM forecast_item WHERE user_id = $1 AND source = 'payment_request'`, [userId]);
  const cat = categoryByPath('transfers.paid_back');
  await c.query(
    `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source, category_id, certainty, status, label, share_id)
     SELECT p.user_id, x.account_id, greatest(p.expected_on, $2::date), p.amount, p.amount, p.amount, x.currency, 'payment_request', $4, 0.6, 'expected', p.name || ' pays you back', p.id
     FROM payment_share p JOIN transaction x ON x.id = p.transaction_id AND x.user_id = p.user_id
     WHERE p.user_id = $1 AND p.status = 'open' AND p.expected_on >= $2::date - $3::int`,
    [userId, today, EXPECTED_FOR_DAYS, cat?.id ?? null],
  );
}

/**
 * Recognises repayments: an incoming payment of exactly the amount of an open share, after the
 * payment that was split, from the same account number or a name that fits (in the name or the
 * description). Anything less sure is only offered to the user to link (a wrong link is worse than a
 * click). A payment the user said is not theirs is never linked again.
 * Returns the shares that were paid.
 */
export async function matchRepayments(
  c: Client,
  userId: string,
): Promise<{ id: string; name: string; amount: number; date: Day; what: string; transactionId: string }[]> {
  const open = (
    await c.query(
      `SELECT p.id, p.name, p.iban, p.amount::float8 AS amount, p.transaction_id, p.not_matches, x.booking_date AS paid_on, ${WHAT} AS what
     FROM payment_share p JOIN transaction x ON x.id = p.transaction_id AND x.user_id = p.user_id LEFT JOIN merchant m ON m.id = x.merchant_id
     WHERE p.user_id = $1 AND p.status = 'open' ORDER BY p.created_at`,
      [userId],
    )
  ).rows;
  if (!open.length) return [];
  const incoming = (
    await c.query(
      `SELECT t.id, t.amount::float8 AS amount, t.booking_date AS date, t.counterparty_name AS name, t.counterparty_account AS iban, t.description
     FROM transaction t WHERE t.user_id = $1 AND t.amount > 0 AND t.status = 'booked' AND NOT t.is_internal_transfer AND t.recurring_series_id IS NULL
       AND t.booking_date >= (SELECT min(x.booking_date) FROM payment_share p JOIN transaction x ON x.id = p.transaction_id WHERE p.user_id = $1 AND p.status = 'open')
       AND NOT EXISTS (SELECT 1 FROM payment_share s WHERE s.user_id = $1 AND s.settled_transaction_id = t.id)`,
      [userId],
    )
  ).rows;
  const used = new Set<string>(),
    paid = [];
  for (const s of open) {
    const same = incoming.filter(
      (t) => !used.has(t.id) && !(s.not_matches ?? []).includes(t.id) && t.amount === s.amount && t.date >= s.paid_on,
    );
    // A payment request app pays from its own account, with the payer's name in the description.
    const byWho = same.filter(
      (t) =>
        (s.iban && t.iban && t.iban.replace(/\s/g, '').toUpperCase() === s.iban) ||
        nameFits(s.name, t.name) ||
        nameFits(s.name, t.description),
    );
    const hit = byWho[0];
    if (!hit) continue;
    used.add(hit.id);
    await c.query(
      `UPDATE payment_share SET status = 'paid', settled_transaction_id = $3, settled_on = $4, updated_at = now() WHERE user_id = $1 AND id = $2`,
      [userId, s.id, hit.id, hit.date],
    );
    await markPaidBack(c, userId, hit.id, true);
    paid.push({ id: s.id, name: s.name, amount: s.amount, date: hit.date as Day, what: s.what, transactionId: hit.id });
  }
  return paid;
}

/** What a split payment was for: the note, else the merchant or the description. */
export const WHAT = `coalesce(p.note, nullif(m.display_name, 'Unknown'), initcap(x.counterparty_name), x.description)`;

export const SHARE_DUE_RULE: RuleInput = {
  name: 'Someone has not paid you back yet',
  trigger: { type: 'event', event: 'payment_request_due' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: '{{name}} has not paid you back yet 🔔', body: '{{amount}} for {{what}} {{when}}. {{advice}}' },
};
export const SHARE_PAID_RULE: RuleInput = {
  name: 'Someone paid you back',
  trigger: { type: 'event', event: 'payment_request_paid' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: '{{name}} paid you back {{amount}} ✅', body: 'For {{what}}. {{left}}' },
};

/** Two reminders for a share that is not paid: on the day it was expected and a week later. */
export async function remindShares(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT p.id, p.name, p.amount::float8 AS amount, p.expected_on, ${WHAT} AS what
     FROM payment_share p JOIN transaction x ON x.id = p.transaction_id AND x.user_id = p.user_id LEFT JOIN merchant m ON m.id = x.merchant_id
     WHERE p.user_id = $1 AND p.status = 'open' AND p.expected_on <= $2 AND p.expected_on >= $2::date - $3::int`,
      [userId, today, SECOND_REMINDER_DAYS * 2],
    )
  ).rows;
  const subjects = [];
  for (const r of rows) {
    const late = diffDays(today, r.expected_on);
    const stage = late < SECOND_REMINDER_DAYS ? 'r1' : late <= SECOND_REMINDER_DAYS * 2 ? 'r2' : null;
    if (!stage) continue;
    subjects.push({
      id: r.id,
      name: r.name,
      amount: r.amount,
      date: r.expected_on as Day,
      key: stage,
      vars: {
        what: r.what,
        when:
          stage === 'r1'
            ? late === 0
              ? t('was expected today')
              : late === 1
                ? t('was expected yesterday')
                : t('was expected {n} days ago', { n: late })
            : t('is still open after {n} days', { n: late }),
        advice:
          stage === 'r1'
            ? t('Send them a reminder: Pay → Owed to you writes the text for you.')
            : t('Send one more reminder, or let it go if it will not come; then it counts as your own spending.'),
      },
    });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'payment_request_due', SHARE_DUE_RULE);
  return evaluateRules(c, userId, today, 'payment_request_due', subjects);
}

async function paidNudges(c: Client, userId: string, today: Day, paid: Awaited<ReturnType<typeof matchRepayments>>) {
  if (!paid.length) return;
  const left = (
    await c.query(
      `SELECT count(*)::int AS n, coalesce(sum(amount), 0)::float8 AS v FROM payment_share WHERE user_id = $1 AND status = 'open'`,
      [userId],
    )
  ).rows[0];
  await ensureRule(c, userId, 'payment_request_paid', SHARE_PAID_RULE);
  await evaluateRules(
    c,
    userId,
    today,
    'payment_request_paid',
    paid.map((p) => ({
      id: p.id,
      name: p.name,
      amount: p.amount,
      date: p.date,
      key: 'paid',
      vars: {
        what: p.what,
        left: left.n
          ? plural(left.n, 'Still to come: {amount} from {n} person.', 'Still to come: {amount} from {n} people.', {
              amount: money(left.v),
            })
          : t('Everyone has paid you back.'),
      },
    })),
  );
}

/** The recompute step: recognise repayments, then put what is still open in the forecast. */
export async function refreshShares(c: Client, userId: string, today: Day, historical: boolean) {
  const paid = await matchRepayments(c, userId);
  for (const p of paid)
    await setShared(
      c,
      userId,
      (await c.query(`SELECT transaction_id FROM payment_share WHERE id = $1`, [p.id])).rows[0].transaction_id,
    );
  await applyShares(c, userId, today);
  if (!historical) await paidNudges(c, userId, today, paid);
  return paid.length;
}

export const SHARE_COLS = `p.id, p.name, p.iban, p.amount, p.note, p.expected_on AS "expectedOn", p.status, p.settled_transaction_id AS "settledTransactionId", p.settled_on AS "settledOn", p.created_at AS "createdAt"`;
/** The shares of one payment, for the transaction detail. */
export const sharesOf = async (c: Pick<Client, 'query'>, userId: string, transactionId: string) =>
  (
    await c.query(
      `SELECT ${SHARE_COLS} FROM payment_share p WHERE p.user_id = $1 AND p.transaction_id = $2 ORDER BY p.created_at, p.name`,
      [userId, transactionId],
    )
  ).rows.map((r) => ({ ...r, iban: r.iban ? formatIban(r.iban) : null }));
