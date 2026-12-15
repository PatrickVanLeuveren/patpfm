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
import { checkPassword, recordFailure, verifyPassword } from './auth.js';
import type { Recompute } from './recompute-types.js';
import { isMadeUp } from './connections.js';
import { addDays, today as todayIs, type Day } from './dates.js';
import { pool, tx, type Client } from './db.js';
import { ingest } from './ledger.js';
import { applyResult, EXPIRES_AFTER_DAYS, TRANSFER_TOPICS } from './transfers.js';
import { dueDates, settleByReference, type Schedule } from './commitments.js';
import { isUuid, money } from './values.js';
import { msg, t } from './i18n.js';
import { inLanguage, isLanguage, locale } from './language.js';

/** The most one transfer may be, in cents: a guard against a typing error, not a bank limit. */
export const MAX_AMOUNT = 99_999_999;

// ---- Account numbers ----------------------------------------------------------------------------

const IBAN_LENGTH: Record<string, number> = {
  NL: 18,
  BE: 16,
  DE: 22,
  FR: 27,
  ES: 24,
  IT: 27,
  LU: 20,
  AT: 20,
  IE: 22,
  PT: 25,
  FI: 18,
  GB: 22,
  CH: 21,
  DK: 18,
  SE: 24,
  NO: 15,
  PL: 28,
};
export const normaliseIban = (s: string) => s.replace(/[\s.-]/g, '').toUpperCase();
export const formatIban = (s: string) => normaliseIban(s).replace(/(.{4})(?=.)/g, '$1 ');

/** Pure: whether an account number is a well-formed IBAN with correct check digits; otherwise why not. */
export function checkIban(input: string): { ok: true; iban: string } | { ok: false; error: string } {
  const iban = normaliseIban(input);
  if (!iban) return { ok: false, error: t('Fill in the account number (IBAN)') };
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(iban))
    return {
      ok: false,
      error: t('An IBAN starts with two letters and two digits, for example NL91 ABNA 0417 1643 00'),
    };
  const want = IBAN_LENGTH[iban.slice(0, 2)];
  if (want && iban.length !== want)
    return {
      ok: false,
      error: t('An IBAN from {country} has {want} characters; this one has {has}', {
        country: iban.slice(0, 2),
        want,
        has: iban.length,
      }),
    };
  let rest = 0;
  for (const ch of iban.slice(4) + iban.slice(0, 4)) rest = Number(`${rest}${parseInt(ch, 36)}`) % 97;
  return rest === 1
    ? { ok: true, iban }
    : { ok: false, error: t('This account number is not right: one of the characters is probably mistyped') };
}

// ---- Name check (verification of payee) ---------------------------------------------------------

export type NameCheck = 'match' | 'close_match' | 'no_match' | 'not_possible';
const LEGAL = new Set(['bv', 'nv', 'vof', 'cv', 'stichting', 'vereniging', 'gmbh', 'ltd', 'sa', 'sarl', 'bvba', 'srl']);
const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !LEGAL.has(w));
function distance(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const was = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = was;
    }
  }
  return d[b.length];
}

/**
 * Pure: how a name typed by the user compares with the name the bank has for the account.
 * Case, accents, punctuation and legal forms do not count. Initials for first names, a small typing
 * error or a missing word make it close; anything else is no match.
 */
export function compareNames(given: string, holder: string): Exclude<NameCheck, 'not_possible'> {
  const g = words(given),
    h = words(holder);
  if (!g.length || !h.length) return 'no_match';
  if (g.join(' ') === h.join(' ')) return 'match';
  const shortest = Math.min(g.join('').length, h.join('').length);
  if (distance(g.join(''), h.join('')) <= (shortest >= 12 ? 3 : shortest >= 6 ? 2 : 1)) return 'close_match';
  // "J. de Vries" and "Jan de Vries": the last words agree, and every other word is the same or an initial of it.
  const last = (xs: string[]) => xs[xs.length - 1];
  if (last(g) === last(h)) {
    const [short, long] = g.length <= h.length ? [g, h] : [h, g];
    const rest = long.slice(0, -1);
    if (
      short
        .slice(0, -1)
        .every((w) =>
          rest.some((r) => r === w || (w.length === 1 && r.startsWith(w)) || (r.length === 1 && w.startsWith(r))),
        )
    )
      return 'close_match';
  }
  const common = g.filter((w) => w.length > 2 && h.includes(w)).length;
  return common && common >= Math.min(g.length, h.length) - 1 && common >= 1 && Math.abs(g.length - h.length) <= 1
    ? 'close_match'
    : 'no_match';
}

/**
 * The emulated receiving banks: a few made-up accounts to try paying with. The account numbers
 * have correct check digits and the DEMO bank code, so they are never real accounts.
 */
export const EXAMPLE_PAYEES = [
  { iban: 'NL18DEMO0123456781', holder: 'J. de Vries', hint: msg('a person') },
  { iban: 'NL42DEMO0234567812', holder: 'Sportclub De Kade', hint: msg('a club') },
  { iban: 'NL40DEMO0345678923', holder: 'Huisartsenpraktijk Oost B.V.', hint: msg('a company') },
];

/** What the receiving bank says about a name and an account number. Emulated: see the module comment. */
export async function verifyPayee(
  c: Pick<Client, 'query'>,
  userId: string,
  name: string,
  iban: string,
): Promise<{ result: NameCheck; holder: string | null }> {
  const example = EXAMPLE_PAYEES.find((p) => p.iban === iban);
  // Otherwise: the name this account carried in your own transactions, the closest the emulation can get to the bank's register.
  const holder =
    example?.holder ??
    (
      await c.query(
        `SELECT counterparty_name AS n FROM transaction WHERE user_id = $1 AND upper(replace(counterparty_account, ' ', '')) = $2 AND counterparty_name IS NOT NULL ORDER BY booking_date DESC LIMIT 1`,
        [userId, iban],
      )
    ).rows[0]?.n ??
    null;
  if (!holder) return { result: 'not_possible', holder: null };
  const result = compareNames(name, holder);
  // As with the real check: the bank's name is only told on a close match, never on no match.
  return { result, holder: result === 'close_match' || result === 'match' ? holder : null };
}

// ---- Orders ---------------------------------------------------------------------------------------

export interface OwnAccount {
  id: string;
  ref: string;
  name: string;
  type: string;
  balance: number;
  inFreeToSpend: boolean;
}
export type Order = {
  from: OwnAccount;
  amount: number;
  description: string;
  to: { kind: 'own'; account: OwnAccount } | { kind: 'other'; name: string; iban: string; payeeId: string | null };
};

export const ownAccounts = async (c: Pick<Client, 'query'>, userId: string): Promise<OwnAccount[]> =>
  (
    await c.query(
      `SELECT id, external_ref AS ref, coalesce(nullif(brand_name, ''), name) AS name, type, coalesce(balance, 0)::float8 AS balance, in_free_to_spend AS "inFreeToSpend"
                  FROM account WHERE user_id = $1 AND status = 'active' ORDER BY in_free_to_spend DESC, type, created_at`,
      [userId],
    )
  ).rows;

/** Reads and checks an order from the screen. Every refusal is a sentence for the user. */
export async function readOrder(
  c: Pick<Client, 'query'>,
  userId: string,
  body: unknown,
): Promise<Order | { error: string; field?: string }> {
  const b = (body ?? {}) as {
    fromId?: unknown;
    toAccountId?: unknown;
    payeeId?: unknown;
    name?: unknown;
    iban?: unknown;
    amount?: unknown;
    description?: unknown;
  };
  const accounts = await ownAccounts(c, userId);
  const from = accounts.find((a) => a.id === b.fromId);
  if (!from) return { error: t('Choose the account to pay from'), field: 'from' };
  if (from.type === 'credit_card') return { error: t('A credit card cannot be used to transfer money'), field: 'from' };
  if (!Number.isInteger(b.amount) || (b.amount as number) <= 0)
    return { error: t('Fill in an amount above zero'), field: 'amount' };
  if ((b.amount as number) > MAX_AMOUNT)
    return { error: t('One transfer can be at most {amount}', { amount: money(MAX_AMOUNT) }), field: 'amount' };
  const description = typeof b.description === 'string' ? b.description.trim().replace(/\s+/g, ' ') : '';
  if (description.length > 140)
    return { error: t('The description can be 140 characters at most'), field: 'description' };
  let to: Order['to'];
  if (b.toAccountId !== undefined && b.toAccountId !== null) {
    const account = accounts.find((a) => a.id === b.toAccountId);
    if (!account) return { error: t('Choose one of your accounts to transfer to'), field: 'to' };
    if (account.id === from.id) return { error: t('Choose another account than the one you pay from'), field: 'to' };
    to = { kind: 'own', account };
  } else {
    let name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '',
      iban = typeof b.iban === 'string' ? b.iban : '',
      payeeId: string | null = null;
    if (b.payeeId !== undefined && b.payeeId !== null) {
      const p = isUuid(b.payeeId)
        ? (await c.query(`SELECT id, name, iban FROM payee WHERE user_id = $1 AND id = $2`, [userId, b.payeeId]))
            .rows[0]
        : undefined;
      if (!p) return { error: t('That payee is no longer in your list'), field: 'to' };
      ({ name, iban } = p);
      payeeId = p.id;
    }
    if (!name) return { error: t('Fill in the name of who you pay'), field: 'name' };
    if (name.length > 70) return { error: t('A name can be 70 characters at most'), field: 'name' };
    const ib = checkIban(iban);
    if (!ib.ok) return { error: ib.error, field: 'iban' };
    const mine = accounts.find((a) => normaliseIban(a.ref) === ib.iban);
    if (mine) {
      if (mine.id === from.id) return { error: t('That is the account you pay from'), field: 'iban' };
      to = { kind: 'own', account: mine };
    } else to = { kind: 'other', name, iban: ib.iban, payeeId };
  }
  // A savings account only pays out to your own accounts, as with most banks.
  if (from.type === 'savings' && to.kind === 'other')
    return {
      error: t('{account} is a savings account: it can only transfer to your own accounts', { account: from.name }),
      field: 'from',
    };
  return { from, to, amount: b.amount as number, description };
}

/** What the order does: the name check, the balance after, free to spend after, and anything that deserves a second look. */
export async function review(c: Pick<Client, 'query'>, userId: string, o: Order, when: Schedule | null = null) {
  const fts = (
    await c.query(
      `SELECT r.value FROM calculation_result r JOIN calculation k ON k.id = r.calculation_id WHERE r.user_id = $1 AND k.ref = 'sys.free_to_spend'`,
      [userId],
    )
  ).rows[0]?.value;
  const intoSpending = o.to.kind === 'own' && o.to.account.inFreeToSpend;
  // Scheduled: only the dates before the end of this period change free to spend now.
  const times = when && fts ? dueDates(when.start, when.cadence, when.end, addDays(fts.periodEnd, -1)).length : 1;
  const ftsDelta = (o.from.inFreeToSpend === intoSpending ? 0 : o.from.inFreeToSpend ? -o.amount : o.amount) * times;
  const check = o.to.kind === 'other' ? await verifyPayee(c, userId, o.to.name, o.to.iban) : null;
  const warnings: string[] = [];
  if (o.amount > o.from.balance && !when)
    warnings.push(
      t('That is more than the {balance} in {account}. The bank will probably refuse it.', {
        balance: money(o.from.balance),
        account: o.from.name,
      }),
    );
  if (fts && ftsDelta < 0 && fts.amount + ftsDelta < 0 && o.amount <= o.from.balance)
    warnings.push(
      t('After this your free to spend is {amount} until {date}: less than you need for what is still coming.', {
        amount: money(fts.amount + ftsDelta),
        date: new Date(`${fts.periodEnd}T00:00:00Z`).toLocaleDateString(locale(), {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        }),
      }),
    );
  if (o.to.kind === 'other' && !when) {
    const same = (
      await c.query(
        `SELECT 1 FROM transfer_request WHERE user_id = $1 AND creditor_ref = $2 AND amount = $3 AND created_at > now() - interval '1 day' AND status IN ('requested','accepted','executed') LIMIT 1`,
        [userId, o.to.iban, o.amount],
      )
    ).rowCount;
    if (same)
      warnings.push(
        t('You sent {amount} to this account in the last 24 hours as well. Is this a second payment?', {
          amount: money(o.amount),
        }),
      );
  }
  return {
    from: {
      id: o.from.id,
      name: o.from.name,
      ref: o.from.ref,
      balance: o.from.balance,
      balanceAfter: o.from.balance - o.amount,
    },
    to:
      o.to.kind === 'own'
        ? {
            kind: 'own' as const,
            id: o.to.account.id,
            name: o.to.account.name,
            ref: o.to.account.ref,
            balance: o.to.account.balance,
            balanceAfter: o.to.account.balance + o.amount,
          }
        : { kind: 'other' as const, name: o.to.name, iban: o.to.iban, payeeId: o.to.payeeId },
    amount: o.amount,
    description: o.description,
    when: when
      ? {
          ...when,
          timesThisPeriod: times,
          nextDates: dueDates(when.start, when.cadence, when.end, addDays(when.start, 400)).slice(0, 3),
        }
      : null,
    nameCheck: check,
    freeToSpend: fts ? { now: fts.amount, after: fts.amount + ftsDelta, periodEnd: fts.periodEnd } : null,
    // A payment to someone else is confirmed with the password: the stand-in for the bank's strong authentication.
    confirm: o.to.kind === 'other' ? 'password' : 'none',
    warnings,
  };
}

export const payeeColumns = `id, name, iban, holder_name AS "holderName", name_check AS "nameCheck", checked_at AS "checkedAt", last_paid_at AS "lastPaidAt", created_at AS "createdAt"`;
export const listPayees = async (c: Pick<Client, 'query'>, userId: string) =>
  (
    await c.query(
      `SELECT ${payeeColumns} FROM payee WHERE user_id = $1 ORDER BY last_paid_at DESC NULLS LAST, lower(name)`,
      [userId],
    )
  ).rows;

/** Checks the password once more. Wrong attempts count with the sign-in attempts. */
export async function passwordOk(userId: string, password: unknown, ip: string) {
  const u = (await pool.query(`SELECT password_hash FROM app_user WHERE id = $1`, [userId])).rows[0];
  const ok = u?.password_hash ? verifyPassword(password, u.password_hash) : checkPassword(password);
  if (!ok) recordFailure(ip);
  return ok;
}

/** Writes a transfer request and its event in one go. Returns null when the client key or the scheduled date was used already. */
export async function insertRequest(
  c: Client,
  userId: string,
  a: {
    o: Order;
    nameCheck: string | null;
    payeeId: string | null;
    clientKey: string | null;
    commitmentId?: string | null;
    dueOn?: Day | null;
  },
) {
  const currency = (await c.query(`SELECT base_currency FROM app_user WHERE id = $1`, [userId])).rows[0]
    .base_currency as string;
  const expires = addDays(todayIs(), EXPIRES_AFTER_DAYS);
  const other = a.o.to.kind === 'other' ? a.o.to : null,
    own = a.o.to.kind === 'own' ? a.o.to.account : null;
  const purpose = other ? 'payment' : 'own_transfer',
    confirmedWith = other ? 'password' : 'own_accounts';
  const row = (
    await c.query(
      `INSERT INTO transfer_request (user_id, purpose, from_account_id, to_account_id, payee_id, creditor_name, creditor_ref, name_check, confirmed_with, client_key, commitment_id, due_on, amount, currency, description, expires_on)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT DO NOTHING RETURNING id`,
      [
        userId,
        purpose,
        a.o.from.id,
        own?.id ?? null,
        a.payeeId,
        other?.name ?? null,
        other?.iban ?? null,
        a.nameCheck,
        confirmedWith,
        a.clientKey,
        a.commitmentId ?? null,
        a.dueOn ?? null,
        a.o.amount,
        currency,
        a.o.description || null,
        expires,
      ],
    )
  ).rows[0];
  if (!row) return null;
  // The event the relay publishes; requestId is the idempotency key at the bank.
  const event = {
    requestId: row.id,
    userId,
    purpose,
    fromAccountRef: a.o.from.ref,
    toAccountRef: own?.ref ?? other!.iban,
    creditorName: other?.name ?? null,
    nameCheck: a.nameCheck,
    amount: a.o.amount,
    currency,
    description: a.o.description || null,
    confirmedWith,
    ...(a.commitmentId ? { scheduledPaymentId: a.commitmentId, dueOn: a.dueOn } : {}),
    requestedAt: new Date().toISOString(),
    expiresOn: expires,
  };
  await c.query(`INSERT INTO outbox (user_id, topic, event_type, payload) VALUES ($1,$2,'transfer.requested',$3)`, [
    userId,
    TRANSFER_TOPICS.requests,
    JSON.stringify(event),
  ]);
  return row.id as string;
}

/** Keeps the payee: saved when asked, and the outcome of the latest name check remembered. */
export async function keepPayee(
  c: Client,
  userId: string,
  other: { name: string; iban: string; payeeId: string | null },
  check: { result: string; holder: string | null } | null,
  save: boolean,
  paid: boolean,
) {
  if (!other.payeeId && !save) return null;
  return (
    await c.query(
      `INSERT INTO payee (user_id, name, iban, holder_name, name_check, checked_at, last_paid_at) VALUES ($1,$2,$3,$4,$5, now(), CASE WHEN $6 THEN now() END)
     ON CONFLICT (user_id, iban) DO UPDATE SET last_paid_at = coalesce(EXCLUDED.last_paid_at, payee.last_paid_at), holder_name = coalesce(EXCLUDED.holder_name, payee.holder_name),
       name_check = EXCLUDED.name_check, checked_at = now()
     RETURNING id`,
      [userId, other.name, other.iban, check?.holder ?? null, check?.result ?? null, paid],
    )
  ).rows[0].id as string;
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
export async function emulatePaymentService(
  userId: string,
  requestId: string,
  recompute: Recompute,
  steps = EMULATED_STEPS_MS,
) {
  // It runs on after the request (or the daily run) that started it: what it writes for the user
  // (why the bank refused, the nudge that follows) is in that user's language.
  const lang = await pool
    .query(`SELECT language FROM app_user WHERE id = $1`, [userId])
    .then((r) => r.rows[0]?.language)
    .catch(() => null);
  return inLanguage(isLanguage(lang) ? lang : 'en', () => emulate(userId, requestId, recompute, steps));
}
async function emulate(userId: string, requestId: string, recompute: Recompute, steps: typeof EMULATED_STEPS_MS) {
  const load = (c: Client) =>
    c.query(
      `SELECT r.status, r.amount::float8 AS amount, r.description, r.creditor_name AS "creditorName", r.creditor_ref AS "creditorRef", r.currency,
            f.external_ref AS "fromRef", f.name AS "fromName", coalesce(f.balance, 0)::float8 AS balance, t.external_ref AS "toRef",
            (SELECT k.external_id FROM payment_commitment k WHERE k.id = r.commitment_id) AS "orderId"
     FROM transfer_request r JOIN account f ON f.id = r.from_account_id LEFT JOIN account t ON t.id = r.to_account_id WHERE r.id = $1 AND r.user_id = $2 FOR UPDATE OF r`,
      [requestId, userId],
    );
  try {
    // A request written inside a longer transaction (the daily run) becomes visible when that one ends.
    for (
      let i = 0;
      i < 60 && !(await pool.query(`SELECT 1 FROM transfer_request WHERE id = $1`, [requestId])).rowCount;
      i++
    )
      await wait(500);
    await wait(steps.accept);
    const go = await tx(async (c) => {
      const r = (await load(c)).rows[0];
      if (!r || r.status !== 'requested' || !isMadeUp(r.fromRef)) return false;
      // The emulated relay handed the request over.
      await c.query(
        `UPDATE outbox SET published_at = coalesce(published_at, now()) WHERE topic = $1 AND payload->>'requestId' = $2`,
        [TRANSFER_TOPICS.requests, requestId],
      );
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
        await applyResult(
          c,
          userId,
          {
            requestId,
            eventId: `emu-${requestId}-rejected`,
            status: 'REJECTED',
            reasonCode: 'INSUFFICIENT_FUNDS',
            reasonText: t('There was not enough money in {account}.', { account: r.fromName }),
          },
          day,
        );
      } else {
        const text =
          r.description ||
          (r.creditorName ? t('Payment to {name}', { name: r.creditorName }) : t('Transfer between your accounts'));
        const items = [
          {
            externalId: `pay-${requestId}`,
            accountRef: r.fromRef,
            bookingDate: day,
            amount: -r.amount,
            currency: r.currency,
            description: text,
            counterpartyName: r.creditorName ?? null,
            counterpartyAccount: r.creditorRef ?? r.toRef,
          },
        ];
        if (r.toRef)
          items.push({
            externalId: `pay-${requestId}-in`,
            accountRef: r.toRef,
            bookingDate: day,
            amount: r.amount,
            currency: r.currency,
            description: text,
            counterpartyName: null,
            counterpartyAccount: r.fromRef,
          });
        await ingest(c, userId, items, { source: 'bank' });
        // The booking names the scheduled payment it carries out, as a bank's booking names its order.
        if (r.orderId) await settleByReference(c, userId, 'payment_order', r.orderId, `pay-${requestId}`);
        await applyResult(
          c,
          userId,
          {
            requestId,
            eventId: `emu-${requestId}-executed`,
            status: 'EXECUTED',
            bankReference: `EMU-${requestId.slice(0, 8).toUpperCase()}`,
          },
          day,
        );
      }
      await recompute(c, userId, day, { type: 'transaction', detail: { transfer: requestId } });
    });
  } catch (e) {
    console.error('emulated payment service', requestId, e);
  }
}
