/**
 * Extra repayment: when extra money comes in or is left over before payday, the app offers to move it to
 * savings. Next to that it can offer to repay it extra on the debt that costs the most interest, when that
 * debt costs clearly more than the user's savings earn (their own rate, else worked out from the interest
 * their bank paid, else an assumed rate). The app works out what it saves (interest, payments) from the
 * facts the user filled in; the user pays it through Pay or at the lender. It never moves money by itself.
 *
 * Which debt: consumer loans first (their interest is not deductible), the highest rate first, then a
 * mortgage within what most lenders let you repay without a fee in a year. Not: study debt at DUO (what is
 * left at the end is waived and the rate is low), a loan without interest, a savings mortgage (the savings
 * already pay it off), or a debt whose rate is less than a percentage point above what savings earn.
 */
import type { Client } from './db.js';
import { diffDays, type Day } from './dates.js';
import { t } from './i18n.js';
import { locale } from './language.js';
import { loansOf, payoff, PER_YEAR, type LoanKind } from './loans.js';
import { viewOf, type MortgageFacts, type MortgageType } from './mortgage.js';
import { effectiveMortgage } from './simulate.js';
import { money0 } from './values.js';

/** About what an instant-access savings account in the Netherlands earns now, in percent a year: used only when the user's own rate is unknown. */
export const SAVINGS_EARN_PCT = 1.5;

/** What the user's savings earn, and where that figure comes from. */
export interface SavingsRate {
  pct: number;
  source: 'yours' | 'bank' | 'assumed';
  account?: string | null;
}

/**
 * The rate on the interest a savings account was paid over the last year: interest bookings (rente,
 * interest) on the user's savings accounts against their balance now. Null without such bookings.
 */
export function rateFromInterest(interest: number, balance: number): number | null {
  if (!(interest > 0) || !(balance > 0)) return null;
  return Math.round((interest / balance) * 10000) / 100;
}

/** The user's own rate when filled in; otherwise worked out from the interest the bank paid; otherwise the assumed rate. */
export async function savingsRateOf(c: Pick<Client, 'query'>, userId: string, t: Day): Promise<SavingsRate> {
  const own = (
    await c.query(`SELECT savings_interest_pct::float8 AS v FROM budget_settings WHERE user_id = $1`, [userId])
  ).rows[0]?.v;
  if (own !== null && own !== undefined) return { pct: Number(own), source: 'yours' };
  const r = (
    await c.query(
      `SELECT coalesce(sum(t.amount), 0)::float8 AS interest, (SELECT coalesce(sum(balance), 0)::float8 FROM account WHERE user_id = $1 AND status = 'active' AND type = 'savings') AS balance,
            min(a.name) AS account
     FROM transaction t JOIN account a ON a.id = t.account_id AND a.type = 'savings'
     WHERE t.user_id = $1 AND t.status = 'booked' AND t.amount > 0 AND NOT t.is_internal_transfer AND t.booking_date > $2::date - 365
       AND t.description ~* '(^|[^a-z])(rente|interest|creditrente|spaarrente)'`,
      [userId, t],
    )
  ).rows[0];
  const pct = rateFromInterest(r.interest, r.balance);
  return pct !== null ? { pct, source: 'bank', account: r.account } : { pct: SAVINGS_EARN_PCT, source: 'assumed' };
}
/** A debt is offered only when its rate is at least this many percentage points above what savings earn. */
export const MIN_GAP_PCT = 1;
/** Below this an extra repayment is not worth the trouble, in cents. */
export const MIN_EXTRA = 25_00;
/** The share of the loan most mortgage lenders let you repay extra each calendar year without a fee. */
export const MORTGAGE_FREE_SHARE = 0.1;

export interface Debt {
  seriesId: string;
  name: string;
  product: 'loan' | 'mortgage';
  kind: LoanKind | MortgageType;
  ratePct: number;
  balance: number;
  payment: number;
  cadence: string;
  /** Loans: payments left and, when the payment does not cover the interest, null. */
  paymentsLeft: number | null;
  /** Mortgage: linear repayment a month; interest only: months to the end date (null without one). */
  linearRepayment?: number;
  monthsToEnd?: number | null;
  /** Mortgage: what can still be repaid this year without a fee. */
  freeLeft?: number;
}

export interface ExtraRepay {
  seriesId: string;
  name: string;
  product: 'loan' | 'mortgage';
  kind: string;
  ratePct: number;
  savingsPct: number;
  balance: number;
  /** Where savingsPct comes from: the user's preference, the interest the bank paid, or the assumed rate. */
  savingsSource: SavingsRate['source'];
  /** What to repay: the offer, never more than the debt or the mortgage's fee-free part. */
  amount: number;
  /** Interest less each month from now on. */
  monthlyLess: number;
  /** Interest less in all, keeping the same payment; null when it can't be said (interest only without an end date). */
  interestSaved: number | null;
  /** Payments fewer, keeping the same payment (loans and annuity or linear mortgages). */
  paymentsSooner: number | null;
  /** The most the lender may charge for repaying early (a personal loan), in cents. */
  maxFee: number;
  /** Mortgage: what can still be repaid this year without a fee, before this. */
  freeLeft: number | null;
  /** Where to pay it: the lender's account from the bank data, when known. */
  iban: string | null;
  note: string;
}

/** Interest on a linear loan until it is repaid: the same repayment each month, interest on what is left. */
export function linearInterest(
  balance: number,
  repayment: number,
  ratePct: number,
): { months: number; interest: number } {
  const r = ratePct / 1200;
  if (repayment <= 0) return { months: 0, interest: 0 };
  let b = balance,
    interest = 0,
    months = 0;
  while (b > 0.5 && months < 720) {
    interest += b * r;
    b -= repayment;
    months++;
  }
  return { months, interest: Math.round(interest) };
}

/** The order in which debts are worth repaying extra: consumer loans first, then the highest rate. Filters out what is not worth it. */
export function rankDebts(debts: Debt[], savingsPct = SAVINGS_EARN_PCT): Debt[] {
  return debts
    .filter((d) => d.balance > 0 && d.ratePct >= savingsPct + MIN_GAP_PCT)
    .filter((d) =>
      d.product === 'mortgage' ? d.kind !== 'savings' && (d.freeLeft ?? 0) >= MIN_EXTRA : d.kind !== 'study',
    )
    .sort(
      (a, b) =>
        (a.product === b.product ? 0 : a.product === 'loan' ? -1 : 1) || b.ratePct - a.ratePct || b.balance - a.balance,
    );
}

/** What repaying an amount extra on a debt does. */
export function extraEffect(
  d: Debt,
  offer: number,
  savings: SavingsRate = { pct: SAVINGS_EARN_PCT, source: 'assumed' },
  iban: string | null = null,
): ExtraRepay | null {
  const savingsPct = savings.pct;
  const amount = Math.min(offer, d.balance, d.product === 'mortgage' ? (d.freeLeft ?? 0) : Infinity);
  if (amount < MIN_EXTRA) return null;
  const monthlyLess = Math.round((amount * d.ratePct) / 1200);
  let interestSaved: number | null = null,
    paymentsSooner: number | null = null,
    maxFee = 0,
    note: string;
  if (d.product === 'loan' || d.kind === 'annuity') {
    const per = PER_YEAR[d.cadence] ?? 12,
      before = payoff(d.balance, d.ratePct, d.payment, per),
      after = payoff(d.balance - amount, d.ratePct, d.payment, per);
    if (before.payments !== null && after.payments !== null) {
      interestSaved = before.interest - after.interest;
      paymentsSooner = before.payments - after.payments;
    } else interestSaved = null;
  } else if (d.kind === 'linear' && d.linearRepayment) {
    const before = linearInterest(d.balance, d.linearRepayment, d.ratePct),
      after = linearInterest(d.balance - amount, d.linearRepayment, d.ratePct);
    interestSaved = before.interest - after.interest;
    paymentsSooner = before.months - after.months;
  } else if (d.kind === 'interest_only') {
    interestSaved = d.monthsToEnd ? monthlyLess * d.monthsToEnd : null;
  }
  if (d.product === 'loan') {
    const kind = d.kind as LoanKind;
    if (kind === 'personal') {
      // A fixed-rate consumer credit may cost at most 1% of what is repaid early, 0.5% in its last year.
      const lastYear = d.paymentsLeft !== null && (d.paymentsLeft * 12) / (PER_YEAR[d.cadence] ?? 12) <= 12;
      maxFee = Math.round(amount * (lastYear ? 0.005 : 0.01));
      note = t(
        'A personal loan may cost at most {pct}% of what you repay early ({fee}); many lenders charge nothing. Ask your lender to lower the payment or end the loan sooner.',
        { pct: (lastYear ? 0.5 : 1).toLocaleString(locale()), fee: money0(maxFee) },
      );
    } else if (kind === 'revolving')
      note = t(
        'Revolving credit can be repaid at any time without a fee. What you repay can be drawn again, so the limit stays.',
      );
    else if (kind === 'energy') note = t('An energy-saving loan can usually be repaid early without a fee.');
    else note = t('Check with your lender how an extra repayment is handled.');
  } else {
    note = t(
      'Most lenders let you repay {pct}% of the loan a year without a fee; {left} of that is left this year by the balance you filled in. Mortgage interest is usually deductible, so you gain a little less than shown. Your lender usually lowers the payment afterwards; change the balance here when they confirm it.',
      { pct: MORTGAGE_FREE_SHARE * 100, left: money0(d.freeLeft ?? 0) },
    );
  }
  return {
    seriesId: d.seriesId,
    name: d.name,
    product: d.product,
    kind: d.kind,
    ratePct: d.ratePct,
    savingsPct,
    savingsSource: savings.source,
    balance: d.balance,
    amount,
    monthlyLess,
    interestSaved,
    paymentsSooner,
    maxFee,
    freeLeft: d.product === 'mortgage' ? (d.freeLeft ?? 0) : null,
    iban,
    note,
  };
}

/** The debts of a user that an extra repayment can go to: loans and mortgages with their facts filled in. */
export async function debtsOf(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<Debt[]> {
  const loans: Debt[] = (await loansOf(c, userId)).map((l) => ({
    seriesId: l.id,
    name: l.name,
    product: 'loan',
    kind: l.facts.kind,
    ratePct: l.view.ratePct,
    balance: l.view.balance,
    payment: l.view.payment,
    cadence: l.view.cadence,
    paymentsLeft: l.view.paymentsLeft,
  }));
  const rows = (
    await c.query(
      `SELECT p.series_id AS id, p.facts, p.simulate, s.amount_expected::float8 AS amount, s.next_expected AS "nextExpected", coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), $3) AS name,
            (SELECT coalesce(sum(a.amount), 0)::float8 FROM measure_action a WHERE a.user_id = p.user_id AND a.series_id = p.series_id AND a.action = 'repay' AND a.created_at >= date_trunc('year', $2::date)) AS repaid
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.status = 'active' AND s.cadence = 'monthly' AND s.next_expected IS NOT NULL`,
      [userId, today, t('Your mortgage')],
    )
  ).rows;
  const mortgages: Debt[] = [];
  for (const r of rows) {
    // With the switch on, what was paid extra is already off the balance.
    const e = await effectiveMortgage(c, userId, r.id, r.facts as MortgageFacts, r.amount, r.simulate);
    const f = e.facts,
      type = f.type ?? 'annuity';
    if (f.balance <= 0) continue;
    const v = viewOf(f, e.payment, r.nextExpected, today);
    mortgages.push({
      seriesId: r.id,
      name: r.name,
      product: 'mortgage' as const,
      kind: type,
      ratePct: f.ratePct,
      balance: f.balance,
      payment: e.payment,
      cadence: 'monthly',
      paymentsLeft: v.monthsLeft,
      linearRepayment: type === 'linear' ? v.repayment : undefined,
      monthsToEnd:
        type === 'interest_only' && f.endDate ? Math.max(0, Math.round(diffDays(f.endDate, today) / 30.44)) : null,
      freeLeft: Math.max(0, Math.round((r.facts as MortgageFacts).balance * MORTGAGE_FREE_SHARE) - r.repaid),
    });
  }
  return [...loans, ...mortgages];
}

/** The account the payments to a debt go to, from the latest booking. */
const lenderAccount = async (c: Pick<Client, 'query'>, userId: string, seriesId: string) =>
  ((
    await c.query(
      `SELECT counterparty_account AS iban FROM transaction WHERE user_id = $1 AND recurring_series_id = $2 AND counterparty_account IS NOT NULL ORDER BY booking_date DESC LIMIT 1`,
      [userId, seriesId],
    )
  ).rows[0]?.iban as string | undefined) ?? null;

/** The extra repayment to offer next to moving an amount to savings, or null when none is worth it or the user switched it off. */
export async function extraRepayOffer(
  c: Pick<Client, 'query'>,
  userId: string,
  t: Day,
  offer: number,
): Promise<ExtraRepay | null> {
  if (!(offer >= MIN_EXTRA)) return null;
  const on =
    (await c.query(`SELECT offer_extra_repay AS on FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.on ??
    true;
  if (!on) return null;
  const savings = await savingsRateOf(c, userId, t);
  for (const d of rankDebts(await debtsOf(c, userId, t), savings.pct)) {
    const e = extraEffect(d, offer, savings, await lenderAccount(c, userId, d.seriesId));
    if (e) return e;
  }
  return null;
}
