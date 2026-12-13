/**
 * Simulating an extra mortgage repayment as processed. The app does not move money: it sends a
 * payment order, the user pays, and the lender takes it off the balance some time later. Until the
 * user fills in the lender's new balance, the facts still show the old one. With the switch on, the
 * card and the outlook show the mortgage as if the lender had processed what was paid extra.
 */
import { addMonths, type Day } from './dates.js';
import type { Client } from './db.js';
import { EXAMPLE_NEW_RATE, monthsToRepay, viewOf, type MortgageFacts } from './mortgage.js';

/** What the lender does with the extra money: a lower payment over the same term, or the same payment and done sooner. */
export type SimMode = 'payment' | 'term';
export const SIM_MODES: SimMode[] = ['payment', 'term'];
export interface Simulate {
  on: boolean;
  mode: SimMode;
}
export const SIMULATE_OFF: Simulate = { on: false, mode: 'payment' };

/** An extra repayment: a payment to the lender's account outside the pattern, made after the balance was filled in. */
export interface ExtraPaid {
  date: Day;
  amount: number;
}

/** The figures shown side by side: as filled in, and as processed. */
export interface SimFigures {
  balance: number;
  payment: number;
  interest: number;
  monthsLeft: number | null;
  payoffDate: Day | null;
  /** Interest still to pay until it is repaid, at today's rate and the expected rate after the fixed period; null when it is never repaid. */
  interestLeft: number | null;
}

export interface Simulation {
  on: boolean;
  mode: SimMode;
  extras: ExtraPaid[];
  total: number;
  /** Something to simulate: paid extra, and not a savings mortgage (the lender then puts it in the savings, by its own rules). */
  possible: boolean;
  /** Why it cannot be simulated, in words, or null. */
  reason: string | null;
  /** Only interest only and linear without a term choice: the mode makes no difference. */
  modeMatters: boolean;
  before: SimFigures;
  after: SimFigures | null;
}

/** The facts and payment after the lender takes extra off the balance; null when there is nothing to take off. */
export function processed(
  f: MortgageFacts,
  payment: number,
  extra: number,
  mode: SimMode,
): { facts: MortgageFacts; payment: number } | null {
  if (!(extra > 0) || f.type === 'savings') return null;
  const b = f.balance,
    b2 = Math.max(0, f.balance - extra),
    r = f.ratePct / 1200;
  if (b2 === 0) return { facts: { ...f, balance: 0 }, payment: 0 };
  const facts = { ...f, balance: b2 };
  if (f.type === 'interest_only') return { facts, payment: payment - (Math.round(b * r) - Math.round(b2 * r)) };
  if (f.type === 'linear') {
    const repayment = Math.max(0, payment - Math.round(b * r));
    if (repayment === 0) return { facts, payment };
    const n = Math.ceil(b / repayment);
    return { facts, payment: Math.round((mode === 'payment' ? b2 / n : repayment) + b2 * r) };
  }
  // An annuity: the same number of payments at a lower amount, or the same amount for fewer payments.
  // Over the same term the payment falls in step with the balance; rounded up, so the term never gets longer.
  if (mode === 'term' || monthsToRepay(b, f.ratePct, payment) === null) return { facts, payment };
  return { facts, payment: Math.ceil((payment * b2) / b) };
}

/** Interest still to pay until the mortgage is repaid: month by month, at the new rate after the fixed period. */
export function interestLeft(f: MortgageFacts, payment: number, nextDue: Day, t: Day): number | null {
  if (f.balance <= 0) return 0;
  if (f.type === 'savings') return null;
  const v = viewOf(f, payment, nextDue, t);
  const newRate = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateAt = (d: Day) => (!v.rateEnded && d >= f.fixedUntil ? newRate : f.ratePct);
  let bal = f.balance,
    total = 0;
  if (f.type === 'interest_only') {
    const n = v.interestOnly?.monthsToEnd;
    if (n == null) return null;
    for (let k = 0; k < n; k++) total += (bal * rateAt(addMonths(nextDue, k))) / 1200;
    return Math.round(total);
  }
  for (let k = 0; k < 720 && bal > 0.5; k++) {
    const d = addMonths(nextDue, k),
      i = (bal * rateAt(d)) / 1200;
    const pay =
      f.type === 'linear'
        ? v.repayment + i
        : !v.rateEnded && d >= f.fixedUntil && v.newPayment !== null
          ? v.newPayment
          : payment;
    if (pay <= i) return null;
    bal -= Math.min(bal, pay - i);
    total += i;
  }
  return bal > 0.5 ? null : Math.round(total);
}

export const figures = (f: MortgageFacts, payment: number, nextDue: Day, t: Day): SimFigures => {
  if (f.balance <= 0) return { balance: 0, payment: 0, interest: 0, monthsLeft: 0, payoffDate: null, interestLeft: 0 };
  const v = viewOf(f, payment, nextDue, t);
  return {
    balance: f.balance,
    payment,
    interest: v.interest,
    monthsLeft: v.monthsLeft,
    payoffDate: v.payoffDate,
    interestLeft: interestLeft(f, payment, nextDue, t),
  };
};

/** The simulation for the card: what was paid extra, and the figures before and after the lender processes it. */
export function simulation(
  f: MortgageFacts,
  payment: number,
  nextDue: Day,
  t: Day,
  extras: ExtraPaid[],
  sim: Simulate,
): Simulation {
  const total = Math.round(extras.reduce((x, e) => x + e.amount, 0));
  const savings = f.type === 'savings';
  const p = savings ? null : processed(f, payment, total, sim.mode);
  return {
    on: sim.on,
    mode: sim.mode,
    extras,
    total,
    possible: !!p,
    reason: savings
      ? 'With a savings mortgage the lender puts extra money in the blocked savings, by its own rules: fill in the new savings balance when it confirms.'
      : total === 0
        ? 'Nothing paid extra to your lender since you last filled in the balance.'
        : null,
    modeMatters: f.type !== 'interest_only',
    before: figures(f, payment, nextDue, t),
    after: p ? figures(p.facts, p.payment, nextDue, t) : null,
  };
}

/** Extra repayments to the lender of a mortgage pattern, made after the balance was filled in. */
export async function mortgageExtras(c: Pick<Client, 'query'>, userId: string, seriesId: string): Promise<ExtraPaid[]> {
  return (
    await c.query(
      `SELECT booking_date AS date, -amount::float8 AS amount FROM transaction
     WHERE user_id = $1 AND status = 'booked' AND amount < 0 AND recurring_series_id IS NULL AND NOT is_internal_transfer
       AND created_at > (SELECT p.updated_at FROM financial_product p WHERE p.user_id = $1 AND p.series_id = $2)
       AND counterparty_account = (SELECT counterparty_account FROM transaction WHERE user_id = $1 AND recurring_series_id = $2 AND counterparty_account IS NOT NULL ORDER BY booking_date DESC LIMIT 1)
     ORDER BY booking_date`,
      [userId, seriesId],
    )
  ).rows as ExtraPaid[];
}

/** The simulate setting as stored, or off. */
export const readSimulate = (v: unknown): Simulate => {
  const o = (v ?? {}) as Partial<Simulate>;
  return { on: o.on === true, mode: SIM_MODES.includes(o.mode as SimMode) ? (o.mode as SimMode) : 'payment' };
};

/** The facts and payment to work with: as processed when the switch is on and there is something to process. */
/** The monthly payment to work from: the new contract's until the bank shows it, else the bank's. */
export const basePayment = (f: MortgageFacts, payment: number) => f.contract?.payment ?? payment;

export async function effectiveMortgage(
  c: Pick<Client, 'query'>,
  userId: string,
  seriesId: string,
  f: MortgageFacts,
  payment: number,
  simRaw: unknown,
) {
  const sim = readSimulate(simRaw);
  // A new rate contract: its payment counts from the next payment, before the bank shows it.
  payment = basePayment(f, payment);
  if (!sim.on || f.type === 'savings') return { facts: f, payment, simulated: false };
  const total = (await mortgageExtras(c, userId, seriesId)).reduce((x, e) => x + e.amount, 0);
  const p = processed(f, payment, total, sim.mode);
  return p ? { ...p, simulated: true } : { facts: f, payment, simulated: false };
}
