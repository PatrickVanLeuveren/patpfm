/**
 * Debts paid off from outside: a repayment going to a lender that is not this bank (a personal loan,
 * revolving credit, an energy-saving loan such as the Warmtefonds, study debt at DUO, or money borrowed
 * from family). Bank data (PSD2) shows the repayment, not the debt. A recurring repayment becomes a loan
 * on its pattern: the user fills in what is still to repay and the rate from their statement, and the app
 * shows what is left now (it takes off each repayment the bank shows), how much of a repayment is
 * interest, the last payment and the interest still to pay. The app does not lend money and gives no
 * advice on which debt to pay off first.
 */
import type { Client } from './db.js';
import { addDays, addMonths, diffDays, type Day } from './dates.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { categoryById } from './reference.js';
import { money } from './values.js';
import { locale } from './language.js';
import { t } from './i18n.js';

export const LOAN_KINDS = ['personal', 'revolving', 'energy', 'study', 'family', 'other'] as const;
export type LoanKind = (typeof LOAN_KINDS)[number];

export interface LoanFacts {
  kind: LoanKind;
  /** Still to repay on balanceOn, in cents (for revolving credit: what is drawn). */
  balance: number;
  /** The day the balance was given: repayments after it come off. */
  balanceOn: Day;
  /** The yearly interest rate in percent; 0 for a loan without interest. */
  ratePct: number;
  /** Revolving credit: the credit limit, in cents. */
  limit: number | null;
}
export class LoanError extends Error {
  constructor(
    message: string,
    public field: string,
  ) {
    super(message);
  }
}

const longDate = (d: Day) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const MAX = 500_000_00;
/** Payments a year for each rhythm. */
export const PER_YEAR: Record<string, number> = {
  weekly: 52,
  four_weekly: 13,
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  yearly: 1,
};
/** The day k payments after a day. */
export const stepDate = (d: Day, k: number, cadence: string): Day =>
  cadence === 'weekly'
    ? addDays(d, 7 * k)
    : cadence === 'four_weekly'
      ? addDays(d, 28 * k)
      : addMonths(d, k * (cadence === 'quarterly' ? 3 : cadence === 'half_yearly' ? 6 : cadence === 'yearly' ? 12 : 1));
/** Rates for the example figures, as lenders in the Netherlands charged them recently. */
export const EXAMPLE_RATES: Record<LoanKind, number> = {
  personal: 7.9,
  revolving: 9.9,
  energy: 2.9,
  study: 2.5,
  family: 0,
  other: 6,
};
/** How many more payments the example assumes when the pattern has no end date. */
const EXAMPLE_MONTHS: Record<LoanKind, number> = {
  personal: 36,
  revolving: 0,
  energy: 120,
  study: 180,
  family: 12,
  other: 36,
};

const text = (s: { name?: string | null; purpose?: string | null; description?: string | null }) =>
  `${s.name ?? ''} ${s.purpose ?? ''} ${s.description ?? ''}`;

/** A pattern that looks like a debt being paid off: the Loans category, or a lender or a repayment by its words. Not a credit card bill. */
export const looksLikeLoan = (s: {
  direction: string;
  categoryId?: string | null;
  name?: string | null;
  purpose?: string | null;
}) => {
  if (s.direction !== 'out') return false;
  const path = s.categoryId ? (categoryById(s.categoryId)?.path ?? '') : '',
    words = text(s);
  if (/credit ?card|creditcard/i.test(words)) return false;
  return (
    path === 'finance.loan' ||
    path.startsWith('finance.loan.') ||
    /lening|\bloan|krediet|\bduo\b|warmtefonds|terugbetaling|paying back|pay back/i.test(words)
  );
};

/** What kind of debt it probably is, from its name and purpose, to tick in advance. */
export function guessLoanKind(s: {
  name?: string | null;
  purpose?: string | null;
  description?: string | null;
}): LoanKind {
  const words = text(s);
  if (/\bduo\b|studie|study|student/i.test(words)) return 'study';
  if (/warmtefonds|energie|energy|zonnepan|solar|isolat|insulat|warmtepomp|heat pump/i.test(words)) return 'energy';
  if (/ouders|parents|familie|family|vriend|friend|oma|opa|broer|zus/i.test(words)) return 'family';
  if (/flex|doorlopend|revolving|limiet|limit/i.test(words)) return 'revolving';
  if (/lening|loan|krediet|credit|kredietbank/i.test(words)) return 'personal';
  return 'other';
}

const amount = (v: unknown) => (v == null || v === '' ? null : v);
/** Reads the facts; each wrong one gives an error naming its field. The balance counts from today. */
export function readLoanFacts(v: unknown, today: Day): LoanFacts {
  const f = (v ?? {}) as Record<string, unknown>;
  if (!LOAN_KINDS.includes(f.kind as LoanKind))
    throw new LoanError(t('Pick what kind of debt it is: {list}', { list: LOAN_KINDS.join(', ') }), 'kind');
  const balance = amount(f.balance);
  if (!Number.isInteger(balance) || (balance as number) < 0 || (balance as number) > MAX)
    throw new LoanError(t('Fill in what is still to repay, in whole cents, up to €500,000'), 'balance');
  const rate = amount(f.ratePct) ?? 0;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 25)
    throw new LoanError(t('The interest rate is a percentage from 0 to 25'), 'ratePct');
  let limit: number | null = null;
  if (f.kind === 'revolving' && amount(f.limit) !== null) {
    if (!Number.isInteger(f.limit) || (f.limit as number) < (balance as number) || (f.limit as number) > MAX)
      throw new LoanError(t('The credit limit is an amount in whole cents, at least what is drawn'), 'limit');
    limit = f.limit as number;
  }
  return {
    kind: f.kind as LoanKind,
    balance: balance as number,
    balanceOn: today,
    ratePct: Math.round(rate * 100) / 100,
    limit,
  };
}

export interface Payoff {
  payments: number | null;
  lastAmount: number;
  interest: number;
  left: number;
}
/**
 * Paying off a balance with a payment each period: how many payments, the last (smaller) one and the
 * interest on the way. With `max`, it stops after that many payments and says what is left.
 * Null payments when the payment does not cover the interest, or it takes more than 50 years.
 */
export function payoff(balance: number, ratePct: number, payment: number, perYear: number, max = 50 * perYear): Payoff {
  const r = ratePct / 100 / perYear;
  let b = balance,
    interest = 0;
  if (b <= 0) return { payments: 0, lastAmount: 0, interest: 0, left: 0 };
  if (payment <= b * r) return { payments: null, lastAmount: 0, interest: 0, left: b };
  for (let n = 1; n <= max; n++) {
    const i = b * r;
    interest += i;
    if (b + i <= payment + 0.5)
      return { payments: n, lastAmount: Math.round(b + i), interest: Math.round(interest), left: 0 };
    b = b + i - payment;
  }
  return {
    payments: max >= 50 * perYear ? null : max,
    lastAmount: payment,
    interest: Math.round(interest),
    left: Math.round(b),
  };
}

/** Present value of n payments: what a payment of this size repays in n periods. */
export const presentValue = (payment: number, ratePct: number, n: number, perYear = 12) => {
  const r = ratePct / 100 / perYear;
  return Math.round(r === 0 ? payment * n : (payment * (1 - (1 + r) ** -n)) / r);
};

/** The balance on a later day: each repayment after balanceOn takes off what it pays over the interest, an extra repayment all of it. */
export function rollBalance(
  f: LoanFacts,
  payments: { date: Day; amount: number; extra?: boolean; afterFacts?: boolean }[],
  perYear: number,
): number {
  const r = f.ratePct / 100 / perYear;
  let b = f.balance;
  // A regular payment pays a period's interest first; an extra repayment comes off in full.
  // An extra repayment on the day the balance was given counts when it came in after the balance was filled in.
  for (const p of payments)
    if (p.date > f.balanceOn || (p.extra && p.afterFacts && p.date === f.balanceOn))
      b = Math.max(0, (p.extra ? b : b + b * r) - Math.abs(p.amount));
  return Math.round(b);
}

export interface LoanView {
  kind: LoanKind;
  balance: number;
  payment: number;
  cadence: string;
  ratePct: number;
  /** Of the next payment: interest and repayment. */
  interest: number;
  repayment: number;
  paymentsLeft: number | null;
  lastPayment: Day | null;
  lastAmount: number | null;
  /** Where the last payment comes from: the pattern's end date (from the bank order or the user), or worked out from the balance. */
  lastSource: 'end_date' | 'computed' | null;
  interestLeft: number | null;
  /** With an end date: what would still be left after the last payment. */
  leftAtEnd: number;
  paid: { count: number; amount: number; since: Day | null };
  /** Extra repayments: other payments to the same account of the lender; after balanceOn they come off the balance too. */
  extra: { count: number; amount: number; last: Day | null };
  limit: number | null;
  available: number | null;
  note: string | null;
}

/** What is left now, the split of a payment, the last payment and the interest still to pay, of a loan on a pattern. */
export async function loanView(
  c: Pick<Client, 'query'>,
  userId: string,
  s: { id: string; amount: number; cadence: string; nextExpected: Day | null; endDate?: Day | null },
  f: LoanFacts,
): Promise<LoanView> {
  const pay = Number(s.amount),
    perYear = PER_YEAR[s.cadence] ?? 12;
  // The repayments of the pattern, and extra repayments: other payments to the same account of the lender.
  const all = (
    await c.query(
      `SELECT booking_date AS date, -amount::float8 AS amount, recurring_series_id IS NULL AS extra,
            created_at > coalesce((SELECT p.updated_at FROM financial_product p WHERE p.user_id = $1 AND p.series_id = $2), now()) AS "afterFacts" FROM transaction
     WHERE user_id = $1 AND status = 'booked' AND amount < 0
       AND (recurring_series_id = $2 OR (recurring_series_id IS NULL AND NOT is_internal_transfer AND counterparty_account = (
         SELECT counterparty_account FROM transaction WHERE user_id = $1 AND recurring_series_id = $2 AND counterparty_account IS NOT NULL ORDER BY booking_date DESC LIMIT 1)))
     ORDER BY booking_date`,
      [userId, s.id],
    )
  ).rows as { date: Day; amount: number; extra: boolean; afterFacts: boolean }[];
  const own = all.filter((p) => !p.extra),
    extra = all.filter((p) => p.extra);
  const balance = rollBalance(f, all, perYear);
  const r = f.ratePct / 100 / perYear;
  const interest = Math.round(balance * r),
    repayment = Math.max(0, Math.min(balance, pay - interest));
  let paymentsLeft: number | null = null,
    lastPayment: Day | null = null,
    lastAmount: number | null = null,
    lastSource: LoanView['lastSource'] = null,
    interestLeft: number | null = null,
    leftAtEnd = 0;
  const next = s.nextExpected;
  if (next && s.endDate && s.endDate >= next) {
    // The end date leads: count the payments up to it.
    let n = 0;
    while (n < 50 * perYear && stepDate(next, n, s.cadence) <= s.endDate) n++;
    const p = payoff(balance, f.ratePct, pay, perYear, n);
    paymentsLeft = p.payments !== null && p.payments < n ? p.payments : n;
    lastPayment = stepDate(next, paymentsLeft - 1, s.cadence);
    lastAmount = p.payments !== null && p.payments < n ? p.lastAmount : pay;
    lastSource = 'end_date';
    interestLeft = p.interest;
    leftAtEnd = p.left;
  } else if (next && balance > 0) {
    const p = payoff(balance, f.ratePct, pay, perYear);
    if (p.payments !== null) {
      paymentsLeft = p.payments;
      lastPayment = stepDate(next, p.payments - 1, s.cadence);
      lastAmount = p.lastAmount;
      lastSource = 'computed';
      interestLeft = p.interest;
    }
  } else if (balance === 0) {
    paymentsLeft = 0;
    interestLeft = 0;
  }
  const limit = f.kind === 'revolving' ? f.limit : null;
  let note: string | null = null;
  if (f.kind === 'study')
    note =
      leftAtEnd > 0
        ? t(
            'DUO sets the amount from your income. What is left at the end of the repayment period, about {amount} now, is waived.',
            { amount: money(leftAtEnd) },
          )
        : t(
            'DUO sets the amount from your income, and you may pay less in a year your income is low. What is left at the end of the repayment period is waived.',
          );
  else if (leftAtEnd > 0)
    note = t(
      f.kind === 'family'
        ? 'About {amount} would still be left after the last payment: check the end date or what is still to repay with who you borrowed from.'
        : 'About {amount} would still be left after the last payment: check the end date or what is still to repay with your lender.',
      { amount: money(leftAtEnd) },
    );
  else if (balance > 0 && paymentsLeft === null && next)
    note = t(
      'This repayment does not cover the interest, so the debt does not get smaller. Your lender can tell you what you need to pay.',
    );
  else if (f.kind === 'revolving')
    note = t(
      'With revolving credit, what you repay can be drawn again. A mortgage lender usually counts 2% of the limit a month as a cost, also when nothing is drawn.',
    );
  else if (f.kind === 'energy') note = t('An energy-saving loan can usually be repaid early without a fee.');
  return {
    kind: f.kind,
    balance,
    payment: pay,
    cadence: s.cadence,
    ratePct: f.ratePct,
    interest,
    repayment,
    paymentsLeft,
    lastPayment,
    lastAmount,
    lastSource,
    interestLeft,
    leftAtEnd,
    paid: { count: own.length, amount: Math.round(own.reduce((x, p) => x + p.amount, 0)), since: own[0]?.date ?? null },
    extra: {
      count: extra.length,
      amount: Math.round(extra.reduce((x, p) => x + p.amount, 0)),
      last: extra[extra.length - 1]?.date ?? null,
    },
    limit,
    available: limit !== null ? Math.max(0, limit - balance) : null,
    note,
  };
}

/** Example facts that fit the pattern: the kind from its name, a usual rate, and a balance the payment repays in the months to its end date or a usual term. */
export function exampleLoan(
  s: {
    name?: string | null;
    purpose?: string | null;
    amount: number;
    cadence: string;
    nextExpected?: Day | null;
    endDate?: Day | null;
  },
  today: Day,
  as?: LoanKind,
): LoanFacts {
  const kind = as ?? guessLoanKind(s),
    ratePct = EXAMPLE_RATES[kind],
    pay = Number(s.amount),
    perYear = PER_YEAR[s.cadence] ?? 12;
  if (kind === 'revolving') {
    // Lenders ask about 2% of the limit a month; half of it drawn.
    const limit = Math.round((pay * 12) / perYear / 0.02 / 10000) * 10000 || 100000;
    return { kind, balance: Math.round(limit / 2), balanceOn: today, ratePct, limit };
  }
  let n = Math.round((EXAMPLE_MONTHS[kind] * perYear) / 12);
  if (s.endDate && s.nextExpected && s.endDate >= s.nextExpected) {
    n = 0;
    while (n < 600 && stepDate(s.nextExpected, n, s.cadence) <= s.endDate) n++;
  }
  return {
    kind,
    balance: Math.round(presentValue(pay, ratePct, Math.max(1, n), perYear) / 100) * 100,
    balanceOn: today,
    ratePct,
    limit: null,
  };
}

export const LOAN_LAST_RULE: RuleInput = {
  name: 'The last repayment of a debt',
  trigger: { type: 'event', event: 'loan_last_payment' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'Your last payment to {{name}} 🎉',
    body: 'On {{date_text}} you pay {{amount_text}} for the last time, by the balance you filled in. Check with your lender that nothing is left; after that the payment stops in your outlook.',
  },
};

/** The loans of a user with their view, for the summary and the nudges. */
export async function loansOf(c: Pick<Client, 'query'>, userId: string) {
  const rows = (
    await c.query(
      `SELECT p.series_id AS id, p.facts, s.amount_expected::float8 AS amount, s.cadence, s.next_expected AS "nextExpected", s.end_date AS "endDate", s.purpose,
            coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'loan' AND p.status = 'active' AND s.status = 'active' ORDER BY s.amount_expected DESC`,
      [userId],
    )
  ).rows;
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id as string,
      name: (r.name as string | null) ?? t('Your loan'),
      purpose: r.purpose as string | null,
      facts: r.facts as LoanFacts,
      view: await loanView(c, userId, r, r.facts as LoanFacts),
    })),
  );
}

/** The forecast stops a loan's payments after its last one, when that is worked out from the balance (an end date already stops them). */
export async function loanChanges(c: Pick<Client, 'query'>, userId: string) {
  const out = new Map<
    string,
    { from: Day; amount: number; kind: 'payoff' | 'step'; note: string; paidBy?: 'loan' }[]
  >();
  for (const l of await loansOf(c, userId)) {
    const v = l.view;
    if (v.lastSource !== 'computed' || !v.lastPayment) continue;
    // Halfway to the payment after the last one, so a payment moved by a weekend still counts.
    const half = Math.max(1, Math.round(diffDays(stepDate(v.lastPayment, 1, v.cadence), v.lastPayment) / 2));
    const last =
      v.lastAmount !== null && v.lastAmount < v.payment
        ? [
            {
              from: addDays(v.lastPayment, -half),
              amount: v.lastAmount,
              kind: 'step' as const,
              note: t('the last payment, what is left with its interest'),
            },
          ]
        : [];
    out.set(l.id, [
      ...last,
      {
        from: addDays(v.lastPayment, half),
        amount: 0,
        kind: 'payoff',
        note: t('the loan is paid off'),
        paidBy: 'loan',
      },
    ]);
  }
  return out;
}

/** A nudge within a month of the last payment of a loan whose last payment is worked out from the balance, once. */
export async function warnLoans(c: Client, userId: string, today: Day) {
  const subjects = (await loansOf(c, userId)).flatMap((l) => {
    const v = l.view;
    if (v.lastSource !== 'computed' || !v.lastPayment) return [];
    const days = diffDays(v.lastPayment, today);
    if (days < 0 || days > 31) return [];
    return [
      {
        id: l.id,
        name: l.name,
        amount: v.lastAmount ?? v.payment,
        date: v.lastPayment,
        key: `last-${v.lastPayment}`,
        vars: { date_text: longDate(v.lastPayment), amount_text: money(v.lastAmount ?? v.payment) },
      },
    ];
  });
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'loan_last_payment', LOAN_LAST_RULE);
  return evaluateRules(c, userId, today, 'loan_last_payment', subjects);
}
