import type { FastifyInstance } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { addMonths, today, type Day } from './dates.js';
import { annuity, EXAMPLE_NEW_RATE, looksLikeMortgage, monthsToRepay, viewOf, type MortgageFacts } from './products.js';
import { basePayment, effectiveMortgage, figures, processed, readSimulate } from './simulate.js';
import { MORTGAGE_FREE_SHARE } from './extra.js';

/** One month of a loan part: after that month's payment. */
export interface ScheduleMonth { date: Day; balance: number; interest: number; repayment: number; payment: number; savings?: number }

/** At most this many months ahead: a schedule that would run longer stops here. */
const MAX_MONTHS = 480;

/** The number of monthly payments from nextDue up to and including the month of a day. */
const paymentsUntil = (nextDue: Day, until: Day) => { let n = 0; while (n < MAX_MONTHS && addMonths(nextDue, n).slice(0, 7) <= until.slice(0, 7)) n++; return n; };

/**
 * How a loan part comes down, month by month from the next payment: the same rules as the card on
 * its pattern. Payments before the fixed rate ends are at today's rate, after it at the rate
 * expected then; an annuity then gets the payment that repays the rest in the same time.
 */
export function schedule(f: MortgageFacts, payment: number, nextDue: Day, t: Day): ScheduleMonth[] {
  const newRate = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateOn = (d: Day) => (f.fixedUntil > t && d >= f.fixedUntil ? newRate : f.ratePct);
  const out: ScheduleMonth[] = [];
  let bal = f.balance;
  const push = (date: Day, interest: number, repayment: number, savings?: number) => {
    bal = Math.max(0, bal - repayment);
    out.push({ date, balance: Math.round(bal), interest: Math.round(interest), repayment: Math.round(repayment), payment: Math.round(interest + repayment), ...(savings === undefined ? {} : { savings: Math.round(savings) }) });
  };
  if (f.type === 'savings' && f.savings) {
    // The loan stays; the rest of the payment goes into the blocked savings until the target date.
    const sv = f.savings, rs = sv.ratePct / 1200;
    const deposit = Math.max(0, payment - f.balance * f.ratePct / 1200);
    const n = paymentsUntil(nextDue, sv.targetDate);
    let s = sv.balance;
    for (let i = 0; i < n; i++) {
      const d = addMonths(nextDue, i);
      s = s * (1 + rs) + deposit;
      const last = i === n - 1, pays = last ? Math.min(bal, s) : 0;
      // What is left after paying off the loan is paid out to you.
      if (last) s = 0;
      push(d, (bal * rateOn(d)) / 1200, pays, s);
    }
    return out;
  }
  if (f.type === 'interest_only') {
    const n = f.endDate ? paymentsUntil(nextDue, f.endDate) : 360;
    for (let i = 0; i < n; i++) { const d = addMonths(nextDue, i); push(d, (bal * rateOn(d)) / 1200, f.endDate && i === n - 1 ? bal : 0); }
    return out;
  }
  if (f.type === 'linear') {
    const rep = Math.max(0, payment - (f.balance * f.ratePct) / 1200);
    if (rep <= 0) return out;
    for (let i = 0; bal > 0.5 && i < MAX_MONTHS; i++) { const d = addMonths(nextDue, i); push(d, (bal * rateOn(d)) / 1200, Math.min(bal, rep)); }
    return out;
  }
  // An annuity: the same payment until the rate changes, then the payment that repays the rest in the time left.
  const total = monthsToRepay(f.balance, f.ratePct, payment);
  if (total === null) return out;
  let pay = payment, switched = false;
  for (let i = 0; bal > 0.5 && i < MAX_MONTHS; i++) {
    const d = addMonths(nextDue, i), rate = rateOn(d);
    if (!switched && rate !== f.ratePct) { switched = true; pay = annuity(bal, rate, Math.max(1, total - i)); }
    const interest = (bal * rate) / 1200;
    push(d, interest, Math.min(bal, Math.max(0, pay - interest)));
  }
  return out;
}

export interface YearRow { /** null: today, before the next payment. */ year: number | null; balances: Record<string, number>; total: number; savings: number; interest: number; repaid: number }

/** Per calendar year: what is left of each part at the end of it, and the interest and repayments in it. The first row is today. */
export function byYear(parts: { id: string; balance: number; savings: number; months: ScheduleMonth[] }[], t: Day): YearRow[] {
  const first = Number(t.slice(0, 4));
  const last = Math.max(first, ...parts.map((p) => Number((p.months.at(-1)?.date ?? t).slice(0, 4))));
  const rows: YearRow[] = [{ year: null, balances: Object.fromEntries(parts.map((p) => [p.id, p.balance])), total: 0, savings: parts.reduce((x, p) => x + p.savings, 0), interest: 0, repaid: 0 }];
  for (let y = first; y <= last; y++) {
    const r: YearRow = { year: y, balances: {}, total: 0, savings: 0, interest: 0, repaid: 0 };
    for (const p of parts) {
      const inYear = p.months.filter((m) => Number(m.date.slice(0, 4)) === y);
      const upTo = p.months.filter((m) => Number(m.date.slice(0, 4)) <= y).at(-1);
      r.balances[p.id] = upTo ? upTo.balance : p.balance;
      r.savings += upTo?.savings ?? (upTo ? 0 : p.savings);
      r.interest += inYear.reduce((x, m) => x + m.interest, 0);
      r.repaid += inYear.reduce((x, m) => x + m.repayment, 0);
    }
    rows.push(r);
  }
  for (const r of rows) r.total = Object.values(r.balances).reduce((x, v) => x + v, 0);
  return rows;
}

/** The home a mortgage is secured on, as the user filled it in. */
export interface Home {
  name: string; marketValue: number; valuedOn: Day; valuation: 'appraisal' | 'woz' | 'own_estimate';
  wozValue: number | null; wozYear: number | null; nhg: boolean; energyLabel: string | null; builtYear: number | null; example?: boolean;
}
export const VALUATIONS = ['appraisal', 'woz', 'own_estimate'] as const;
export const ENERGY_LABELS = ['A++++', 'A+++', 'A++', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
export class HomeError extends Error { constructor(message: string, public field: string) { super(message); } }

/** Checks what the user filled in about the home; throws a HomeError with the field. */
export function readHome(v: unknown, t: Day): Home {
  const b = (v ?? {}) as Record<string, unknown>;
  const cents = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x > 0 && x <= 5_000_000_000;
  const year = Number(t.slice(0, 4));
  const name = b.name === undefined || b.name === null ? 'Our home' : typeof b.name === 'string' ? b.name.trim() : '';
  if (name.length < 1 || name.length > 60) throw new HomeError('The name must be 1 to 60 characters', 'name');
  if (!cents(b.marketValue)) throw new HomeError('The value must be more than €0', 'marketValue');
  if (typeof b.valuedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.valuedOn) || b.valuedOn > t || b.valuedOn < `${year - 30}-01-01`) throw new HomeError('Valued on must be a date in the last 30 years, not after today', 'valuedOn');
  if (b.valuation !== undefined && !VALUATIONS.includes(b.valuation as Home['valuation'])) throw new HomeError('How it was valued must be appraisal, woz or own_estimate', 'valuation');
  if (b.wozValue != null && !cents(b.wozValue)) throw new HomeError('The WOZ value must be more than €0, or empty', 'wozValue');
  if (b.wozYear != null && !(Number.isInteger(b.wozYear) && (b.wozYear as number) >= 2000 && (b.wozYear as number) <= year + 1)) throw new HomeError(`The WOZ year must be between 2000 and ${year + 1}`, 'wozYear');
  if (b.nhg !== undefined && typeof b.nhg !== 'boolean') throw new HomeError('NHG must be true or false', 'nhg');
  if (b.energyLabel != null && !ENERGY_LABELS.includes(b.energyLabel as string)) throw new HomeError('The energy label must be one of A++++ to G, or empty', 'energyLabel');
  if (b.builtYear != null && !(Number.isInteger(b.builtYear) && (b.builtYear as number) >= 1200 && (b.builtYear as number) <= year + 3)) throw new HomeError(`The year built must be between 1200 and ${year + 3}`, 'builtYear');
  return { name, marketValue: b.marketValue as number, valuedOn: b.valuedOn as Day, valuation: (b.valuation as Home['valuation'] | undefined) ?? 'own_estimate',
    wozValue: (b.wozValue as number | null | undefined) ?? null, wozYear: (b.wozYear as number | null | undefined) ?? null, nhg: b.nhg === true,
    energyLabel: (b.energyLabel as string | null | undefined) ?? null, builtYear: (b.builtYear as number | null | undefined) ?? null };
}

/** The steps most lenders use for the risk surcharge on the rate: the loan as a share of the home's value. */
export const LTV_CLASSES = [60, 70, 80, 90, 100];
export const classOf = (ltv: number) => LTV_CLASSES.find((c) => ltv <= c) ?? null;

/**
 * Loan to value now, and from which month the mortgage drops into each lower risk class, with
 * the home's value as it is now: the whole loan, also the part a savings mortgage's savings will pay.
 */
export function loanToValue(value: number, balance: number, parts: { balance: number; months: ScheduleMonth[] }[]) {
  const now = Math.round((balance / value) * 1000) / 10;
  const months = [...new Set(parts.flatMap((p) => p.months.map((m) => m.date.slice(0, 7))))].sort();
  const totalAfter = (ym: string) => parts.reduce((x, p) => x + (p.months.filter((m) => m.date.slice(0, 7) <= ym).at(-1)?.balance ?? p.balance), 0);
  const steps: { below: number; from: string }[] = [];
  const cls = classOf(now);
  for (const c of [...LTV_CLASSES, 0].filter((c) => c < (cls ?? Infinity) && c < now).sort((a, b) => b - a)) {
    // The first month in which the loan is at most this share of the value.
    const from = months.find((ym) => totalAfter(ym) <= (value * c) / 100);
    if (from) steps.push({ below: c, from });
  }
  return { now, class: cls, steps };
}

const HOME_COLUMNS = `name, market_value::float8 AS "marketValue", valued_on AS "valuedOn", valuation, woz_value::float8 AS "wozValue", woz_year AS "wozYear", nhg,
  energy_label AS "energyLabel", built_year AS "builtYear", example, updated_at AS "updatedAt"`;

/** Everything on the Mortgage page: each loan part, the totals, how it comes down per year, and payments that may be one not filled in yet. */
export async function mortgageBook(c: Pick<Client, 'query'>, userId: string, t: Day) {
  const rows = (await c.query(
    `SELECT p.series_id AS id, p.facts, p.simulate, p.example, p.updated_at AS "updatedAt", s.amount_expected::float8 AS payment, s.next_expected AS next,
            coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Mortgage') AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' ORDER BY (p.facts->>'balance')::bigint DESC, p.series_id`, [userId])).rows;
  const parts = [];
  for (const r of rows) {
    const f = r.facts as MortgageFacts, payment = basePayment(f, Math.abs(r.payment));
    if (!r.next) { parts.push({ id: r.id, name: r.name, type: f.type ?? 'annuity', facts: f, example: r.example, payment, view: null, simulated: false, months: [] as ScheduleMonth[] }); continue; }
    const e = await effectiveMortgage(c, userId, r.id, f, payment, r.simulate);
    const ef = e.simulated && e.facts.balance > 0 ? e.facts : f, ep = e.simulated && e.facts.balance > 0 ? e.payment : payment;
    parts.push({ id: r.id, name: r.name, type: f.type ?? 'annuity', facts: ef, example: r.example, payment: Math.round(ep), view: viewOf(ef, ep, r.next, t), simulated: e.simulated && readSimulate(r.simulate).on, months: schedule(ef, ep, r.next, t) });
  }
  const balance = parts.reduce((x, p) => x + p.facts.balance, 0);
  const savings = parts.reduce((x, p) => x + (p.facts.savings?.balance ?? 0), 0);
  const payoff = parts.map((p) => p.months.at(-1)?.date ?? null);
  const years = byYear(parts.map((p) => ({ id: p.id, balance: p.facts.balance, savings: p.facts.savings?.balance ?? 0, months: p.months })), t);
  const home = ((await c.query(`SELECT ${HOME_COLUMNS} FROM home_collateral WHERE user_id = $1`, [userId])).rows[0] ?? null) as (Home & { updatedAt: string }) | null;
  const ltv = home && parts.length ? loanToValue(home.marketValue, balance, parts.map((p) => ({ balance: p.facts.balance, months: p.months }))) : null;
  // No home yet: the largest home value filled in on a part, to start from.
  const suggest = home ? null : parts.reduce((x, p) => Math.max(x, p.facts.homeValue ?? 0), 0) || null;
  // Payments that look like a mortgage but were not filled in yet.
  const candidates = (await c.query(
    `SELECT s.id, s.direction, s.category_id AS "categoryId", coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name, s.amount_expected::float8 AS amount
     FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE s.user_id = $1 AND s.cadence = 'monthly' AND s.status IN ('active', 'candidate') AND s.next_expected IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM financial_product p WHERE p.series_id = s.id)`, [userId])).rows
    .filter(looksLikeMortgage).map((s) => ({ id: s.id, name: s.name, amount: Math.abs(s.amount) }));
  return {
    today: t,
    parts: parts.map(({ months, facts, ...p }) => ({
      ...p, balance: facts.balance, ratePct: facts.ratePct, fixedUntil: facts.fixedUntil, newRatePct: facts.newRatePct ?? null,
      savings: facts.savings ? { balance: facts.savings.balance, ratePct: facts.savings.ratePct, target: facts.savings.target, targetDate: facts.savings.targetDate } : null,
      endDate: facts.endDate ?? null, repaidOn: months.at(-1)?.date ?? null, leftAtEnd: months.at(-1)?.balance ?? facts.balance,
      interestYear: months.slice(0, 12).reduce((x, m) => x + m.interest, 0),
    })),
    totals: {
      balance, savings, net: balance - savings,
      payment: parts.reduce((x, p) => x + p.payment, 0),
      interest: parts.reduce((x, p) => x + (p.view?.interest ?? 0), 0),
      repayment: parts.reduce((x, p) => x + (p.view?.repayment ?? 0), 0),
      // Mortgage-free: when the last part is repaid; null when a part is not repaid by its schedule (interest only without an end date).
      freeOn: parts.length && parts.every((p, i) => payoff[i] && (p.months.at(-1)?.balance ?? 1) === 0) ? payoff.reduce((a, b) => (a! > b! ? a : b)) : null,
    },
    years: years.map((y) => ({ ...y, ltv: home ? Math.round((y.total / home.marketValue) * 1000) / 10 : null })),
    home, homeSuggest: suggest, ltv,
    candidates,
  };
}

/**
 * What an extra repayment does to a part (facts and payment as they are now): what is left to repay
 * without a fee this year, and the figures when the lender lowers the payment or shortens the term.
 * Interest only has no term to shorten: only the payment falls, so shorterTerm is null.
 */
export function extraEffect(f: MortgageFacts, payment: number, next: Day, t: Day, amount: number, freeEachYear: number, paidThisYear: number) {
  const freeLeft = Math.max(0, freeEachYear - paidThisYear);
  const before = figures(f, payment, next, t);
  const after = (mode: 'payment' | 'term') => {
    const p = processed(f, payment, amount, mode)!;
    const a = figures(p.facts, p.payment, next, t);
    return { ...a, interestSaved: before.interestLeft !== null && a.interestLeft !== null ? before.interestLeft - a.interestLeft : null,
      monthsSooner: before.monthsLeft !== null && a.monthsLeft !== null ? before.monthsLeft - a.monthsLeft : null, paymentDown: before.payment - a.payment };
  };
  return {
    amount, freeEachYear, paidThisYear, freeLeft, aboveFree: Math.max(0, amount - freeLeft),
    before, lowerPayment: after('payment'),
    shorterTerm: (f.type ?? 'annuity') === 'interest_only' ? null : after('term'),
  };
}

/**
 * An extra repayment on one loan part: what can still be repaid this year without a fee, and what
 * it does when the lender lowers the payment (the same end date) or shortens the term (the same
 * payment). The app does not move the money: the user pays it through Pay, to the lender's account.
 */
/** One loan part with its pattern: the facts, the payment, the next due date, the lender's name and account. */
export async function loadPart(c: Pick<Client, 'query'>, userId: string, partId: string) {
  return (await c.query(
    `SELECT p.facts, p.simulate, s.amount_expected::float8 AS payment, s.next_expected AS next, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Mortgage') AS name,
            (SELECT counterparty_account FROM transaction WHERE user_id = p.user_id AND recurring_series_id = s.id AND counterparty_account IS NOT NULL ORDER BY booking_date DESC LIMIT 1) AS iban
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.series_id = $2 AND p.kind = 'mortgage' AND p.status = 'active'`, [userId, partId])).rows[0] as
    { facts: MortgageFacts; simulate: unknown; payment: number; next: Day | null; name: string; iban: string | null } | undefined;
}

/** Paid extra this calendar year: booked payments to the lender's account outside the monthly pattern. */
export async function paidExtraThisYear(c: Pick<Client, 'query'>, userId: string, iban: string | null, t: Day) {
  return iban ? Number((await c.query(
    `SELECT coalesce(sum(-amount), 0)::float8 AS v FROM transaction WHERE user_id = $1 AND status = 'booked' AND amount < 0 AND recurring_series_id IS NULL AND NOT is_internal_transfer
       AND counterparty_account = $2 AND booking_date >= $3`, [userId, iban, `${t.slice(0, 4)}-01-01`])).rows[0].v) : 0;
}

export async function extraRepayment(c: Pick<Client, 'query'>, userId: string, partId: string, amount: number, t: Day) {
  const r = await loadPart(c, userId, partId);
  if (!r) return { error: 'No mortgage on this part', status: 404 } as const;
  const f0 = r.facts as MortgageFacts;
  if (f0.type === 'savings') return { error: 'With a savings mortgage your lender puts extra money in the blocked savings, by its own rules: ask your lender.', status: 409 } as const;
  if (!r.next) return { error: 'This part has no next payment to work from', status: 409 } as const;
  // With the switch on, what was paid extra since the figures is already off the balance.
  const e = await effectiveMortgage(c, userId, partId, f0, Math.abs(r.payment), r.simulate);
  const f = e.facts, payment = e.payment;
  if (f.balance <= 0) return { error: 'This part is repaid', status: 409 } as const;
  if (!(Number.isInteger(amount) && amount >= 100 && amount <= f.balance)) return { error: `The amount must be between €1 and what is still to repay (${Math.round(f.balance / 100)} euros)`, status: 400, field: 'amount' } as const;
  // Paid extra this calendar year: payments to the lender's account outside the monthly pattern.
  const paidThisYear = await paidExtraThisYear(c, userId, r.iban, t);
  const x = extraEffect(f, payment, r.next, t, amount, Math.round(f0.balance * MORTGAGE_FREE_SHARE), paidThisYear);
  const type = f.type ?? 'annuity';
  return {
    part: { id: partId, name: r.name, type, ratePct: f.ratePct, fixedUntil: f.fixedUntil, simulated: e.simulated },
    ...x,
    pay: { iban: r.iban, name: r.name, amount, desc: `Extra repayment ${r.name}` },
  };
}

export function mortgageBookRoutes(api: FastifyInstance) {
  api.get('/api/mortgage', async (req) => mortgageBook(pool, req.userId, today()));

  /** What an extra repayment on a part does, and what can be repaid without a fee this year. */
  api.get('/api/mortgage/extra', async (req, reply) => {
    const q = req.query as { part?: string; amount?: string };
    if (!q.part || !/^[0-9a-f-]{36}$/i.test(q.part)) return reply.code(400).send({ error: 'Choose a loan part', field: 'part' });
    const r = await extraRepayment(pool, req.userId, q.part, Number(q.amount), today());
    if ('error' in r) return reply.code((r as { status: number }).status).send({ error: r.error, ...('field' in r ? { field: r.field } : {}) });
    return r;
  });

  /** The home the mortgage is secured on: its value, WOZ, NHG, energy label and year built. */
  api.put('/api/mortgage/home', async (req, reply) => {
    let h: Home;
    try { h = readHome(req.body, today()); } catch (e) { if (e instanceof HomeError) return reply.code(400).send({ error: e.message, field: e.field }); throw e; }
    await tx(async (c) => c.query(
      `INSERT INTO home_collateral (user_id, name, market_value, valued_on, valuation, woz_value, woz_year, nhg, energy_label, built_year, example)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false)
       ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name, market_value = EXCLUDED.market_value, valued_on = EXCLUDED.valued_on, valuation = EXCLUDED.valuation,
         woz_value = EXCLUDED.woz_value, woz_year = EXCLUDED.woz_year, nhg = EXCLUDED.nhg, energy_label = EXCLUDED.energy_label, built_year = EXCLUDED.built_year,
         example = false, updated_at = now()`,
      [req.userId, h.name, h.marketValue, h.valuedOn, h.valuation, h.wozValue, h.wozYear, h.nhg, h.energyLabel, h.builtYear]));
    return { ok: true };
  });

  /** Forgets the home. */
  api.delete('/api/mortgage/home', async (req, reply) => {
    const r = await tx(async (c) => c.query(`DELETE FROM home_collateral WHERE user_id = $1`, [req.userId]));
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'No home filled in' });
  });
}
