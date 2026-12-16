import { addMonths, diffDays, monthStart, type Day } from './dates.js';
import { exampleSavingsTax, kewView, readSavingsTax, TaxError, type KewView, type SavingsTax } from './kew.js';
import { isDay } from './values.js';
import { t } from './i18n.js';

/**
 * The arithmetic of a mortgage: the facts from the user's own papers (or example figures), checked,
 * and turned into what is left to repay and what happens when the fixed rate ends. products.ts puts
 * them to use for a recurring payment; simulate.ts adds extra repayments.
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
  on: Day;
  from: Day;
  years: number;
  way: 'pay' | 'average';
  penalty: number;
  payment: number;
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
export class FactsError extends Error {
  constructor(
    message: string,
    public field: string,
  ) {
    super(message);
  }
}

/** Reads the facts of a mortgage from a request; throws a FactsError naming the field that is wrong. */
export function readMortgageFacts(v: unknown, today: Day): MortgageFacts {
  const b = (v ?? {}) as Record<string, unknown>;
  const cents = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x > 0 && x <= 5_000_000_000;
  const rate = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 15;
  if (!cents(b.balance)) throw new FactsError(t('Still to repay must be more than €0'), 'balance');
  if (!rate(b.ratePct)) throw new FactsError(t('The interest rate must be between 0 and 15%'), 'ratePct');
  if (!isDay(b.fixedUntil) || b.fixedUntil > addMonths(today, 360))
    throw new FactsError(t('Rate fixed until must be a date within 30 years'), 'fixedUntil');
  if (b.homeValue != null && !cents(b.homeValue))
    throw new FactsError(t('The home value must be more than €0'), 'homeValue');
  if (b.newRatePct != null && !rate(b.newRatePct))
    throw new FactsError(t('The rate after that must be between 0 and 15%'), 'newRatePct');
  const base: MortgageFacts = {
    type: 'annuity',
    balance: b.balance as number,
    ratePct: Math.round((b.ratePct as number) * 100) / 100,
    fixedUntil: b.fixedUntil,
    homeValue: (b.homeValue as number | null | undefined) ?? null,
    newRatePct: b.newRatePct == null ? null : Math.round((b.newRatePct as number) * 100) / 100,
  };
  if (b.type === undefined || b.type === 'annuity') return base;
  if (!MORTGAGE_TYPES.includes(b.type as MortgageType))
    throw new FactsError(t('How it is repaid must be annuity, linear, interest_only or savings'), 'type');
  if (b.type === 'linear') return { ...base, type: 'linear' };
  if (b.type === 'interest_only') {
    if (b.endDate != null && (!isDay(b.endDate) || b.endDate <= today || b.endDate > addMonths(today, 480)))
      throw new FactsError(t('Repaid at once on must be a date within 40 years from today, or empty'), 'endDate');
    return { ...base, type: 'interest_only', endDate: (b.endDate as Day | null | undefined) ?? null };
  }
  const v2 = (b.savings ?? {}) as Record<string, unknown>;
  if (!(
    typeof v2.balance === 'number' &&
    Number.isInteger(v2.balance) &&
    v2.balance >= 0 &&
    v2.balance <= 5_000_000_000
  ))
    throw new FactsError(t('The savings now must be €0 or more'), 'savings.balance');
  if (!rate(v2.ratePct)) throw new FactsError(t('The savings rate must be between 0 and 15%'), 'savings.ratePct');
  if (!cents(v2.target)) throw new FactsError(t('The target amount must be more than €0'), 'savings.target');
  if ((v2.balance as number) > (v2.target as number))
    throw new FactsError(
      t('The savings now are more than the target: the loan would be paid off already'),
      'savings.balance',
    );
  if (!isDay(v2.targetDate) || v2.targetDate <= today || v2.targetDate > addMonths(today, 360))
    throw new FactsError(t('The target date must be a date within 30 years from today'), 'savings.targetDate');
  let tax: SavingsTax | null;
  try {
    tax = readSavingsTax(v2.tax, today);
  } catch (e) {
    if (e instanceof TaxError) throw new FactsError(e.message, e.field);
    throw e;
  }
  return {
    ...base,
    type: 'savings',
    savings: {
      balance: v2.balance as number,
      ratePct: Math.round((v2.ratePct as number) * 100) / 100,
      target: v2.target as number,
      targetDate: v2.targetDate,
      tax,
    },
  };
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
  return Math.min(
    720,
    Math.ceil(r === 0 ? balance / payment : -Math.log(1 - (r * balance) / payment) / Math.log(1 + r)),
  );
}
export interface MortgageView {
  payment: number;
  interest: number;
  repayment: number;
  monthsLeft: number | null;
  payoffDate: Day | null;
  rateEnded: boolean;
  monthsToRateEnd: number;
  newRatePct: number;
  newRateIsExample: boolean;
  balanceAtRateEnd: number;
  newPayment: number | null;
  change: number | null;
  ltv: number | null;
  equity: number | null;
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
  balance: number;
  ratePct: number;
  target: number;
  targetDate: Day;
  /** Of each payment, what goes into the blocked savings. */
  deposit: number;
  /** What the savings earn this month, and what the mortgage really costs: interest paid minus interest earned. */
  earned: number;
  netCost: number;
  /** Payments still to go into the savings until the target date, and what the savings will hold then. */
  monthsToTarget: number;
  projected: number;
  /** Positive: short of the target; negative: more than it. */
  shortfall: number;
  /** The deposit a month that reaches the target exactly. */
  depositNeeded: number;
  /** What the savings pay off at the target date, the loan left after that, and the payment after that. */
  paysOff: number;
  loanLeft: number;
  paymentAfter: number;
  /** The payment just before the payout (interest at the rate then, plus the deposit), and what stops at the payout. */
  interestBefore: number;
  paymentBefore: number;
  depositStops: number;
  interestStops: number;
  /** The first day without the deposit and with less (or no) interest: the month after the target date. */
  payoutFrom: Day;
  /** The tax at the payout, when the tax facts are given. */
  taxView: KewView | null;
}
/** What a balance grows to with a deposit at the end of each month, after a number of months. */
export const grow = (start: number, deposit: number, ratePct: number, months: number) => {
  const r = ratePct / 1200,
    g = (1 + r) ** months;
  return start * g + (r === 0 ? deposit * months : (deposit * (g - 1)) / r);
};
/** The number of monthly payments from nextDue up to and including the month of the target date (a payment moved past a weekend still counts). */
const paymentsUntil = (nextDue: Day, until: Day) => {
  let n = 0;
  while (n < 720 && addMonths(nextDue, n).slice(0, 7) <= until.slice(0, 7)) n++;
  return n;
};
/**
 * A savings mortgage (ROH + ROS): the loan is interest only, the rest of the payment goes into a
 * blocked savings account that earns interest. At the target date the savings pay off the loan.
 */
export function savingsMortgageView(f: MortgageFacts, payment: number, nextDue: Day, today: Day): MortgageView {
  const sv = f.savings!;
  const interest = Math.round((f.balance * f.ratePct) / 1200);
  const deposit = Math.max(0, payment - interest);
  const n = paymentsUntil(nextDue, sv.targetDate);
  const projected = Math.round(grow(sv.balance, deposit, sv.ratePct, n));
  const r = sv.ratePct / 1200,
    g = (1 + r) ** n;
  const depositNeeded =
    n === 0
      ? 0
      : Math.max(0, Math.round(r === 0 ? (sv.target - sv.balance) / n : ((sv.target - sv.balance * g) * r) / (g - 1)));
  const paysOff = Math.min(f.balance, projected),
    loanLeft = f.balance - paysOff;
  const newRatePct = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateEnded = f.fixedUntil <= today;
  const rateAfter = (d: Day) => (d >= f.fixedUntil ? newRatePct : f.ratePct);
  const newPayment =
    rateEnded || f.fixedUntil >= sv.targetDate ? null : Math.round((f.balance * newRatePct) / 1200) + deposit;
  const earned = Math.round(sv.balance * r);
  const net = f.balance - sv.balance;
  const interestBefore = Math.round((f.balance * rateAfter(sv.targetDate)) / 1200);
  const paymentAfter = Math.round((loanLeft * rateAfter(sv.targetDate)) / 1200);
  return {
    payment,
    interest,
    repayment: deposit,
    monthsLeft: n,
    payoffDate: loanLeft === 0 ? sv.targetDate : null,
    rateEnded,
    monthsToRateEnd: Math.max(0, Math.round(diffDays(f.fixedUntil, today) / 30.44)),
    newRatePct,
    newRateIsExample: f.newRatePct == null,
    balanceAtRateEnd: f.balance,
    newPayment,
    change: newPayment === null ? null : newPayment - payment,
    ltv: f.homeValue ? Math.round((net / f.homeValue) * 100) : null,
    equity: f.homeValue ? f.homeValue - net : null,
    savings: {
      ...sv,
      deposit,
      earned,
      netCost: interest - earned,
      monthsToTarget: n,
      projected,
      shortfall: sv.target - projected,
      depositNeeded,
      paysOff,
      loanLeft,
      paymentAfter,
      interestBefore,
      paymentBefore: interestBefore + deposit,
      depositStops: deposit,
      interestStops: interestBefore - paymentAfter,
      payoutFrom: addMonths(monthStart(sv.targetDate), 1),
      taxView: sv.tax
        ? kewView(sv.tax, { projected, paysOff, deposit, monthsToTarget: n, targetDate: sv.targetDate })
        : null,
    },
  };
}
/** Payments before the fixed rate ends, counted from nextDue. */
export const paymentsBefore = (nextDue: Day, until: Day) => {
  let n = 0;
  while (n < 720 && addMonths(nextDue, n) < until) n++;
  return n;
};
/**
 * A linear mortgage: the same repayment every month, so the balance falls evenly, the interest with
 * it, and the payment a little every month. The repayment follows from today's payment.
 */
export function linearMortgageView(f: MortgageFacts, payment: number, nextDue: Day, today: Day): MortgageView {
  const r = f.ratePct / 1200;
  const interest = Math.round(f.balance * r);
  const repayment = Math.max(0, payment - interest);
  const monthsLeft = repayment > 0 ? Math.min(720, Math.ceil(f.balance / repayment)) : null;
  const newRatePct = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateEnded = f.fixedUntil <= today;
  const balAt = Math.max(0, f.balance - paymentsBefore(nextDue, f.fixedUntil) * repayment);
  const newPayment =
    rateEnded || balAt === 0 || repayment === 0 ? null : Math.round(repayment + (balAt * newRatePct) / 1200);
  return {
    payment,
    interest,
    repayment,
    monthsLeft,
    payoffDate: monthsLeft === null ? null : addMonths(nextDue, monthsLeft - 1),
    rateEnded,
    monthsToRateEnd: Math.max(0, Math.round(diffDays(f.fixedUntil, today) / 30.44)),
    newRatePct,
    newRateIsExample: f.newRatePct == null,
    balanceAtRateEnd: Math.round(balAt),
    newPayment,
    change: newPayment === null ? null : newPayment - Math.round(repayment + balAt * r),
    ltv: f.homeValue ? Math.round((f.balance / f.homeValue) * 100) : null,
    equity: f.homeValue ? f.homeValue - f.balance : null,
    monthlyDrop: Math.round(repayment * r),
  };
}
/** Interest only: nothing is repaid. With an end date the whole loan is due at once on that day. */
export function interestOnlyView(f: MortgageFacts, payment: number, nextDue: Day, today: Day): MortgageView {
  const interest = Math.round((f.balance * f.ratePct) / 1200);
  const newRatePct = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateEnded = f.fixedUntil <= today;
  const end = f.endDate ?? null;
  const monthsToEnd = end ? paymentsUntil(nextDue, end) : null;
  const newPayment = rateEnded || (end && f.fixedUntil >= end) ? null : Math.round((f.balance * newRatePct) / 1200);
  return {
    payment,
    interest,
    repayment: 0,
    monthsLeft: monthsToEnd,
    payoffDate: end,
    rateEnded,
    monthsToRateEnd: Math.max(0, Math.round(diffDays(f.fixedUntil, today) / 30.44)),
    newRatePct,
    newRateIsExample: f.newRatePct == null,
    balanceAtRateEnd: f.balance,
    newPayment,
    change: newPayment === null ? null : newPayment - payment,
    ltv: f.homeValue ? Math.round((f.balance / f.homeValue) * 100) : null,
    equity: f.homeValue ? f.homeValue - f.balance : null,
    interestOnly: {
      endDate: end,
      dueAtEnd: f.balance,
      monthsToEnd,
      saveMonthly: monthsToEnd ? Math.round(f.balance / monthsToEnd) : null,
    },
  };
}
/** The view of any kind of mortgage. */
export const viewOf = (f: MortgageFacts, payment: number, nextDue: Day, today: Day) =>
  f.type === 'savings' && f.savings
    ? savingsMortgageView(f, payment, nextDue, today)
    : f.type === 'linear'
      ? linearMortgageView(f, payment, nextDue, today)
      : f.type === 'interest_only'
        ? interestOnlyView(f, payment, nextDue, today)
        : mortgageView(f, payment, nextDue, today);
/**
 * Works out a mortgage from its facts and the payment the bank data shows. The payment is taken as
 * an annuity: the same amount each month, with less interest and more repayment over time. The
 * next payment is due on nextDue; payments before fixedUntil are at today's rate, after it at the new one.
 */
export function mortgageView(f: MortgageFacts, payment: number, nextDue: Day, today: Day): MortgageView {
  const r = f.ratePct / 1200;
  const interest = Math.round(f.balance * r);
  const monthsLeft = monthsToRepay(f.balance, f.ratePct, payment);
  const newRatePct = f.newRatePct ?? EXAMPLE_NEW_RATE;
  const rateEnded = f.fixedUntil <= today;
  let before = 0,
    bal = f.balance;
  for (let d = nextDue; d < f.fixedUntil && before < 720; d = addMonths(nextDue, ++before))
    bal = Math.max(0, bal * (1 + r) - payment);
  const left = monthsLeft === null ? null : monthsLeft - before;
  const newPayment = rateEnded || left === null || left <= 0 ? null : Math.round(annuity(bal, newRatePct, left));
  return {
    payment,
    interest,
    repayment: payment - interest,
    monthsLeft,
    payoffDate: monthsLeft === null ? null : addMonths(nextDue, monthsLeft - 1),
    rateEnded,
    monthsToRateEnd: Math.max(0, Math.round(diffDays(f.fixedUntil, today) / 30.44)),
    newRatePct,
    newRateIsExample: f.newRatePct == null,
    balanceAtRateEnd: Math.round(bal),
    newPayment,
    change: newPayment === null ? null : newPayment - payment,
    ltv: f.homeValue ? Math.round((f.balance / f.homeValue) * 100) : null,
    equity: f.homeValue ? f.homeValue - f.balance : null,
  };
}
/** Example figures that fit the payment: 1.9% fixed until the first of the month three months ahead, 25½ years left. */
export function exampleMortgage(payment: number, today: Day): MortgageFacts {
  const balance = Math.round(payment / annuity(1, 1.9, 306) / 100) * 100;
  return {
    balance,
    ratePct: 1.9,
    fixedUntil: addMonths(monthStart(today), 3),
    homeValue: Math.round((balance * 1.24) / 100_000) * 100_000,
    newRatePct: null,
  };
}
/**
 * Example figures for a savings mortgage that fit the payment: 3.9% on the loan and on the savings,
 * fixed for two more years, the savings at 45% of the loan and twelve years to go, on track.
 */
export function exampleSavingsMortgage(payment: number, today: Day): MortgageFacts {
  const ratePct = 3.9,
    months = 144,
    r = ratePct / 1200,
    g = (1 + r) ** months,
    share = 0.45;
  // Loan B with savings 0.45·B now and deposit (payment − B·r) grows to exactly B at the target.
  const balance = Math.round((payment * (g - 1)) / (r * (1 - share) * g) / 10_000) * 10_000;
  // The savings now that reach the loan exactly, rounded up to whole hundreds of euros so the example is on track.
  const deposit = payment - Math.round(balance * r);
  const saved = Math.ceil((balance - (deposit * (g - 1)) / r) / g / 10_000) * 10_000;
  const targetDate = addMonths(monthStart(today), months);
  return {
    type: 'savings',
    balance,
    ratePct,
    fixedUntil: addMonths(monthStart(today), 24),
    homeValue: Math.round((balance * 1.6) / 100_000) * 100_000,
    newRatePct: null,
    savings: {
      balance: saved,
      ratePct,
      target: balance,
      targetDate,
      tax: exampleSavingsTax({ balance: saved, ratePct, targetDate }, today),
    },
  };
}
/** Example figures for a linear mortgage that fit the payment: 1.9% fixed for three more months, 25½ years left. */
export function exampleLinearMortgage(payment: number, today: Day): MortgageFacts {
  const balance = Math.round(payment / (1 / 306 + 1.9 / 1200) / 10_000) * 10_000;
  return {
    type: 'linear',
    balance,
    ratePct: 1.9,
    fixedUntil: addMonths(monthStart(today), 3),
    homeValue: Math.round((balance * 1.3) / 100_000) * 100_000,
    newRatePct: null,
  };
}
/**
 * Example figures for an interest-only mortgage that fit the payment: 4.6% fixed in 2023 for ten years,
 * so seven more, above today's rates (breaking it is worth working out); repaid at once in 20 years.
 */
export function exampleInterestOnlyMortgage(payment: number, today: Day): MortgageFacts {
  const balance = Math.round((payment * 1200) / 4.6 / 10_000) * 10_000;
  return {
    type: 'interest_only',
    balance,
    ratePct: 4.6,
    fixedUntil: addMonths(monthStart(today), 84),
    homeValue: Math.round((balance * 2) / 100_000) * 100_000,
    newRatePct: null,
    endDate: addMonths(monthStart(today), 240),
  };
}
/** Example figures for each way of repaying. */
export const examplesFor = (payment: number, today: Day): Record<MortgageType, MortgageFacts> => ({
  annuity: exampleMortgage(payment, today),
  linear: exampleLinearMortgage(payment, today),
  interest_only: exampleInterestOnlyMortgage(payment, today),
  savings: exampleSavingsMortgage(payment, today),
});
