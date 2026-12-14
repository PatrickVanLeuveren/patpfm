/**
 * Buying a home, worked out: what you can borrow, the costs of buying, the own money needed, the
 * monthly costs and a term life insurance for the mortgage. An indication by the Dutch lending norms of
 * 2026, simplified: a mortgage adviser works out what someone can really borrow. Not advice.
 */
import { addMonths, type Day } from './dates.js';

/** The energy label of the home, in the groups the lending norms use. */
export const ENERGY_LABELS = ['unknown', 'e_g', 'c_d', 'a_b', 'a1_a2', 'a3', 'a4'] as const;
export type EnergyLabel = (typeof ENERGY_LABELS)[number];
/** How long the interest rate is fixed, in years. */
export const FIXED_YEARS = [1, 5, 10, 15, 20, 30] as const;

/** The figures of the lending norms and the costs, for one year. */
export const NORMS = {
  year: 2026,
  /**
   * The share of the gross yearly income that may go to the mortgage, in percent, by the income the
   * lender counts, at a test rate of 4%. In between it is interpolated; a higher test rate allows a
   * point more per percent. Simplified from the 2026 tables.
   */
  housingShare: [
    [1_500_000, 0],
    [2_000_000, 13.5],
    [3_000_000, 20],
    [4_000_000, 21.5],
    [5_000_000, 22.6],
    [6_000_000, 23],
    [7_000_000, 24],
    [8_000_000, 25],
    [10_000_000, 26.5],
    [12_500_000, 27.5],
  ] as [number, number][],
  shareAtRate: 4,
  sharePerRatePoint: 1,
  /** Fixed for less than ten years: the lender tests with at least this rate. */
  minTestRate: 5,
  termMonths: 360,
  /** At most the value of the home. */
  maxLoanToValuePct: 100,
  /** What may be borrowed on top for an energy-efficient home, in cents. */
  labelExtra: {
    unknown: 0,
    e_g: 0,
    c_d: 500_000,
    a_b: 1_000_000,
    a1_a2: 2_000_000,
    a3: 2_500_000,
    a4: 3_000_000,
  } as Record<EnergyLabel, number>,
  /** The National Mortgage Guarantee: up to this loan, for a one-off fee. */
  nhgLimit: 47_000_000,
  nhgFeePct: 0.4,
  /** No transfer tax for a first home of buyers from 18 to 35, up to this price. */
  starterLimit: 55_500_000,
  transferTaxPct: 2,
  /** The interest back from the tax office (at most this rate) and the notional rental value of an own home. */
  deductionPct: 37.56,
  forfaitPct: 0.35,
  /** Example costs, in cents. */
  notary: 150_000,
  valuation: 80_000,
  advice: 300_000,
  /** An example premium a month for a term life insurance, in cents. */
  lifePremium: 2_000,
};

export interface PurchaseInput {
  /** The price of the home, in cents. */
  price: number;
  /** Gross income a year, in cents. */
  income: number;
  /** The partner's gross income a year, in cents, when buying together. */
  partnerIncome: number | null;
  /** The interest rate, in percent a year. */
  ratePct: number;
  fixedYears: (typeof FIXED_YEARS)[number];
  label: EnergyLabel;
  /** Every buyer is from 18 to 35 and buys a first home to live in. */
  starter: boolean;
  /** The premium a month of a term life insurance from a quote, in cents; null: the example. */
  premium: number | null;
}

export interface PurchaseResult {
  /** The rate the lender tests with, and the share of the income that may go to the mortgage. */
  testRatePct: number;
  housingSharePct: number;
  /** The income counted: both incomes together. */
  testIncome: number;
  /** What the income allows, energy label included, and the extra for the label. */
  byIncome: number;
  labelExtra: number;
  /** What the value of the home allows. */
  byValue: number;
  /** The mortgage: the lower of the two. */
  loan: number;
  limitedBy: 'income' | 'value';
  /** The loan fits the National Mortgage Guarantee. */
  nhg: boolean;
  costs: { transferTax: number; nhgFee: number; notary: number; valuation: number; advice: number; total: number };
  /** The part of the price above the mortgage. */
  priceAboveLoan: number;
  /** Own money needed: the price above the mortgage plus the costs. */
  ownMoney: number;
  /** The first months: the payment, the interest in it, the interest back, and what is left to pay. */
  monthly: { gross: number; interest: number; deduction: number; net: number };
  lifeInsurance: { insured: number; years: number; premium: number; example: boolean };
  /** Net mortgage payment plus the life insurance premium. */
  monthlyTotal: number;
}

/** The payment a month of an annuity of 1 cent over `n` months at `ratePct` a year. */
export function annuityFactor(ratePct: number, n: number) {
  const r = ratePct / 100 / 12;
  return r === 0 ? 1 / n : r / (1 - (1 + r) ** -n);
}

/** The share of the income that may go to the mortgage, in percent, one decimal. */
export function housingShare(testIncome: number, testRatePct: number) {
  const pts = NORMS.housingShare;
  let base: number;
  if (testIncome <= pts[0][0]) base = 0;
  else if (testIncome >= pts[pts.length - 1][0]) base = pts[pts.length - 1][1];
  else {
    const i = pts.findIndex(([at]) => at >= testIncome);
    const [x0, y0] = pts[i - 1],
      [x1, y1] = pts[i];
    base = y0 + ((y1 - y0) * (testIncome - x0)) / (x1 - x0);
  }
  if (base === 0) return 0;
  return Math.max(0, Math.round((base + (testRatePct - NORMS.shareAtRate) * NORMS.sharePerRatePoint) * 10) / 10);
}

/** Buying a home worked out from what the user filled in. */
export function workOutPurchase(p: PurchaseInput): PurchaseResult {
  const N = NORMS;
  const testRatePct = p.fixedYears >= 10 ? p.ratePct : Math.max(p.ratePct, N.minTestRate);
  const testIncome = p.income + (p.partnerIncome ?? 0);
  const share = housingShare(testIncome, testRatePct);
  const perMonth = ((share / 100) * testIncome) / 12;
  const labelExtra = share > 0 ? N.labelExtra[p.label] : 0;
  // Lenders round down; to whole hundreds of euros here.
  const down = (c: number) => Math.max(0, Math.floor(c / 10_000) * 10_000);
  const byIncome = down(perMonth / annuityFactor(testRatePct, N.termMonths) + labelExtra);
  const byValue = down((p.price * N.maxLoanToValuePct) / 100);
  const loan = Math.min(byIncome, byValue);
  const nhg = loan > 0 && loan <= N.nhgLimit;
  const transferTax = p.starter && p.price <= N.starterLimit ? 0 : Math.round((p.price * N.transferTaxPct) / 100);
  const nhgFee = nhg ? Math.round((loan * N.nhgFeePct) / 100) : 0;
  const notary = N.notary,
    valuation = N.valuation,
    advice = N.advice;
  const total = transferTax + nhgFee + notary + valuation + advice;
  const priceAboveLoan = Math.max(0, p.price - loan);
  const gross = Math.round(loan * annuityFactor(p.ratePct, N.termMonths));
  const interest = Math.round((loan * p.ratePct) / 100 / 12);
  const forfait = (p.price * N.forfaitPct) / 100 / 12;
  const deduction = Math.round(Math.max(0, interest - forfait) * (N.deductionPct / 100));
  const premium = loan > 0 ? (p.premium ?? N.lifePremium) : 0;
  return {
    testRatePct,
    housingSharePct: share,
    testIncome,
    byIncome,
    labelExtra,
    byValue,
    loan,
    limitedBy: byIncome < byValue ? 'income' : 'value',
    nhg,
    costs: { transferTax, nhgFee, notary, valuation, advice, total },
    priceAboveLoan,
    ownMoney: priceAboveLoan + total,
    monthly: { gross, interest, deduction, net: gross - deduction },
    lifeInsurance: { insured: loan, years: N.termMonths / 12, premium, example: p.premium === null },
    monthlyTotal: gross - deduction + premium,
  };
}

/**
 * The mortgage as worked out before buying, to fill in once its payment shows: an annuity of the loan
 * from the day of buying, with what is left of it today, the rate fixed from that day, and the price as
 * the value of the home. The user checks it against the papers. Null when there was nothing to borrow.
 */
export function mortgageFromPurchase(p: PurchaseInput, on: Day, today: Day) {
  const r = workOutPurchase(p);
  if (!r.loan) return null;
  let paid = 0;
  while (paid < NORMS.termMonths && addMonths(on, paid + 1) <= today) paid++;
  const i = p.ratePct / 100 / 12;
  const left =
    i === 0
      ? r.loan - (r.loan / NORMS.termMonths) * paid
      : r.loan * (1 + i) ** paid - r.monthly.gross * (((1 + i) ** paid - 1) / i);
  return {
    type: 'annuity' as const,
    balance: Math.max(1, Math.round(left)),
    ratePct: p.ratePct,
    fixedUntil: addMonths(on, p.fixedYears * 12),
    homeValue: p.price,
  };
}
