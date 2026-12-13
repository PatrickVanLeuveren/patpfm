/**
 * Daily banking: paying someone else and moving money between your own accounts.
 *
 * The app never moves money itself. A payment is a transfer request like the ones for goals and
 * bill cover (see transfers.ts): written with its event in one transaction, published by the
 * outbox relay, and followed until the bank reports an outcome. What this file adds:
 *
 * - checking an order before it is sent: the account number (IBAN, mod 97), the name against the
 *   account (the "verification of payee" every bank in the euro area does), the balance and what
 *   the payment does to free to spend;
 * - confirming: a payment to someone else asks for the password again, as a stand-in for the
 *   strong authentication a bank asks for; moving money between your own accounts does not;
 * - the address book of people you pay (payee);
 * - an emulated payment service for the made-up accounts of the example data, so the whole round
 *   can be seen: accepted, money moved, the booking in the transactions, free to spend following.
 */
import type { FastifyInstance } from 'fastify';
import { checkPassword, recordFailure, tooManyAttempts, verifyPassword } from './auth.js';
import { recompute } from './budget.js';
import { isMadeUp } from './connections.js';
import { addDays, today as todayIs, type Day } from './dates.js';
import { pool, tx, type Client } from './db.js';
import { ingest } from './ledger.js';
import { applyResult, EXPIRES_AFTER_DAYS, loadTransfers, TRANSFER_TOPICS } from './transfers.js';
import { CADENCES, dueDates, settleByReference } from './commitments.js';
import { listScheduled, readSchedule, runScheduledNow, schedulePayment, type Schedule } from './scheduled.js';

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
/** The most one transfer may be, in cents: a guard against a typing error, not a bank limit. */
export const MAX_AMOUNT = 99_999_999;

// ---- Account numbers ----------------------------------------------------------------------------

const IBAN_LENGTH: Record<string, number> = { NL: 18, BE: 16, DE: 22, FR: 27, ES: 24, IT: 27, LU: 20, AT: 20, IE: 22, PT: 25, FI: 18, GB: 22, CH: 21, DK: 18, SE: 24, NO: 15, PL: 28 };
export const normaliseIban = (s: string) => s.replace(/[\s.-]/g, '').toUpperCase();
export const formatIban = (s: string) => normaliseIban(s).replace(/(.{4})(?=.)/g, '$1 ');

/** Pure: whether an account number is a well-formed IBAN with correct check digits; otherwise why not. */
export function checkIban(input: string): { ok: true; iban: string } | { ok: false; error: string } {
  const iban = normaliseIban(input);
  if (!iban) return { ok: false, error: 'Fill in the account number (IBAN)' };
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(iban)) return { ok: false, error: 'An IBAN starts with two letters and two digits, for example NL91 ABNA 0417 1643 00' };
  const want = IBAN_LENGTH[iban.slice(0, 2)];
  if (want && iban.length !== want) return { ok: false, error: `An IBAN from ${iban.slice(0, 2)} has ${want} characters; this one has ${iban.length}` };
  let rest = 0;
  for (const ch of iban.slice(4) + iban.slice(0, 4)) rest = Number(`${rest}${parseInt(ch, 36)}`) % 97;
  return rest === 1 ? { ok: true, iban } : { ok: false, error: 'This account number is not right: one of the characters is probably mistyped' };
}

// ---- Name check (verification of payee) ---------------------------------------------------------

export type NameCheck = 'match' | 'close_match' | 'no_match' | 'not_possible';
const LEGAL = new Set(['bv', 'nv', 'vof', 'cv', 'stichting', 'vereniging', 'gmbh', 'ltd', 'sa', 'sarl', 'bvba', 'srl']);
const words = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\./g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !LEGAL.has(w));
function distance(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}

/**
 * Pure: how a name typed by the user compares with the name the bank has for the account.
 * Case, accents, punctuation and legal forms do not count. Initials for first names, a small typing
 * error or a missing word make it close; anything else is no match.
 */
export function compareNames(given: string, holder: string): Exclude<NameCheck, 'not_possible'> {
  const g = words(given), h = words(holder);
  if (!g.length || !h.length) return 'no_match';
  if (g.join(' ') === h.join(' ')) return 'match';
  const shortest = Math.min(g.join('').length, h.join('').length);
  if (distance(g.join(''), h.join('')) <= (shortest >= 12 ? 3 : shortest >= 6 ? 2 : 1)) return 'close_match';
  // "J. de Vries" and "Jan de Vries": the last words agree, and every other word is the same or an initial of it.
  const last = (xs: string[]) => xs[xs.length - 1];
  if (last(g) === last(h)) {
    const [short, long] = g.length <= h.length ? [g, h] : [h, g];
    const rest = long.slice(0, -1);
    if (short.slice(0, -1).every((w) => rest.some((r) => r === w || (w.length === 1 && r.startsWith(w)) || (r.length === 1 && w.startsWith(r))))) return 'close_match';
  }
  const common = g.filter((w) => w.length > 2 && h.includes(w)).length;
  return common && common >= Math.min(g.length, h.length) - 1 && common >= 1 && Math.abs(g.length - h.length) <= 1 ? 'close_match' : 'no_match';
}

/**
 * The emulated receiving banks: a few made-up accounts to try paying with. The account numbers
 * have correct check digits and the DEMO bank code, so they are never real accounts.
 */
export const EXAMPLE_PAYEES = [
  { iban: 'NL18DEMO0123456781', holder: 'J. de Vries', hint: 'a person' },
  { iban: 'NL42DEMO0234567812', holder: 'Sportclub De Kade', hint: 'a club' },
  { iban: 'NL40DEMO0345678923', holder: 'Huisartsenpraktijk Oost B.V.', hint: 'a company' },
];

/** What the receiving bank says about a name and an account number. Emulated: see the module comment. */
export async function verifyPayee(c: Pick<Client, 'query'>, userId: string, name: string, iban: string): Promise<{ result: NameCheck; holder: string | null }> {
  const example = EXAMPLE_PAYEES.find((p) => p.iban === iban);
  // Otherwise: the name this account carried in your own transactions, the closest the emulation can get to the bank's register.
  const holder = example?.holder ?? (await c.query(
    `SELECT counterparty_name AS n FROM transaction WHERE user_id = $1 AND upper(replace(counterparty_account, ' ', '')) = $2 AND counterparty_name IS NOT NULL ORDER BY booking_date DESC LIMIT 1`, [userId, iban])).rows[0]?.n ?? null;
  if (!holder) return { result: 'not_possible', holder: null };
  const result = compareNames(name, holder);
  // As with the real check: the bank's name is only told on a close match, never on no match.
  return { result, holder: result === 'close_match' || result === 'match' ? holder : null };
}

// ---- Orders ---------------------------------------------------------------------------------------

export interface OwnAccount { id: string; ref: string; name: string; type: string; balance: number; inFreeToSpend: boolean }
export type Order = {
  from: OwnAccount; amount: number; description: string;
  to: { kind: 'own'; account: OwnAccount } | { kind: 'other'; name: string; iban: string; payeeId: string | null };
};

export const ownAccounts = async (c: Pick<Client, 'query'>, userId: string): Promise<OwnAccount[]> =>
  (await c.query(`SELECT id, external_ref AS ref, coalesce(nullif(brand_name, ''), name) AS name, type, coalesce(balance, 0)::float8 AS balance, in_free_to_spend AS "inFreeToSpend"
                  FROM account WHERE user_id = $1 AND status = 'active' ORDER BY in_free_to_spend DESC, type, created_at`, [userId])).rows;

/** Reads and checks an order from the screen. Every refusal is a sentence for the user. */
export async function readOrder(c: Pick<Client, 'query'>, userId: string, body: unknown): Promise<Order | { error: string; field?: string }> {
  const b = (body ?? {}) as { fromId?: unknown; toAccountId?: unknown; payeeId?: unknown; name?: unknown; iban?: unknown; amount?: unknown; description?: unknown };
  const accounts = await ownAccounts(c, userId);
  const from = accounts.find((a) => a.id === b.fromId);
  if (!from) return { error: 'Choose the account to pay from', field: 'from' };
  if (from.type === 'credit_card') return { error: 'A credit card cannot be used to transfer money', field: 'from' };
  if (!Number.isInteger(b.amount) || (b.amount as number) <= 0) return { error: 'Fill in an amount above zero', field: 'amount' };
  if ((b.amount as number) > MAX_AMOUNT) return { error: `One transfer can be at most ${eur.format(MAX_AMOUNT / 100)}`, field: 'amount' };
  const description = typeof b.description === 'string' ? b.description.trim().replace(/\s+/g, ' ') : '';
  if (description.length > 140) return { error: 'The description can be 140 characters at most', field: 'description' };
  let to: Order['to'];
  if (b.toAccountId !== undefined && b.toAccountId !== null) {
    const account = accounts.find((a) => a.id === b.toAccountId);
    if (!account) return { error: 'Choose one of your accounts to transfer to', field: 'to' };
    if (account.id === from.id) return { error: 'Choose another account than the one you pay from', field: 'to' };
    to = { kind: 'own', account };
  } else {
    let name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '', iban = typeof b.iban === 'string' ? b.iban : '', payeeId: string | null = null;
    if (b.payeeId !== undefined && b.payeeId !== null) {
      const p = isUuid(b.payeeId) ? (await c.query(`SELECT id, name, iban FROM payee WHERE user_id = $1 AND id = $2`, [userId, b.payeeId])).rows[0] : undefined;
      if (!p) return { error: 'That payee is no longer in your list', field: 'to' };
      ({ name, iban } = p); payeeId = p.id;
    }
    if (!name) return { error: 'Fill in the name of who you pay', field: 'name' };
    if (name.length > 70) return { error: 'A name can be 70 characters at most', field: 'name' };
    const ib = checkIban(iban);
    if (!ib.ok) return { error: ib.error, field: 'iban' };
    const mine = accounts.find((a) => normaliseIban(a.ref) === ib.iban);
    if (mine) {
      if (mine.id === from.id) return { error: 'That is the account you pay from', field: 'iban' };
      to = { kind: 'own', account: mine };
    } else to = { kind: 'other', name, iban: ib.iban, payeeId };
  }
  // A savings account only pays out to your own accounts, as with most banks.
  if (from.type === 'savings' && to.kind === 'other') return { error: `${from.name} is a savings account: it can only transfer to your own accounts`, field: 'from' };
  return { from, to, amount: b.amount as number, description };
}

/** What the order does: the name check, the balance after, free to spend after, and anything that deserves a second look. */
export async function review(c: Pick<Client, 'query'>, userId: string, o: Order, when: Schedule | null = null) {
  const fts = (await c.query(`SELECT r.value FROM calculation_result r JOIN calculation k ON k.id = r.calculation_id WHERE r.user_id = $1 AND k.ref = 'sys.free_to_spend'`, [userId])).rows[0]?.value;
  const intoSpending = o.to.kind === 'own' && o.to.account.inFreeToSpend;
  // Scheduled: only the dates before the end of this period change free to spend now.
  const times = when && fts ? dueDates(when.start, when.cadence, when.end, addDays(fts.periodEnd, -1)).length : 1;
  const ftsDelta = (o.from.inFreeToSpend === intoSpending ? 0 : o.from.inFreeToSpend ? -o.amount : o.amount) * times;
  const check = o.to.kind === 'other' ? await verifyPayee(c, userId, o.to.name, o.to.iban) : null;
  const warnings: string[] = [];
  if (o.amount > o.from.balance && !when) warnings.push(`That is more than the ${eur.format(o.from.balance / 100)} in ${o.from.name}. The bank will probably refuse it.`);
  if (fts && ftsDelta < 0 && fts.amount + ftsDelta < 0 && o.amount <= o.from.balance)
    warnings.push(`After this your free to spend is ${eur.format((fts.amount + ftsDelta) / 100)} until ${new Date(`${fts.periodEnd}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}: less than you need for what is still coming.`);
  if (o.to.kind === 'other' && !when) {
    const same = (await c.query(
      `SELECT 1 FROM transfer_request WHERE user_id = $1 AND creditor_ref = $2 AND amount = $3 AND created_at > now() - interval '1 day' AND status IN ('requested','accepted','executed') LIMIT 1`, [userId, o.to.iban, o.amount])).rowCount;
    if (same) warnings.push(`You sent ${eur.format(o.amount / 100)} to this account in the last 24 hours as well. Is this a second payment?`);
  }
  return {
    from: { id: o.from.id, name: o.from.name, ref: o.from.ref, balance: o.from.balance, balanceAfter: o.from.balance - o.amount },
    to: o.to.kind === 'own'
      ? { kind: 'own' as const, id: o.to.account.id, name: o.to.account.name, ref: o.to.account.ref, balance: o.to.account.balance, balanceAfter: o.to.account.balance + o.amount }
      : { kind: 'other' as const, name: o.to.name, iban: o.to.iban, payeeId: o.to.payeeId },
    amount: o.amount, description: o.description,
    when: when ? { ...when, timesThisPeriod: times, nextDates: dueDates(when.start, when.cadence, when.end, addDays(when.start, 400)).slice(0, 3) } : null,
    nameCheck: check,
    freeToSpend: fts ? { now: fts.amount, after: fts.amount + ftsDelta, periodEnd: fts.periodEnd } : null,
    // A payment to someone else is confirmed with the password: the stand-in for the bank's strong authentication.
    confirm: o.to.kind === 'other' ? 'password' : 'none',
    warnings,
  };
}

const payeeColumns = `id, name, iban, holder_name AS "holderName", name_check AS "nameCheck", checked_at AS "checkedAt", last_paid_at AS "lastPaidAt", created_at AS "createdAt"`;
const listPayees = async (c: Pick<Client, 'query'>, userId: string) =>
  (await c.query(`SELECT ${payeeColumns} FROM payee WHERE user_id = $1 ORDER BY last_paid_at DESC NULLS LAST, lower(name)`, [userId])).rows;

/** Checks the password once more. Wrong attempts count with the sign-in attempts. */
export async function passwordOk(userId: string, password: unknown, ip: string) {
  const u = (await pool.query(`SELECT password_hash FROM app_user WHERE id = $1`, [userId])).rows[0];
  const ok = u?.password_hash ? verifyPassword(password, u.password_hash) : checkPassword(password);
  if (!ok) recordFailure(ip);
  return ok;
}

/** Writes a transfer request and its event in one go. Returns null when the client key or the scheduled date was used already. */
export async function insertRequest(c: Client, userId: string, a: {
  o: Order; nameCheck: string | null; payeeId: string | null; clientKey: string | null; commitmentId?: string | null; dueOn?: Day | null;
}) {
  const currency = (await c.query(`SELECT base_currency FROM app_user WHERE id = $1`, [userId])).rows[0].base_currency as string;
  const expires = addDays(todayIs(), EXPIRES_AFTER_DAYS);
  const other = a.o.to.kind === 'other' ? a.o.to : null, own = a.o.to.kind === 'own' ? a.o.to.account : null;
  const purpose = other ? 'payment' : 'own_transfer', confirmedWith = other ? 'password' : 'own_accounts';
  const row = (await c.query(
    `INSERT INTO transfer_request (user_id, purpose, from_account_id, to_account_id, payee_id, creditor_name, creditor_ref, name_check, confirmed_with, client_key, commitment_id, due_on, amount, currency, description, expires_on)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT DO NOTHING RETURNING id`,
    [userId, purpose, a.o.from.id, own?.id ?? null, a.payeeId, other?.name ?? null, other?.iban ?? null, a.nameCheck, confirmedWith, a.clientKey,
      a.commitmentId ?? null, a.dueOn ?? null, a.o.amount, currency, a.o.description || null, expires])).rows[0];
  if (!row) return null;
  // The event the relay publishes; requestId is the idempotency key at the bank.
  const event = {
    requestId: row.id, userId, purpose, fromAccountRef: a.o.from.ref, toAccountRef: own?.ref ?? other!.iban, creditorName: other?.name ?? null,
    nameCheck: a.nameCheck, amount: a.o.amount, currency, description: a.o.description || null, confirmedWith,
    ...(a.commitmentId ? { scheduledPaymentId: a.commitmentId, dueOn: a.dueOn } : {}),
    requestedAt: new Date().toISOString(), expiresOn: expires,
  };
  await c.query(`INSERT INTO outbox (user_id, topic, event_type, payload) VALUES ($1,$2,'transfer.requested',$3)`, [userId, TRANSFER_TOPICS.requests, JSON.stringify(event)]);
  return row.id as string;
}

/** Keeps the payee: saved when asked, and the outcome of the latest name check remembered. */
export async function keepPayee(c: Client, userId: string, other: { name: string; iban: string; payeeId: string | null }, check: { result: string; holder: string | null } | null, save: boolean, paid: boolean) {
  if (!other.payeeId && !save) return null;
  return (await c.query(
    `INSERT INTO payee (user_id, name, iban, holder_name, name_check, checked_at, last_paid_at) VALUES ($1,$2,$3,$4,$5, now(), CASE WHEN $6 THEN now() END)
     ON CONFLICT (user_id, iban) DO UPDATE SET last_paid_at = coalesce(EXCLUDED.last_paid_at, payee.last_paid_at), holder_name = coalesce(EXCLUDED.holder_name, payee.holder_name),
       name_check = EXCLUDED.name_check, checked_at = now()
     RETURNING id`, [userId, other.name, other.iban, check?.holder ?? null, check?.result ?? null, paid])).rows[0].id as string;
}

// ---- The emulated payment service ------------------------------------------------------------------

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How long the emulated bank takes for each step, so the screen can show it happening. */
export const EMULATED_STEPS_MS = { accept: 900, execute: 1600 };

/**
 * For requests from the made-up accounts of the example data, plays the bank: accepts, checks the
 * balance, books the payment on both sides where they are your own accounts, and reports the outcome
 * through the same path as the result topic. Requests from real accounts are left to the real
 * payment service.
 */
export async function emulatePaymentService(userId: string, requestId: string, steps = EMULATED_STEPS_MS) {
  const load = (c: Client) => c.query(
    `SELECT r.status, r.amount::float8 AS amount, r.description, r.creditor_name AS "creditorName", r.creditor_ref AS "creditorRef", r.currency,
            f.external_ref AS "fromRef", f.name AS "fromName", coalesce(f.balance, 0)::float8 AS balance, t.external_ref AS "toRef",
            (SELECT k.external_id FROM payment_commitment k WHERE k.id = r.commitment_id) AS "orderId"
     FROM transfer_request r JOIN account f ON f.id = r.from_account_id LEFT JOIN account t ON t.id = r.to_account_id WHERE r.id = $1 AND r.user_id = $2 FOR UPDATE OF r`, [requestId, userId]);
  try {
    // A request written inside a longer transaction (the daily run) becomes visible when that one ends.
    for (let i = 0; i < 60 && !(await pool.query(`SELECT 1 FROM transfer_request WHERE id = $1`, [requestId])).rowCount; i++) await wait(500);
    await wait(steps.accept);
    const go = await tx(async (c) => {
      const r = (await load(c)).rows[0];
      if (!r || r.status !== 'requested' || !isMadeUp(r.fromRef)) return false;
      // The emulated relay handed the request over.
      await c.query(`UPDATE outbox SET published_at = coalesce(published_at, now()) WHERE topic = $1 AND payload->>'requestId' = $2`, [TRANSFER_TOPICS.requests, requestId]);
      await applyResult(c, userId, { requestId, eventId: `emu-${requestId}-accepted`, status: 'ACCEPTED' }, todayIs());
      return true;
    });
    if (!go) return;
    await wait(steps.execute);
    await tx(async (c) => {
      const r = (await load(c)).rows[0];
      if (!r || r.status !== 'accepted') return;
      const day = todayIs();
      if (r.amount > r.balance) {
        await applyResult(c, userId, { requestId, eventId: `emu-${requestId}-rejected`, status: 'REJECTED', reasonCode: 'INSUFFICIENT_FUNDS', reasonText: `There was not enough money in ${r.fromName}.` }, day);
      } else {
        const text = r.description || (r.creditorName ? `Payment to ${r.creditorName}` : 'Transfer between your accounts');
        const items = [{ externalId: `pay-${requestId}`, accountRef: r.fromRef, bookingDate: day, amount: -r.amount, currency: r.currency, description: text, counterpartyName: r.creditorName ?? null, counterpartyAccount: r.creditorRef ?? r.toRef }];
        if (r.toRef) items.push({ externalId: `pay-${requestId}-in`, accountRef: r.toRef, bookingDate: day, amount: r.amount, currency: r.currency, description: text, counterpartyName: null, counterpartyAccount: r.fromRef });
        await ingest(c, userId, items, { source: 'bank' });
        // The booking names the scheduled payment it carries out, as a bank's booking names its order.
        if (r.orderId) await settleByReference(c, userId, 'payment_order', r.orderId, `pay-${requestId}`);
        await applyResult(c, userId, { requestId, eventId: `emu-${requestId}-executed`, status: 'EXECUTED', bankReference: `EMU-${requestId.slice(0, 8).toUpperCase()}` }, day);
      }
      await recompute(c, userId, day, { type: 'transaction', detail: { transfer: requestId } });
    });
  } catch (e) {
    console.error('emulated payment service', requestId, e);
  }
}

// ---- Routes ----------------------------------------------------------------------------------------

export async function paymentRoutes(api: FastifyInstance) {
  /** Everything the Pay page needs: the accounts to pay from and to, your payees and what was sent lately. */
  api.get('/api/payments', async (req) => {
    const accounts = await ownAccounts(pool, req.userId);
    return {
      accounts: accounts.map((a) => ({ ...a, canPayFrom: a.type !== 'credit_card', canPayOthers: a.type !== 'credit_card' && a.type !== 'savings', emulated: isMadeUp(a.ref) })),
      payees: await listPayees(pool, req.userId),
      transfers: await loadTransfers(pool, req.userId),
      scheduled: await listScheduled(pool, req.userId),
      cadences: CADENCES,
      examples: accounts.some((a) => isMadeUp(a.ref)) ? EXAMPLE_PAYEES : [],
      maxAmount: MAX_AMOUNT,
    };
  });

  /** Checks an order without sending it: the screen shows this before you confirm. */
  api.post('/api/payments/check', async (req, reply) => {
    const o = await readOrder(pool, req.userId, req.body);
    if ('error' in o) return reply.code(400).send(o);
    const when = readSchedule((req.body as { schedule?: unknown }).schedule, todayIs());
    if (when && 'error' in when) return reply.code(400).send(when);
    return review(pool, req.userId, o, when);
  });

  /**
   * Sends an order: a transfer request to the bank. Body: the order, plus `key` (a fresh id per order
   * from the screen, so sending twice asks once), `password` when paying someone else, `acceptName`
   * when the name check did not match and you go ahead anyway, and `savePayee` to keep them in your list.
   */
  api.post('/api/payments', async (req, reply) => {
    const b = (req.body ?? {}) as { key?: unknown; password?: unknown; acceptName?: unknown; savePayee?: unknown };
    if (!isUuid(b.key)) return reply.code(400).send({ error: 'Send a key for this order (a uuid), so sending it twice asks the bank once' });
    const again = (await pool.query(`SELECT id FROM transfer_request WHERE user_id = $1 AND client_key = $2`, [req.userId, b.key])).rows[0];
    if (again) return { id: again.id, repeated: true, transfer: (await loadTransfers(pool, req.userId)).find((t) => t.id === again.id) };
    const planned = (await pool.query(`SELECT id FROM payment_commitment WHERE user_id = $1 AND client_key = $2`, [req.userId, b.key])).rows[0];
    if (planned) return { repeated: true, scheduled: (await listScheduled(pool, req.userId)).find((x) => x.id === planned.id) };
    const o = await readOrder(pool, req.userId, req.body);
    if ('error' in o) return reply.code(400).send(o);
    const when = readSchedule((req.body as { schedule?: unknown }).schedule, todayIs());
    if (when && 'error' in when) return reply.code(400).send(when);
    const r = await review(pool, req.userId, o, when);
    if (r.confirm === 'password') {
      if (tooManyAttempts(req.ip)) return reply.code(429).send({ error: 'Too many wrong passwords. Try again in 15 minutes.', field: 'password' });
      if (!(await passwordOk(req.userId, b.password, req.ip))) return reply.code(403).send({ error: 'That is not your password', field: 'password' });
    }
    if (r.nameCheck && (r.nameCheck.result === 'no_match' || r.nameCheck.result === 'close_match') && b.acceptName !== true)
      return reply.code(409).send({ error: r.nameCheck.result === 'close_match' ? `The bank knows this account as "${r.nameCheck.holder}". Use that name, or confirm that you still want to pay.` : 'The name does not match this account. Check both, or confirm that you still want to pay.', field: 'name', review: r });
    if (when) {
      const k = await tx(async (c) => {
        const payeeId = o.to.kind === 'other' ? await keepPayee(c, req.userId, o.to, r.nameCheck, b.savePayee === true, false) : null;
        return schedulePayment(c, req.userId, { o, when, nameCheck: r.nameCheck?.result ?? null, payeeId, clientKey: b.key as string });
      });
      if (!k) return reply.code(409).send({ error: 'This order was scheduled already' });
      // A first date of today is asked for at once; the rest on their day.
      if (when.start <= todayIs()) await runScheduledNow(req.userId);
      return reply.code(201).send({ scheduled: (await listScheduled(pool, req.userId)).find((x) => x.id === k) });
    }
    const id = await tx(async (c) => {
      const payeeId = o.to.kind === 'other' ? await keepPayee(c, req.userId, o.to, r.nameCheck, b.savePayee === true, true) : null;
      return insertRequest(c, req.userId, { o, nameCheck: r.nameCheck?.result ?? null, payeeId, clientKey: b.key as string });
    });
    if (!id) return reply.code(409).send({ error: 'This order was sent already' });
    void emulatePaymentService(req.userId, id);
    return reply.code(202).send({ id, transfer: (await loadTransfers(pool, req.userId)).find((t) => t.id === id) });
  });

  /** The name check on its own, while you type a new payee. */
  api.post('/api/payees/check', async (req, reply) => {
    const b = (req.body ?? {}) as { name?: unknown; iban?: unknown };
    const ib = checkIban(typeof b.iban === 'string' ? b.iban : '');
    if (!ib.ok) return reply.code(400).send({ error: ib.error, field: 'iban' });
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name) return reply.code(400).send({ error: 'Fill in the name', field: 'name' });
    return { iban: ib.iban, formatted: formatIban(ib.iban), ...(await verifyPayee(pool, req.userId, name, ib.iban)) };
  });

  api.get('/api/payees', async (req) => listPayees(pool, req.userId));

  api.post('/api/payees', async (req, reply) => {
    const b = (req.body ?? {}) as { name?: unknown; iban?: unknown };
    const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 70) return reply.code(400).send({ error: 'Fill in a name of at most 70 characters', field: 'name' });
    const ib = checkIban(typeof b.iban === 'string' ? b.iban : '');
    if (!ib.ok) return reply.code(400).send({ error: ib.error, field: 'iban' });
    const check = await verifyPayee(pool, req.userId, name, ib.iban);
    const row = (await pool.query(
      `INSERT INTO payee (user_id, name, iban, holder_name, name_check, checked_at) VALUES ($1,$2,$3,$4,$5, now()) ON CONFLICT (user_id, iban) DO NOTHING RETURNING ${payeeColumns}`,
      [req.userId, name, ib.iban, check.holder, check.result])).rows[0];
    return row ? reply.code(201).send(row) : reply.code(409).send({ error: 'This account number is in your list already', field: 'iban' });
  });

  /** Renames a payee; the name is checked again. */
  api.patch('/api/payees/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { name?: unknown };
    const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    if (!name || name.length > 70) return reply.code(400).send({ error: 'Fill in a name of at most 70 characters', field: 'name' });
    const p = (await pool.query(`SELECT iban FROM payee WHERE user_id = $1 AND id = $2`, [req.userId, id])).rows[0];
    if (!p) return reply.code(404).send({ error: 'Not found' });
    const check = await verifyPayee(pool, req.userId, name, p.iban);
    return (await pool.query(`UPDATE payee SET name = $3, holder_name = $4, name_check = $5, checked_at = now() WHERE user_id = $1 AND id = $2 RETURNING ${payeeColumns}`,
      [req.userId, id, name, check.holder, check.result])).rows[0];
  });

  api.delete('/api/payees/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const n = isUuid(id) ? (await pool.query(`DELETE FROM payee WHERE user_id = $1 AND id = $2`, [req.userId, id])).rowCount : 0;
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
