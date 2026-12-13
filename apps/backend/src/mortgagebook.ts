import type { FastifyInstance } from 'fastify';
import { pool, type Client } from './db.js';
import { addMonths, today, type Day } from './dates.js';
import { annuity, EXAMPLE_NEW_RATE, looksLikeMortgage, monthsToRepay, viewOf, type MortgageFacts } from './products.js';
import { effectiveMortgage, readSimulate } from './simulate.js';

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

/** Everything on the Mortgage page: each loan part, the totals, how it comes down per year, and payments that may be one not filled in yet. */
export async function mortgageBook(c: Pick<Client, 'query'>, userId: string, t: Day) {
  const rows = (await c.query(
    `SELECT p.series_id AS id, p.facts, p.simulate, p.example, p.updated_at AS "updatedAt", s.amount_expected::float8 AS payment, s.next_expected AS next,
            coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Mortgage') AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' ORDER BY (p.facts->>'balance')::bigint DESC, p.series_id`, [userId])).rows;
  const parts = [];
  for (const r of rows) {
    const f = r.facts as MortgageFacts, payment = Math.abs(r.payment);
    if (!r.next) { parts.push({ id: r.id, name: r.name, type: f.type ?? 'annuity', facts: f, example: r.example, payment, view: null, simulated: false, months: [] as ScheduleMonth[] }); continue; }
    const e = await effectiveMortgage(c, userId, r.id, f, payment, r.simulate);
    const ef = e.simulated && e.facts.balance > 0 ? e.facts : f, ep = e.simulated && e.facts.balance > 0 ? e.payment : payment;
    parts.push({ id: r.id, name: r.name, type: f.type ?? 'annuity', facts: ef, example: r.example, payment: Math.round(ep), view: viewOf(ef, ep, r.next, t), simulated: e.simulated && readSimulate(r.simulate).on, months: schedule(ef, ep, r.next, t) });
  }
  const balance = parts.reduce((x, p) => x + p.facts.balance, 0);
  const savings = parts.reduce((x, p) => x + (p.facts.savings?.balance ?? 0), 0);
  const payoff = parts.map((p) => p.months.at(-1)?.date ?? null);
  const years = byYear(parts.map((p) => ({ id: p.id, balance: p.facts.balance, savings: p.facts.savings?.balance ?? 0, months: p.months })), t);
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
    years,
    candidates,
  };
}

export function mortgageBookRoutes(api: FastifyInstance) {
  api.get('/api/mortgage', async (req) => mortgageBook(pool, req.userId, today()));
}
