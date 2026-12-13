import type { FastifyInstance } from 'fastify';
import { exampleInvestment, investmentView, InvestmentError, looksLikeInvestment, readInvestmentFacts, warnInvestments, type InvestmentFacts } from './investments.js';
import { exampleInsurance, insuranceView, InsuranceError, looksLikeInsurance, readInsuranceFacts, warnInsurance, type InsuranceFacts } from './insurance.js';
import { exampleLoan, LOAN_KINDS, loanChanges, LoanError, loanView, looksLikeLoan, readLoanFacts, warnLoans, type LoanFacts } from './loans.js';
import { exampleSavingsTax, kewView, readSavingsTax, TaxError, type KewView, type SavingsTax } from './kew.js';
import { pool, tx, type Client } from './db.js';
import { addMonths, diffDays, monthStart, today, type Day } from './dates.js';
import { recompute } from './budget.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { categoryById } from './reference.js';
import { basePayment, effectiveMortgage, mortgageExtras, readSimulate, simulation, SIM_MODES, type SimMode } from './simulate.js';

/**
 * Financial products behind a recurring payment. Bank data shows the payment, not the product: the
 * facts come from the user's own papers (or from example figures). A mortgage is the first kind;
 * the facts turn the payment into what is left to repay and what happens when the fixed rate ends.
 */
export interface MortgageFacts {
  /**
   * How it is repaid: an annuity (the same payment every month, the default), linear (the same
   * repayment every month, so the payment falls), interest only (nothing is repaid, optionally until an
   * end date when the whole loan is due at once), or interest only with a blocked savings account that
   * pays it off (a savings mortgage, ROH + ROS).
   */
  type?: MortgageType;
  /** Still to repay now, in cents. With a savings mortgage: the loan, which stays the same until the savings pay it off. */
  balance: number;
  /** The interest rate now, in percent a year. */
  ratePct: number;
  /** The day the fixed rate ends. */
  fixedUntil: Day;
  /** What the home is worth, in cents (optional). */
  homeValue?: number | null;
  /** The rate expected after the fixed period (optional): the example rate when left out. */
  newRatePct?: number | null;
  /** The blocked savings account of a savings mortgage. */
  savings?: SavingsPart | null;
  /** Interest only: the day the whole loan must be repaid at once (optional). */
  endDate?: Day | null;
  /** A new rate contract recorded from the Mortgage page, until the user fills in the lender's figures. */
  contract?: RateContract | null;
}
/** A fixed rate broken early: the new payment counts from the next payment until the bank shows it. */
export interface RateContract {
  on: Day; from: Day; years: number; way: 'pay' | 'average'; penalty: number; payment: number;
  /** The facts before, to undo it. */
  before: { ratePct: number; fixedUntil: Day; newRatePct: number | null };
}
export type MortgageType = 'annuity' | 'linear' | 'interest_only' | 'savings';
export const MORTGAGE_TYPES: MortgageType[] = ['annuity', 'linear', 'interest_only', 'savings'];

/** A blocked savings account next to an interest-only loan: at the target date its value pays off the loan. */
export interface SavingsPart {
  /** What is in it now, in cents. */
  balance: number;
  /** The interest it earns, in percent a year. */
  ratePct: number;
  /** What it should hold at the target date, in cents (usually the loan). */
  target: number;
  targetDate: Day;
  /** Taken out before 2013 as a KEW, SEW or BEW: the tax facts for the exemption at the payout (optional). */
  tax?: SavingsTax | null;
}

/** What a new 10-year fixed rate costs in the example: used when the user does not say what to expect. */
export const EXAMPLE_NEW_RATE = 3.8;
/** A real calendar day: 2027-02-30 is not one. */
const isDay = (v: unknown): v is Day => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const money0 = (cents: number) => eur.format(Math.round(cents / 100));
const pct = (p: number) => `${p.toFixed(2).replace(/0$/, '')}%`;

export class FactsError extends Error { constructor(message: string, public field: string) { super(message); } }

/** Reads the facts of a mortgage from a request; throws a FactsError naming the field that is wrong. */
export function readMortgageFacts(v: unknown, t: Day): MortgageFacts {
  const b = (v ?? {}) as Record<string, unknown>;
  const cents = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x > 0 && x <= 5_000_000_000;
  const rate = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 15;
  if (!cents(b.balance)) throw new FactsError('Still to repay must be more than €0', 'balance');
  if (!rate(b.ratePct)) throw new FactsError('The interest rate must be between 0 and 15%', 'ratePct');
  if (!isDay(b.fixedUntil) || b.fixedUntil > addMonths(t, 360)) throw new FactsError('Rate fixed until must be a date within 30 years', 'fixedUntil');
  if (b.homeValue != null && !cents(b.homeValue)) throw new FactsError('The home value must be more than €0', 'homeValue');
  if (b.newRatePct != null && !rate(b.newRatePct)) throw new FactsError('The rate after that must be between 0 and 15%', 'newRatePct');
  const base: MortgageFacts = { type: 'annuity', balance: b.balance as number, ratePct: Math.round((b.ratePct as number) * 100) / 100, fixedUntil: b.fixedUntil,
    homeValue: (b.homeValue as number | null | undefined) ?? null, newRatePct: b.newRatePct == null ? null : Math.round((b.newRatePct as number) * 100) / 100 };
  if (b.type === undefined || b.type === 'annuity') return base;
  if (!MORTGAGE_TYPES.includes(b.type as MortgageType)) throw new FactsError('How it is repaid must be annuity, linear, interest_only or savings', 'type');
  if (b.type === 'linear') return { ...base, type: 'linear' };
  if (b.type === 'interest_only') {
    if (b.endDate != null && (!isDay(b.endDate) || b.endDate <= t || b.endDate > addMonths(t, 480))) throw new FactsError('Repaid at once on must be a date within 40 years from today, or empty', 'endDate');
    return { ...base, type: 'interest_only', endDate: (b.endDate as Day | null | undefined) ?? null };
  }
  const v2 = (b.savings ?? {}) as Record<string, unknown>;
  if (!(typeof v2.balance === 'number' && Number.isInteger(v2.balance) && v2.balance >= 0 && v2.balance <= 5_000_000_000)) throw new FactsError('The savings now must be €0 or more', 'savings.balance');
  if (!rate(v2.ratePct)) throw new FactsError('The savings rate must be between 0 and 15%', 'savings.ratePct');
  if (!cents(v2.target)) throw new FactsError('The target amount must be more than €0', 'savings.target');
  if ((v2.balance as number) > (v2.target as number)) throw new FactsError('The savings now are more than the target: the loan would be paid off already', 'savings.balance');
  if (!isDay(v2.targetDate) || v2.targetDate <= t || v2.targetDate > addMonths(t, 360)) throw new FactsError('The target date must be a date within 30 years from today', 'savings.targetDate');
  let tax: SavingsTax | null;
  try { tax = readSavingsTax(v2.tax, t); } catch (e) { if (e instanceof TaxError) throw new FactsError(e.message, e.field); throw e; }
  return { ...base, type: 'savings', savings: { balance: v2.balance as number, ratePct: Math.round((v2.ratePct as number) * 100) / 100, target: v2.target as number, targetDate: v2.targetDate, tax } };
}

/** The monthly payment that repays a balance in a number of months (an annuity). */
export function annuity(balance: number, ratePct: number, months: number): number {
  if (months <= 0) return balance;
  const r = ratePct / 1200;
  return r === 0 ? balance / months : (balance * r) / (1 - (1 + r) ** -months);
}

/** How many more payments of this size it takes to repay the balance; null when the payment does not even cover the interest. */
export function monthsToRepay(balance: number, ratePct: number, payment: number): number | null {
  const r = ratePct / 1200;
  if (payment <= balance * r) return null;
  return Math.min(720, Math.ceil(r === 0 ? balance / payment : -Math.log(1 - (r * balance) / payment) / Math.log(1 + r)));
}

export interface MortgageView {
  payment: number; interest: number; repayment: number;
  monthsLeft: number | null; payoffDate: Day | null;
  rateEnded: boolean; monthsToRateEnd: number;
  newRatePct: number; newRateIsExample: boolean; balanceAtRateEnd: number; newPayment: number | null; change: number | null;
  ltv: number | null; equity: number | null;
  /** Only for a savings mortgage. */
  savings?: SavingsView;
  /** Only for a linear mortgage: how much the payment falls each month (less interest on a lower balance). */
  monthlyDrop?: number;
  /** Only for interest only. */
  interestOnly?: InterestOnlyView;
}

export interface InterestOnlyView {
  /** The day the whole loan is due at once, or null when there is none (until the home is sold). */
  endDate: Day | null;
  dueAtEnd: number;
  /** Payments still to go until then, and what to set aside each month to have the loan by then. */
  monthsToEnd: number | null;
  saveMonthly: number | null;
}

export interface SavingsView {
  balance: number; ratePct: number; target: number; targetDate: Day;
  /** Of each payment, what goes into the blocked savings. */
  deposit: number;
  /** What the savings earn this month, and what the mortgage really costs: interest paid minus interest earned. */
  earned: number; netCost: number;
  /** Payments still to go into the savings until the target date, and what the savings will hold then. */
  monthsToTarget: number; projected: number;
  /** Positive: short of the target; negative: more than it. */
  shortfall: number;
  /** The deposit a month that reaches the target exactly. */
  depositNeeded: number;
  /** What the savings pay off at the target date, the loan left after that, and the payment after that. */
  paysOff: number; loanLeft: number; paymentAfter: number;
  /** The payment just before the payout (interest at the rate then, plus the deposit), and what stops at the payout. */
  interestBefore: number; paymentBefore: number; depositStops: number; interestStops: number;
  /** The first day without the deposit and with less (or no) interest: the month after the target date. */
  payoutFrom: Day;
  /** The tax at the payout, when the tax facts are given. */
  taxView: KewView | null;
}

/** What a balance grows to with a deposit at the end of each month, after a number of months. */
export const grow = (start: number, deposit: number, ratePct: number, months: number) => {
  const r = ratePct / 1200, g = (1 + r) ** months;
  return start * g + (r === 0 ? deposit * months : (deposit * (g - 1)) / r);
};
/** The number of monthly payments from nextDue up to and including the month of the target date (a payment moved past a weekend still counts). */
const paymentsUntil = (nextDue: Day, until: Day) => { let n = 0; while (n < 720 && addMonths(nextDue, n).slice(0, 7) <= until.slice(0, 7)) n++; return n; };

/**
 * A savings mortgage (ROH + ROS): the loan is interest only, the rest of the payment goes into a
 * blocked savings account that earns interest. At the target date the savings pay off the loan.
 */
export function savingsMortgageView(f: MortgageFacts, payment: number, nextDue: Day, t: Day): MortgageView {
  const sv = f.savings!;
  const interest = Math.round((f.balance * f.ratePct) / 1200);
  const deposit = Math.max(0, payment - interest);
  const n = paymentsUntil(nextDue, sv.targetDate);
  const projected = Math.round(grow(sv.balance, deposit, sv.ratePct, n));
  const r = sv.ratePct / 1200, g = (1 + r) ** n;
  const depositNeeded = n === 0 ? 0 : Math.max(0, Math.round(r === 0 ? (sv.target - sv.balance) / n : ((sv.target - sv.balance * g) * r) / (g - 1)));
  const paysOff = Math.min(f.balance, projected), loanLeft = f.balance - paysOff;
  const newRatePct = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateEnded = f.fixedUntil <= t;
  const rateAfter = (d: Day) => (d >= f.fixedUntil ? newRatePct : f.ratePct);
  const newPayment = rateEnded || f.fixedUntil >= sv.targetDate ? null : Math.round((f.balance * newRatePct) / 1200) + deposit;
  const earned = Math.round(sv.balance * r);
  const net = f.balance - sv.balance;
  const interestBefore = Math.round((f.balance * rateAfter(sv.targetDate)) / 1200);
  const paymentAfter = Math.round((loanLeft * rateAfter(sv.targetDate)) / 1200);
  return {
    payment, interest, repayment: deposit,
    monthsLeft: n, payoffDate: loanLeft === 0 ? sv.targetDate : null,
    rateEnded, monthsToRateEnd: Math.max(0, Math.round(diffDays(f.fixedUntil, t) / 30.44)),
    newRatePct, newRateIsExample: f.newRatePct == null, balanceAtRateEnd: f.balance, newPayment, change: newPayment === null ? null : newPayment - payment,
    ltv: f.homeValue ? Math.round((net / f.homeValue) * 100) : null, equity: f.homeValue ? f.homeValue - net : null,
    savings: { ...sv, deposit, earned, netCost: interest - earned, monthsToTarget: n, projected, shortfall: sv.target - projected, depositNeeded,
      paysOff, loanLeft, paymentAfter, interestBefore, paymentBefore: interestBefore + deposit, depositStops: deposit, interestStops: interestBefore - paymentAfter,
      payoutFrom: addMonths(monthStart(sv.targetDate), 1),
      taxView: sv.tax ? kewView(sv.tax, { projected, paysOff, deposit, monthsToTarget: n, targetDate: sv.targetDate }, t) : null },
  };
}

/** Payments before the fixed rate ends, counted from nextDue. */
const paymentsBefore = (nextDue: Day, until: Day) => { let n = 0; while (n < 720 && addMonths(nextDue, n) < until) n++; return n; };

/**
 * A linear mortgage: the same repayment every month, so the balance falls evenly, the interest with
 * it, and the payment a little every month. The repayment follows from today's payment.
 */
export function linearMortgageView(f: MortgageFacts, payment: number, nextDue: Day, t: Day): MortgageView {
  const r = f.ratePct / 1200;
  const interest = Math.round(f.balance * r);
  const repayment = Math.max(0, payment - interest);
  const monthsLeft = repayment > 0 ? Math.min(720, Math.ceil(f.balance / repayment)) : null;
  const newRatePct = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateEnded = f.fixedUntil <= t;
  const balAt = Math.max(0, f.balance - paymentsBefore(nextDue, f.fixedUntil) * repayment);
  const newPayment = rateEnded || balAt === 0 || repayment === 0 ? null : Math.round(repayment + balAt * newRatePct / 1200);
  return {
    payment, interest, repayment,
    monthsLeft, payoffDate: monthsLeft === null ? null : addMonths(nextDue, monthsLeft - 1),
    rateEnded, monthsToRateEnd: Math.max(0, Math.round(diffDays(f.fixedUntil, t) / 30.44)),
    newRatePct, newRateIsExample: f.newRatePct == null, balanceAtRateEnd: Math.round(balAt),
    newPayment, change: newPayment === null ? null : newPayment - Math.round(repayment + balAt * r),
    ltv: f.homeValue ? Math.round((f.balance / f.homeValue) * 100) : null, equity: f.homeValue ? f.homeValue - f.balance : null,
    monthlyDrop: Math.round(repayment * r),
  };
}

/** Interest only: nothing is repaid. With an end date the whole loan is due at once on that day. */
export function interestOnlyView(f: MortgageFacts, payment: number, nextDue: Day, t: Day): MortgageView {
  const interest = Math.round(f.balance * f.ratePct / 1200);
  const newRatePct = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateEnded = f.fixedUntil <= t;
  const end = f.endDate ?? null;
  const monthsToEnd = end ? paymentsUntil(nextDue, end) : null;
  const newPayment = rateEnded || (end && f.fixedUntil >= end) ? null : Math.round(f.balance * newRatePct / 1200);
  return {
    payment, interest, repayment: 0,
    monthsLeft: monthsToEnd, payoffDate: end,
    rateEnded, monthsToRateEnd: Math.max(0, Math.round(diffDays(f.fixedUntil, t) / 30.44)),
    newRatePct, newRateIsExample: f.newRatePct == null, balanceAtRateEnd: f.balance, newPayment, change: newPayment === null ? null : newPayment - payment,
    ltv: f.homeValue ? Math.round((f.balance / f.homeValue) * 100) : null, equity: f.homeValue ? f.homeValue - f.balance : null,
    interestOnly: { endDate: end, dueAtEnd: f.balance, monthsToEnd, saveMonthly: monthsToEnd ? Math.round(f.balance / monthsToEnd) : null },
  };
}

/** The view of any kind of mortgage. */
export const viewOf = (f: MortgageFacts, payment: number, nextDue: Day, t: Day) =>
  f.type === 'savings' && f.savings ? savingsMortgageView(f, payment, nextDue, t)
    : f.type === 'linear' ? linearMortgageView(f, payment, nextDue, t)
      : f.type === 'interest_only' ? interestOnlyView(f, payment, nextDue, t)
        : mortgageView(f, payment, nextDue, t);

/**
 * Works out a mortgage from its facts and the payment the bank data shows. The payment is taken as
 * an annuity: the same amount each month, with less interest and more repayment over time. The
 * next payment is due on nextDue; payments before fixedUntil are at today's rate, after it at the new one.
 */
export function mortgageView(f: MortgageFacts, payment: number, nextDue: Day, t: Day): MortgageView {
  const r = f.ratePct / 1200;
  const interest = Math.round(f.balance * r);
  const monthsLeft = monthsToRepay(f.balance, f.ratePct, payment);
  const newRatePct = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateEnded = f.fixedUntil <= t;
  let before = 0, bal = f.balance;
  for (let d = nextDue; d < f.fixedUntil && before < 720; d = addMonths(nextDue, ++before)) bal = Math.max(0, bal * (1 + r) - payment);
  const left = monthsLeft === null ? null : monthsLeft - before;
  const newPayment = rateEnded || left === null || left <= 0 ? null : Math.round(annuity(bal, newRatePct, left));
  return {
    payment, interest, repayment: payment - interest,
    monthsLeft, payoffDate: monthsLeft === null ? null : addMonths(nextDue, monthsLeft - 1),
    rateEnded, monthsToRateEnd: Math.max(0, Math.round(diffDays(f.fixedUntil, t) / 30.44)),
    newRatePct, newRateIsExample: f.newRatePct == null, balanceAtRateEnd: Math.round(bal), newPayment, change: newPayment === null ? null : newPayment - payment,
    ltv: f.homeValue ? Math.round((f.balance / f.homeValue) * 100) : null, equity: f.homeValue ? f.homeValue - f.balance : null,
  };
}

/** Example figures that fit the payment: 1.9% fixed until the first of the month three months ahead, 25½ years left. */
export function exampleMortgage(payment: number, t: Day): MortgageFacts {
  const balance = Math.round(payment / annuity(1, 1.9, 306) / 100) * 100;
  return { balance, ratePct: 1.9, fixedUntil: addMonths(monthStart(t), 3), homeValue: Math.round((balance * 1.24) / 100_000) * 100_000, newRatePct: null };
}

/**
 * Example figures for a savings mortgage that fit the payment: 3.9% on the loan and on the savings,
 * fixed for two more years, the savings at 45% of the loan and twelve years to go, on track.
 */
export function exampleSavingsMortgage(payment: number, t: Day): MortgageFacts {
  const ratePct = 3.9, months = 144, r = ratePct / 1200, g = (1 + r) ** months, share = 0.45;
  // Loan B with savings 0.45·B now and deposit (payment − B·r) grows to exactly B at the target.
  const balance = Math.round((payment * (g - 1)) / (r * (1 - share) * g) / 10_000) * 10_000;
  // The savings now that reach the loan exactly, rounded up to whole hundreds of euros so the example is on track.
  const deposit = payment - Math.round(balance * r);
  const saved = Math.ceil((balance - (deposit * (g - 1)) / r) / g / 10_000) * 10_000;
  const targetDate = addMonths(monthStart(t), months);
  return { type: 'savings', balance, ratePct, fixedUntil: addMonths(monthStart(t), 24), homeValue: Math.round((balance * 1.6) / 100_000) * 100_000, newRatePct: null,
    savings: { balance: saved, ratePct, target: balance, targetDate, tax: exampleSavingsTax({ balance: saved, ratePct, targetDate }, t) } };
}

/** Example figures for a linear mortgage that fit the payment: 1.9% fixed for three more months, 25½ years left. */
export function exampleLinearMortgage(payment: number, t: Day): MortgageFacts {
  const balance = Math.round(payment / (1 / 306 + 1.9 / 1200) / 10_000) * 10_000;
  return { type: 'linear', balance, ratePct: 1.9, fixedUntil: addMonths(monthStart(t), 3), homeValue: Math.round((balance * 1.3) / 100_000) * 100_000, newRatePct: null };
}

/**
 * Example figures for an interest-only mortgage that fit the payment: 4.6% fixed in 2023 for ten years,
 * so seven more, above today's rates (breaking it is worth working out); repaid at once in 20 years.
 */
export function exampleInterestOnlyMortgage(payment: number, t: Day): MortgageFacts {
  const balance = Math.round((payment * 1200) / 4.6 / 10_000) * 10_000;
  return { type: 'interest_only', balance, ratePct: 4.6, fixedUntil: addMonths(monthStart(t), 84), homeValue: Math.round((balance * 2) / 100_000) * 100_000, newRatePct: null,
    endDate: addMonths(monthStart(t), 240) };
}

/** Example figures for each way of repaying. */
export const examplesFor = (payment: number, t: Day): Record<MortgageType, MortgageFacts> => ({
  annuity: exampleMortgage(payment, t), linear: exampleLinearMortgage(payment, t), interest_only: exampleInterestOnlyMortgage(payment, t), savings: exampleSavingsMortgage(payment, t),
});

/** A payment that looks like a mortgage: in the Mortgage category, or to a lender with mortgage in its name. */
export const looksLikeMortgage = (s: { direction: string; categoryId?: string | null; name?: string | null }) =>
  s.direction === 'out' && (!!s.categoryId && categoryById(s.categoryId)?.path === 'living.housing.mortgage' || /hypothe|mortgage/i.test(s.name ?? ''));

/** From when a pattern's amount changes, and to what: a mortgage whose fixed rate ends within the forecast. */
export interface AmountChange { from: Day; amount: number; note: string; kind: 'rate' | 'payoff' | 'step' | 'balloon' | 'premium' }

/** An insurance premium changes on the day the insurer's letter gives. */
export const insuranceChanges = (f: InsuranceFacts): AmountChange[] =>
  f.newPremium !== null && f.newFrom ? [{ from: f.newFrom, amount: f.newPremium, kind: 'premium', note: 'the new premium from your insurer' }] : [];
/** How far ahead a linear mortgage gets a new amount each month: the forecast does not look further. */
const STEP_MONTHS = 15;
export function mortgageChanges(f: MortgageFacts, payment: number, nextDue: Day, t: Day): AmountChange[] {
  const v = viewOf(f, payment, nextDue, t), out: AmountChange[] = [];
  const rateNote = `at ${pct(v.newRatePct)} after the fixed rate ends, an estimate`;
  const paidOff = (months: number | null) => {
    if (months !== null && months < 720) out.push({ from: monthStart(addMonths(nextDue, months)), amount: 0, kind: 'payoff', note: 'the mortgage is paid off' });
  };
  if (f.type === 'linear') {
    // Each month a little less: the same repayment, interest on a lower balance (at the new rate once the fixed rate ends).
    const n = v.monthsLeft ?? 0;
    for (let k = 1; k < Math.min(n, STEP_MONTHS); k++) {
      const d = addMonths(nextDue, k), bal = f.balance - k * v.repayment, rate = d >= f.fixedUntil && !v.rateEnded ? v.newRatePct : f.ratePct;
      const firstNew = d >= f.fixedUntil && addMonths(nextDue, k - 1) < f.fixedUntil && !v.rateEnded;
      out.push({ from: monthStart(d), amount: Math.round(v.repayment + bal * rate / 1200), kind: firstNew ? 'rate' : 'step', note: firstNew ? rateNote : 'linear: a little less interest every month' });
    }
    if (v.newPayment !== null && paymentsBefore(nextDue, f.fixedUntil) >= STEP_MONTHS) out.push({ from: f.fixedUntil, amount: v.newPayment, kind: 'rate', note: rateNote });
    paidOff(v.monthsLeft);
    return out;
  }
  if (v.newPayment !== null) out.push({ from: f.fixedUntil, amount: v.newPayment, kind: 'rate', note: rateNote });
  if (!f.type || f.type === 'annuity') paidOff(v.monthsLeft);
  const io = v.interestOnly;
  if (io?.endDate && io.endDate > t) {
    // The month of the end date: the whole loan at once, with that month's interest. Nothing after it.
    const rate = io.endDate >= f.fixedUntil && !v.rateEnded ? v.newRatePct : f.ratePct;
    out.push({ from: monthStart(io.endDate), amount: io.dueAtEnd + Math.round(f.balance * rate / 1200), kind: 'balloon', note: `the whole loan of ${money0(io.dueAtEnd)} is due at once` });
    out.push({ from: addMonths(monthStart(io.endDate), 1), amount: 0, kind: 'payoff', note: 'the mortgage is repaid' });
  }
  const sv = v.savings;
  // From the month after the target date the savings have paid off the loan: the deposit stops, and so does
  // the interest on what they paid off. What is left of the payment is interest on the loan they did not cover.
  if (sv && sv.targetDate > t) out.push({ from: sv.payoutFrom, amount: sv.paymentAfter, kind: 'payoff', note: payoutNote(sv) });
  return out;
}

/** What stops when the savings pay out, in words. */
export const payoutNote = (sv: SavingsView) => sv.loanLeft === 0
  ? `the savings paid off the loan: the ${money0(sv.depositStops)} deposit and ${money0(sv.interestBefore)} interest stop`
  : `the savings paid off ${money0(sv.paysOff)}: the ${money0(sv.depositStops)} deposit stops and the interest drops by ${money0(sv.interestStops)} to ${money0(sv.paymentAfter)} on the ${money0(sv.loanLeft)} left`;

/** The note on a payment changed by a simulated extra repayment. */
const SIM_NOTE = 'simulated: your extra repayment as processed by your lender';

/** A mortgage's changes; with the switch on, an extra repayment counts as processed by the lender from the next payment. */
export async function mortgageChangesFor(c: Pick<Client, 'query'>, userId: string, seriesId: string, f: MortgageFacts, payment: number, next: Day, t: Day, simulate: unknown): Promise<AmountChange[]> {
  const e = await effectiveMortgage(c, userId, seriesId, f, payment, simulate);
  if (!e.simulated) {
    const contract = f.contract && Math.round(f.contract.payment) !== Math.round(payment)
      ? [{ from: next, amount: e.payment, kind: 'rate' as const, note: `your new rate contract: ${pct(f.ratePct)} fixed for ${f.contract.years} years` }] : [];
    return [...contract, ...mortgageChanges(f, e.payment, next, t)];
  }
  if (e.facts.balance === 0) return [{ from: next, amount: 0, kind: 'payoff', note: SIM_NOTE }];
  return [...(Math.round(e.payment) !== Math.round(payment) ? [{ from: next, amount: e.payment, kind: 'step' as const, note: SIM_NOTE }] : []), ...mortgageChanges(e.facts, e.payment, next, t)];
}

/** The changes per pattern, for the forecast. */
export async function amountChanges(c: Pick<Client, 'query'>, userId: string, t: Day): Promise<Map<string, AmountChange[]>> {
  const rows = (await c.query(
    `SELECT p.series_id, p.facts, p.simulate, s.amount_expected::float8 AS payment, s.next_expected AS next FROM financial_product p JOIN recurring_series s ON s.id = p.series_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL`, [userId])).rows;
  const out = new Map<string, AmountChange[]>();
  for (const r of rows) { const ch = await mortgageChangesFor(c, userId, r.series_id, r.facts, r.payment, r.next, t, r.simulate); if (ch.length) out.set(r.series_id, ch); }
  for (const r of (await c.query(`SELECT series_id, facts FROM financial_product WHERE user_id = $1 AND kind = 'insurance' AND status = 'active'`, [userId])).rows) {
    const ch = insuranceChanges(r.facts); if (ch.length) out.set(r.series_id, ch);
  }
  for (const [id, ch] of await loanChanges(c, userId, t)) out.set(id, ch);
  return out;
}

export const MORTGAGE_RATE_RULE: RuleInput = {
  name: 'Your fixed mortgage rate ends', trigger: { type: 'event', event: 'mortgage_rate_ending' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: 'Your fixed rate ends on {{date}} 🏠', body: 'At {{new_rate}} your payment would be about {{new_payment}}: {{change}} a month. Your outlook already counts with it. Ask your lender for their offer in time and compare it with others.' },
};

/** Nudges six, three and one month before a fixed rate ends: once for each. */
export async function warnMortgages(c: Client, userId: string, t: Day) {
  const rows = (await c.query(
    `SELECT p.series_id, p.facts, s.amount_expected::float8 AS payment, s.next_expected AS next, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Your mortgage') AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL AND (p.facts->>'fixedUntil')::date > $2`, [userId, t])).rows;
  const subjects = [];
  for (const r of rows) {
    const days = diffDays(r.facts.fixedUntil, t);
    const stage = days <= 31 ? '1m' : days <= 92 ? '3m' : days <= 183 ? '6m' : null;
    const v = viewOf(r.facts, r.payment, r.next, t);
    if (!stage || v.change === null) continue;
    // The pattern is the subject, so entering the facts again does not nudge a second time.
    subjects.push({ id: r.series_id, name: r.name, amount: v.newPayment!, date: r.facts.fixedUntil as Day, key: stage,
      vars: { new_rate: pct(v.newRatePct), new_payment: money0(v.newPayment!), change: `${v.change >= 0 ? '+' : '−'}${money0(Math.abs(v.change))}` } });
  }
  let n = 0;
  if (subjects.length) {
    await ensureRule(c, userId, 'mortgage_rate_ending', MORTGAGE_RATE_RULE);
    n += await evaluateRules(c, userId, t, 'mortgage_rate_ending', subjects);
  }
  return n + await warnSavingsTargets(c, userId, t) + await warnEndDates(c, userId, t);
}

export const MORTGAGE_END_RULE: RuleInput = {
  name: 'Your interest-only mortgage must be repaid', trigger: { type: 'event', event: 'mortgage_end_date' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: 'Your mortgage of {{amount}} is due on {{date}} 🏠', body: 'It is interest only, so the whole loan must be repaid at once {{when}}. {{advice}}' },
};

/** Nudges two years, one year and three months before the whole loan of an interest-only mortgage is due. */
export async function warnEndDates(c: Client, userId: string, t: Day) {
  const rows = (await c.query(
    `SELECT p.series_id, p.facts, s.amount_expected::float8 AS payment, s.next_expected AS next, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Your mortgage') AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL AND p.facts->>'type' = 'interest_only'
       AND (p.facts->>'endDate')::date > $2`, [userId, t])).rows;
  const subjects = [];
  for (const r of rows) {
    const io = viewOf(r.facts, r.payment, r.next, t).interestOnly!;
    const days = diffDays(io.endDate!, t);
    const stage = days <= 92 ? '3m' : days <= 366 ? '12m' : days <= 731 ? '24m' : null;
    if (!stage) continue;
    subjects.push({ id: r.series_id, name: r.name, amount: io.dueAtEnd, date: io.endDate!, key: stage, vars: {
      when: stage === '3m' ? 'in less than three months' : stage === '12m' ? 'within a year' : 'within two years',
      advice: stage === '3m' ? 'Make sure the money or a new mortgage is arranged; your outlook counts with the full amount.'
        : `Ask your lender in time about a new mortgage, or set aside about ${money0(io.saveMonthly ?? io.dueAtEnd)} a month.`,
    } });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'mortgage_end_date', MORTGAGE_END_RULE);
  return evaluateRules(c, userId, t, 'mortgage_end_date', subjects);
}

export const MORTGAGE_SAVINGS_RULE: RuleInput = {
  name: 'Your mortgage savings reach their target date', trigger: { type: 'event', event: 'mortgage_savings_target' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: '{{headline}} 🏠', body: 'On {{date}} the blocked savings are expected to hold {{projected}}. {{verdict}}' },
};

/** The tax at the payout in one sentence, for the nudge; empty without tax facts. */
export const taxSentence = (k: KewView | null) => !k ? ''
  : !k.eligible ? ' It started in 2013 or later, so it is not a KEW, SEW or BEW: the savings count in box 3.'
  : k.taxFree ? ` Tax: the payout stays within the exemption of ${money0(k.available)}, so no income tax, as long as the premiums were paid every year within the 1:10 band.`
  : k.taxable !== null ? ` Tax: about ${money0(k.taxable)} of accrued interest is above the exemption and is taxed in box 1; your provider's statement gives the exact figures.`
  : ` Tax: the payout is more than the exemption of ${money0(k.available)}; fill in the premiums paid to see what is taxed.`;

/** Nudges a year and a month before the savings of a savings mortgage pay off the loan, saying whether they will be enough. */
export async function warnSavingsTargets(c: Client, userId: string, t: Day) {
  const rows = (await c.query(
    `SELECT p.series_id, p.facts, s.amount_expected::float8 AS payment, s.next_expected AS next, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Your mortgage') AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL AND p.facts->>'type' = 'savings'
       AND (p.facts#>>'{savings,targetDate}')::date > $2`, [userId, t])).rows;
  const subjects = [];
  for (const r of rows) {
    const sv = viewOf(r.facts, r.payment, r.next, t).savings!;
    const days = diffDays(sv.targetDate, t);
    const stage = days <= 31 ? '1m' : days <= 366 ? '12m' : null;
    if (!stage) continue;
    const short = sv.shortfall > 0;
    subjects.push({ id: r.series_id, name: r.name, amount: sv.projected, date: sv.targetDate, key: stage, vars: {
      headline: short ? `Your mortgage savings fall ${money0(sv.shortfall)} short` : 'Your savings will pay off your mortgage',
      projected: money0(sv.projected),
      verdict: (short
        ? `That is ${money0(sv.shortfall)} less than the target of ${money0(sv.target)}${sv.loanLeft ? `, so ${money0(sv.loanLeft)} of the loan stays` : ''}. Ask your lender in time: a higher deposit (about ${money0(sv.depositNeeded)} a month) or keeping the rest as a loan.`
        : `Enough for the target of ${money0(sv.target)}: ${sv.loanLeft ? `the loan goes down to ${money0(sv.loanLeft)}` : 'the loan is paid off and the monthly payment stops'}. Your outlook already counts with it.`) + taxSentence(sv.taxView),
    } });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'mortgage_savings_target', MORTGAGE_SAVINGS_RULE);
  return evaluateRules(c, userId, t, 'mortgage_savings_target', subjects);
}

/** The product behind a pattern as the app shows it, or what the app suggests it might be. */
export async function productFor(c: Pick<Client, 'query'>, userId: string, s: { id: string; direction: string; categoryId?: string | null; name?: string | null; purpose?: string | null; amount: number; nextExpected: Day | null; endDate?: Day | null; cadence: string }, t: Day) {
  const p = (await c.query(`SELECT id, kind, status, facts, example, simulate, updated_at AS "updatedAt" FROM financial_product WHERE user_id = $1 AND series_id = $2`, [userId, s.id])).rows[0];
  const monthly = s.cadence === 'monthly' && !!s.nextExpected;
  // Investing: the deposits come from the bank, the value from the user.
  if (p?.kind === 'investment' || (!p && looksLikeInvestment(s))) {
    const facts = p?.status === 'active' ? p.facts as InvestmentFacts : null;
    const view = await investmentView(c, userId, s.id, facts, t);
    const exampleInvest = await exampleInvestment(c, userId, s.id, t);
    if (!p) return { product: null, dismissed: false, dismissedKind: null, suggest: 'investment', investment: view, exampleInvestment: exampleInvest };
    if (p.status === 'dismissed') return { product: null, dismissed: true, dismissedKind: 'investment', suggest: null };
    return { product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view }, dismissed: false, dismissedKind: null, suggest: null, exampleInvestment: exampleInvest };
  }
  // Insurance: the premium comes from the bank, what it covers from the user.
  if (p?.kind === 'insurance' || (!p && looksLikeInsurance(s) && !looksLikeMortgage(s))) {
    const exampleIns = exampleInsurance(s, t);
    if (!p) return { product: null, dismissed: false, dismissedKind: null, suggest: 'insurance', exampleInsurance: exampleIns };
    if (p.status === 'dismissed') return { product: null, dismissed: true, dismissedKind: 'insurance', suggest: null };
    const view = await insuranceView(c, userId, s, p.facts as InsuranceFacts, t);
    return { product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view }, dismissed: false, dismissedKind: null, suggest: null, exampleInsurance: exampleIns };
  }
  // A debt paid off from outside: the repayment comes from the bank, what is still to repay from the user's statement.
  if (p?.kind === 'loan' || (!p && looksLikeLoan(s) && !looksLikeMortgage(s))) {
    // Example figures for the kind it looks like, and for each kind to switch to.
    const exampleL = exampleLoan(s, t), exampleLoans = Object.fromEntries(LOAN_KINDS.map((k) => [k, exampleLoan(s, t, k)]));
    if (!p) return { product: null, dismissed: false, dismissedKind: null, suggest: 'loan', exampleLoan: exampleL, exampleLoans };
    if (p.status === 'dismissed') return { product: null, dismissed: true, dismissedKind: 'loan', suggest: null };
    const view = await loanView(c, userId, s, p.facts as LoanFacts, t);
    return { product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view }, dismissed: false, dismissedKind: null, suggest: null, exampleLoan: exampleL, exampleLoans };
  }
  const suggest = !p && monthly && looksLikeMortgage(s) ? 'mortgage' : null;
  const can = (suggest || p?.kind === 'mortgage') && monthly;
  const examples = can ? examplesFor(s.amount, t) : null;
  const ex = { example: examples?.annuity ?? null, exampleSavings: examples?.savings ?? null, examples, exampleNewRate: EXAMPLE_NEW_RATE };
  if (!p || p.status === 'dismissed') return { product: null, dismissed: p?.status === 'dismissed', dismissedKind: p?.status === 'dismissed' ? p.kind : null, suggest, ...ex };
  if (!monthly) return { product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view: null }, dismissed: false, dismissedKind: null, suggest: null, ...ex };
  // Extra repayments not yet in the balance, and the mortgage as if the lender had processed them.
  const pay = basePayment(p.facts, s.amount);
  const sim = simulation(p.facts, pay, s.nextExpected!, t, await mortgageExtras(c, userId, s.id), readSimulate(p.simulate));
  const e = await effectiveMortgage(c, userId, s.id, p.facts, s.amount, p.simulate);
  const view = e.simulated && e.facts.balance > 0 ? viewOf(e.facts, e.payment, s.nextExpected!, t) : viewOf(p.facts, pay, s.nextExpected!, t);
  return { product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view, simulation: sim }, dismissed: false, dismissedKind: null, suggest: null, ...ex };
}

/** Date markers for the outlook: the days a payment changes. */
export async function outlookEvents(c: Pick<Client, 'query'>, userId: string, t: Day, until: Day) {
  const names = new Map((await c.query(
    `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Mortgage') AS name FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id WHERE s.user_id = $1`, [userId])).rows.map((r) => [r.id, r.name]));
  const out: { date: Day; text: string; name: string; seriesId: string; change: number }[] = [];
  for (const [seriesId, changes] of await amountChanges(c, userId, t)) {
    let pay = (await c.query(`SELECT amount_expected::float8 AS a FROM recurring_series WHERE id = $1`, [seriesId])).rows[0].a;
    for (const ch of changes) {
      if (ch.kind === 'step') { pay = ch.amount; continue; }
      if (ch.from <= until) out.push({ date: ch.from, seriesId, change: ch.amount - pay, name: names.get(seriesId) ?? 'Mortgage',
        text: ch.kind === 'payoff' ? (ch.amount === 0 ? (ch.note.includes('savings') ? 'Paid off by savings' : ch.note.includes('loan') ? 'Loan paid off' : 'Mortgage paid off') : `Savings pay off −${money0(pay - ch.amount)}/mo`)
          : ch.kind === 'balloon' ? `Loan due ${money0(ch.amount)}` : ch.kind === 'premium' ? `New premium ${ch.amount >= pay ? '+' : '−'}${money0(Math.abs(ch.amount - pay))}/mo` : `Rate ends ${ch.amount >= pay ? '+' : '−'}${money0(Math.abs(ch.amount - pay))}/mo` });
      pay = ch.amount;
    }
  }
  return out;
}

export function productRoutes(app: FastifyInstance) {
  /** Says what product is behind a pattern, with its facts; or that it is not one, so the app stops asking. */
  app.put('/api/recurring/:id/product', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { kind?: string; facts?: unknown; dismissed?: boolean; example?: boolean };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
    if (b.kind !== 'mortgage' && b.kind !== 'investment' && b.kind !== 'insurance' && b.kind !== 'loan') return reply.code(400).send({ error: 'kind must be mortgage, investment, insurance or loan', field: 'kind' });
    const t = today();
    const s = (await pool.query(
      `SELECT s.id, s.direction, s.cadence, (SELECT p.facts FROM financial_product p WHERE p.series_id = s.id AND p.kind = 'investment' AND p.status = 'active') AS before
       FROM recurring_series s WHERE s.user_id = $1 AND s.id = $2`, [req.userId, id])).rows[0];
    if (!s) return reply.code(404).send({ error: 'Not found' });
    let facts: MortgageFacts | InvestmentFacts | InsuranceFacts | LoanFacts | Record<string, never> = {};
    if (!b.dismissed && b.kind === 'loan') {
      if (s.direction !== 'out') return reply.code(409).send({ error: 'A repayment is money going out' });
      try { facts = readLoanFacts(b.facts, t); } catch (e) { if (e instanceof LoanError) return reply.code(400).send({ error: e.message, field: e.field }); throw e; }
    } else if (!b.dismissed && b.kind === 'insurance') {
      if (s.direction !== 'out') return reply.code(409).send({ error: 'An insurance premium is money going out' });
      try { facts = readInsuranceFacts(b.facts, t); } catch (e) { if (e instanceof InsuranceError) return reply.code(400).send({ error: e.message, field: e.field }); throw e; }
    } else if (!b.dismissed && b.kind === 'investment') {
      if (s.direction !== 'out') return reply.code(409).send({ error: 'An investment plan is money going out to the provider' });
      try { facts = readInvestmentFacts(b.facts, t, s.before); } catch (e) { if (e instanceof InvestmentError) return reply.code(400).send({ error: e.message, field: e.field }); throw e; }
    } else if (!b.dismissed) {
      if (s.direction !== 'out' || s.cadence !== 'monthly') return reply.code(409).send({ error: 'A mortgage is a monthly payment going out' });
      try { facts = readMortgageFacts(b.facts, t); } catch (e) { if (e instanceof FactsError) return reply.code(400).send({ error: e.message, field: e.field }); throw e; }
    }
    await tx(async (c) => {
      await c.query(
        `INSERT INTO financial_product (user_id, series_id, kind, status, facts, example) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id, series_id) DO UPDATE SET kind = EXCLUDED.kind, status = EXCLUDED.status, facts = EXCLUDED.facts, example = EXCLUDED.example, updated_at = now()`,
        [req.userId, id, b.kind, b.dismissed ? 'dismissed' : 'active', JSON.stringify(facts), !b.dismissed && !!b.example]);
      // The forecast picks up the new amount after the fixed rate; the pattern is then clearly the user's own.
      if (!b.dismissed) await c.query(`UPDATE recurring_series SET status = 'active', confirmed_by_user = true, updated_at = now() WHERE id = $1 AND status = 'candidate'`, [id]);
      await recompute(c, req.userId, t, { type: 'settings', detail: { series: id, product: b.dismissed ? 'dismissed' : b.kind } });
      if (!b.dismissed) await (b.kind === 'investment' ? warnInvestments(c, req.userId, t) : b.kind === 'insurance' ? warnInsurance(c, req.userId, t) : b.kind === 'loan' ? warnLoans(c, req.userId, t) : warnMortgages(c, req.userId, t));
    });
    return { ok: true };
  });

  /**
   * Shows an extra repayment as processed by the lender, or not: the facts stay as the user filled them in.
   * mode: a lower payment over the same term ('payment'), or the same payment and done sooner ('term').
   */
  app.put('/api/recurring/:id/simulate', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { on?: unknown; mode?: unknown };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
    if (typeof b.on !== 'boolean') return reply.code(400).send({ error: 'on must be true or false', field: 'on' });
    if (b.mode !== undefined && !SIM_MODES.includes(b.mode as SimMode)) return reply.code(400).send({ error: 'mode must be payment or term', field: 'mode' });
    const n = await tx(async (c) => {
      const cur = (await c.query(`SELECT simulate FROM financial_product WHERE user_id = $1 AND series_id = $2 AND kind = 'mortgage' AND status = 'active'`, [req.userId, id])).rows[0];
      if (!cur) return 0;
      const next = { on: b.on as boolean, mode: (b.mode as SimMode | undefined) ?? readSimulate(cur.simulate).mode };
      // Not updated_at: that is when the facts were filled in, and extra repayments count from then.
      await c.query(`UPDATE financial_product SET simulate = $3 WHERE user_id = $1 AND series_id = $2`, [req.userId, id, JSON.stringify(next)]);
      await recompute(c, req.userId, today(), { type: 'settings', detail: { series: id, simulate: next } });
      return 1;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'No mortgage on this pattern' });
  });

  /** Forgets the product behind a pattern: it is an ordinary recurring payment again, and the app may ask again. */
  app.delete('/api/recurring/:id/product', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
    const n = await tx(async (c) => {
      const r = await c.query(`DELETE FROM financial_product WHERE user_id = $1 AND series_id = $2`, [req.userId, id]);
      if (r.rowCount) await recompute(c, req.userId, today(), { type: 'settings', detail: { series: id, product: null } });
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
