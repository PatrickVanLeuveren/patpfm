import { type Client } from './db.js';
import { addMonths, monthStart, type Day } from './dates.js';
import { annuity, viewOf, type MortgageFacts } from './mortgage.js';
import { classOf, loadPart, paidExtraThisYear, schedule } from './mortgagebook.js';
import { MORTGAGE_FREE_SHARE } from './extra.js';
import { t } from './i18n.js';

/**
 * Breaking the fixed rate of a mortgage part: the penalty interest the lender asks, a new rate, and
 * what paying the penalty at once or averaging it into the new rate does. Calculations with the
 * user's figures and example rates; the lender's own offer decides.
 */

/** The fixed periods a lender quotes, in years. */
export const RATE_PERIODS = [1, 2, 3, 5, 6, 7, 10, 12, 15, 20, 25, 30] as const;
/** The periods offered for a new contract. */
export const NEW_PERIODS = [5, 10, 15, 20] as const;
/** Example rates of a fictional lender for a loan up to 60% of the home value, in percent a year. */
const BASE_RATES: Record<number, number> = {
  1: 3.3,
  2: 3.3,
  3: 3.35,
  5: 3.45,
  6: 3.5,
  7: 3.55,
  10: 3.65,
  12: 3.75,
  15: 3.85,
  20: 3.95,
  25: 4,
  30: 4.05,
};
/** The surcharge per risk class (the loan to value up to 60, 70, 80, 90 or 100%); above 100% the most. */
const CLASS_SURCHARGE: Record<number, number> = { 60: 0, 70: 0.05, 80: 0.1, 90: 0.2, 100: 0.35 };
const ABOVE_100 = 0.5;
/** With NHG the class does not matter, and the rate is a little lower. */
const NHG_DISCOUNT = 0.15;
export const RATES_AS_OF = '2026-12-01';

const round2 = (x: number) => Math.round(x * 100) / 100;

/** The example rate for a fixed period, for a risk class (null: above 100%) or with NHG. */
export function exampleRate(years: number, cls: number | null, nhg: boolean): number {
  const p = [...RATE_PERIODS].reverse().find((y) => y <= years) ?? RATE_PERIODS[0];
  const base = BASE_RATES[p];
  return round2(nhg ? base - NHG_DISCOUNT : base + (cls === null ? ABOVE_100 : (CLASS_SURCHARGE[cls] ?? ABOVE_100)));
}

/** The fixed period a lender compares with: the remaining fixed period, rounded down to one it quotes. */
export const comparePeriod = (monthsLeft: number) =>
  [...RATE_PERIODS].reverse().find((y) => y * 12 <= monthsLeft) ?? RATE_PERIODS[0];

/** How many payments from nextDue fall before the day. */
const paymentsBefore = (nextDue: Day, until: Day) => {
  let n = 0;
  while (n < 720 && addMonths(nextDue, n) < until) n++;
  return n;
};

/** The payment at another rate from the next payment: over the same remaining term (annuity), the same repayment (linear), or interest only. */
export function paymentAt(f: MortgageFacts, payment: number, nextDue: Day, today: Day, ratePct: number): number {
  const v = viewOf(f, payment, nextDue, today);
  if (f.type === 'interest_only') return Math.round((f.balance * ratePct) / 1200);
  if (f.type === 'linear') return Math.round(v.repayment + (f.balance * ratePct) / 1200);
  return Math.round(annuity(f.balance, ratePct, v.monthsLeft ?? 360));
}

export interface BreakWay {
  ratePct: number;
  payment: number;
  paymentDown: number;
  interest: number;
  cost: number;
  saved: number;
  breakEven: Day | null;
}
export interface BreakResult {
  /** The rest of the current fixed period. */
  fixed: { from: Day; until: Day; months: number };
  /** All three compared over the same months: the longer of the current and the new fixed period. */
  window: { from: Day; until: Day; months: number };
  compare: { years: number; ratePct: number };
  free: number;
  penalty: number;
  /** Keep the contract; after it ends, the new rate as it is today. */
  keep: { ratePct: number; payment: number; interest: number };
  newContract: { years: number; ratePct: number; fixedUntil: Day };
  /** Pay the penalty at once and take the new rate. breakEven: the month the lower interest has paid it back. */
  pay: BreakWay;
  /** Rate averaging: the penalty spread over the new fixed period as a surcharge on the rate. Null without a penalty. */
  average: (BreakWay & { surchargePct: number }) | null;
}

/**
 * Penalty and the two ways to break: per month of the remaining fixed period, the interest the lender
 * misses (the old rate minus the comparison rate, on the balance minus what may be repaid without a
 * fee), discounted at the comparison rate. Keeping, paying at once and averaging are compared over the
 * same months, assuming today's new rate after a fixed period ends.
 */
export function breakRate(
  f: MortgageFacts,
  payment: number,
  nextDue: Day,
  today: Day,
  o: { compareRatePct: number; years: number; newRatePct: number; free: number },
): BreakResult {
  const m = f.fixedUntil > today ? paymentsBefore(nextDue, f.fixedUntil) : 0;
  const w = Math.max(m, o.years * 12);
  const keepRows = schedule({ ...f, newRatePct: o.newRatePct }, payment, nextDue, today).slice(0, w);
  const rc = o.compareRatePct / 1200;
  let pv = 0;
  keepRows.slice(0, m).forEach((_, k) => {
    const before = k ? keepRows[k - 1].balance : f.balance;
    pv += (Math.max(0, before - o.free) * (f.ratePct - o.compareRatePct)) / 1200 / (1 + rc) ** (k + 1);
  });
  const penalty = Math.max(0, Math.round(pv));
  const keepInterest = keepRows.reduce((x, r) => x + r.interest, 0);
  const fixedUntil = addMonths(monthStart(nextDue), o.years * 12);
  // A new contract at a rate for the new fixed period; after it, today's new rate.
  const way = (ratePct: number, upfront: number): BreakWay => {
    const p = paymentAt(f, payment, nextDue, today, ratePct);
    const n = schedule({ ...f, ratePct, fixedUntil, newRatePct: o.newRatePct }, p, nextDue, today).slice(0, w);
    let gain = -upfront,
      breakEven: Day | null = null;
    if (upfront > 0)
      n.forEach((r, k) => {
        gain += (keepRows[k]?.interest ?? 0) - r.interest;
        if (breakEven === null && gain >= 0) breakEven = r.date;
      });
    const interest = n.reduce((x, r) => x + r.interest, 0);
    return {
      ratePct,
      payment: p,
      paymentDown: payment - p,
      interest,
      cost: interest + upfront,
      saved: keepInterest - interest - upfront,
      breakEven,
    };
  };
  let average: BreakResult['average'] = null;
  if (penalty > 0) {
    // The surcharge whose interest over the new fixed period, discounted at the new rate, pays the penalty.
    const r = o.newRatePct / 1200,
      np = paymentAt(f, payment, nextDue, today, o.newRatePct);
    const path = schedule(
      { ...f, ratePct: o.newRatePct, fixedUntil, newRatePct: o.newRatePct },
      np,
      nextDue,
      today,
    ).slice(0, o.years * 12);
    const base = path.reduce((x, row, k) => x + (k ? path[k - 1].balance : f.balance) / (1 + r) ** (k + 1), 0);
    // Lenders quote to two decimals and round up.
    const surchargePct = base > 0 ? Math.ceil(((penalty * 1200) / base) * 100) / 100 : 0;
    average = { ...way(round2(o.newRatePct + surchargePct), 0), surchargePct };
  }
  return {
    fixed: { from: nextDue, until: f.fixedUntil, months: m },
    window: { from: nextDue, until: addMonths(nextDue, w), months: w },
    compare: { years: comparePeriod(m), ratePct: o.compareRatePct },
    free: o.free,
    penalty,
    keep: { ratePct: f.ratePct, payment, interest: keepInterest },
    newContract: { years: o.years, ratePct: o.newRatePct, fixedUntil },
    pay: way(o.newRatePct, penalty),
    average,
  };
}

type Fail = { error: string; status: number; field?: string };
export const rateOk = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 15;

/** The risk class of the whole loan with the home filled in (null when there is no home), and NHG. */
async function riskClass(c: Pick<Client, 'query'>, userId: string) {
  const h = (
    await c.query(`SELECT market_value::float8 AS value, nhg FROM home_collateral WHERE user_id = $1`, [userId])
  ).rows[0];
  if (!h) return { known: false, cls: 100 as number | null, nhg: false };
  const total = Number(
    (
      await c.query(
        `SELECT coalesce(sum((facts->>'balance')::numeric), 0)::float8 AS v FROM financial_product WHERE user_id = $1 AND kind = 'mortgage' AND status = 'active'`,
        [userId],
      )
    ).rows[0].v,
  );
  return { known: true, cls: classOf(Math.round((total / h.value) * 1000) / 10), nhg: !!h.nhg };
}

/** A part that can be broken: a mortgage with a next payment, not a savings mortgage, not repaid. */
export async function breakablePart(
  c: Pick<Client, 'query'>,
  userId: string,
  partId: string,
): Promise<Fail | (NonNullable<Awaited<ReturnType<typeof loadPart>>> & { next: Day })> {
  const r = await loadPart(c, userId, partId);
  if (!r) return { error: t('No mortgage on this part'), status: 404 };
  if (r.facts.type === 'savings')
    return {
      error: t(
        'With a savings mortgage the savings rate changes with the loan rate: ask your lender what breaking the fixed rate does.',
      ),
      status: 409,
    };
  if (!r.next) return { error: t('This part has no next payment to work from'), status: 409 };
  if (r.facts.balance <= 0) return { error: t('This part is repaid'), status: 409 };
  return r as typeof r & { next: Day };
}

/** What breaking the fixed rate of a part costs and saves, with example rates or the lender's. */
export async function rateBreak(
  c: Pick<Client, 'query'>,
  userId: string,
  partId: string,
  q: { years: number; compareRatePct?: number; newRatePct?: number },
  today: Day,
) {
  const r = await breakablePart(c, userId, partId);
  if ('error' in r) return r;
  if (!(NEW_PERIODS as readonly number[]).includes(q.years))
    return { error: t('Choose 5, 10, 15 or 20 years'), status: 400, field: 'years' } as Fail;
  if (q.compareRatePct !== undefined && !rateOk(q.compareRatePct))
    return { error: t('The rate must be between 0 and 15%'), status: 400, field: 'compare' } as Fail;
  if (q.newRatePct !== undefined && !rateOk(q.newRatePct))
    return { error: t('The rate must be between 0 and 15%'), status: 400, field: 'rate' } as Fail;
  const f = r.facts,
    payment = f.contract?.payment ?? Math.abs(r.payment);
  const risk = await riskClass(c, userId);
  const monthsLeft = f.fixedUntil > today ? paymentsBefore(r.next, f.fixedUntil) : 0;
  const cmpYears = comparePeriod(monthsLeft);
  const compareRatePct = q.compareRatePct ?? exampleRate(cmpYears, risk.cls, risk.nhg);
  const newRatePct = q.newRatePct ?? exampleRate(q.years, risk.cls, risk.nhg);
  const free = Math.max(
    0,
    Math.round(f.balance * MORTGAGE_FREE_SHARE) - (await paidExtraThisYear(c, userId, r.iban, today)),
  );
  return {
    part: {
      id: partId,
      name: r.name,
      type: f.type ?? 'annuity',
      ratePct: f.ratePct,
      fixedUntil: f.fixedUntil,
      balance: f.balance,
      payment,
      contract: f.contract ?? null,
    },
    rates: {
      asOf: RATES_AS_OF,
      classKnown: risk.known,
      class: risk.cls,
      nhg: risk.nhg,
      periods: NEW_PERIODS.map((y) => ({ years: y, ratePct: exampleRate(y, risk.cls, risk.nhg) })),
      compare: exampleRate(cmpYears, risk.cls, risk.nhg),
    },
    yours: { compare: q.compareRatePct !== undefined, rate: q.newRatePct !== undefined },
    ...breakRate(f, payment, r.next, today, { compareRatePct, years: q.years, newRatePct, free }),
  };
}

export const num = (v: unknown) => (v === undefined || v === '' ? undefined : Number(v));
