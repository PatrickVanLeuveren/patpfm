import { exampleInvestment, investmentView, looksLikeInvestment, type InvestmentFacts } from './investments.js';
import { exampleInsurance, insuranceView, looksLikeInsurance, type InsuranceFacts } from './insurance.js';
import { exampleLoan, LOAN_KINDS, loanChanges, loanView, looksLikeLoan, type LoanFacts } from './loans.js';
import { type KewView } from './kew.js';
import { type Client } from './db.js';
import { addMonths, diffDays, monthStart, type Day } from './dates.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { categoryById } from './reference.js';
import { basePayment, effectiveMortgage, mortgageExtras, readSimulate, simulation } from './simulate.js';
import {
  EXAMPLE_NEW_RATE,
  examplesFor,
  paymentsBefore,
  viewOf,
  type MortgageFacts,
  type SavingsView,
} from './mortgage.js';
import { money0 } from './values.js';
import { mortgageFromPurchase, workOutPurchase, type PurchaseInput } from './homebuy.js';
import { msg, t } from './i18n.js';
import { language } from './language.js';

/**
 * Financial products behind a recurring payment. Bank data shows the payment, not the product: the
 * facts come from the user's own papers (or from example figures). A mortgage was the first kind
 * (its arithmetic is in mortgage.ts); loans, insurance, investments and savings tax followed.
 */

/** A rate as it is written: 3.5%, or 3,5% for a Dutch reader. */
const pct = (p: number) =>
  `${p
    .toFixed(2)
    .replace(/0$/, '')
    .replace('.', language() === 'nl' ? ',' : '.')}%`;

/** A payment that looks like a mortgage: in the Mortgage category, or to a lender with mortgage in its name. */
export const looksLikeMortgage = (s: { direction: string; categoryId?: string | null; name?: string | null }) =>
  s.direction === 'out' &&
  ((!!s.categoryId && categoryById(s.categoryId)?.path === 'living.housing.mortgage') ||
    /hypothe|mortgage/i.test(s.name ?? ''));

/** From when a pattern's amount changes, and to what: a mortgage whose fixed rate ends within the forecast. */
export interface AmountChange {
  from: Day;
  amount: number;
  note: string;
  kind: 'rate' | 'payoff' | 'step' | 'balloon' | 'premium';
  /** What paid it off, where the outlook names that: the note is written in the user's language. */
  paidBy?: 'savings' | 'loan';
}

/** An insurance premium changes on the day the insurer's letter gives. */
export const insuranceChanges = (f: InsuranceFacts): AmountChange[] =>
  f.newPremium !== null && f.newFrom
    ? [{ from: f.newFrom, amount: f.newPremium, kind: 'premium', note: t('the new premium from your insurer') }]
    : [];
/** How far ahead a linear mortgage gets a new amount each month: the forecast does not look further. */
const STEP_MONTHS = 15;
export function mortgageChanges(f: MortgageFacts, payment: number, nextDue: Day, today: Day): AmountChange[] {
  const v = viewOf(f, payment, nextDue, today),
    out: AmountChange[] = [];
  const rateNote = t('at {rate} after the fixed rate ends, an estimate', { rate: pct(v.newRatePct) });
  const paidOff = (months: number | null) => {
    if (months !== null && months < 720)
      out.push({
        from: monthStart(addMonths(nextDue, months)),
        amount: 0,
        kind: 'payoff',
        note: t('the mortgage is paid off'),
      });
  };
  if (f.type === 'linear') {
    // Each month a little less: the same repayment, interest on a lower balance (at the new rate once the fixed rate ends).
    const n = v.monthsLeft ?? 0;
    for (let k = 1; k < Math.min(n, STEP_MONTHS); k++) {
      const d = addMonths(nextDue, k),
        bal = f.balance - k * v.repayment,
        rate = d >= f.fixedUntil && !v.rateEnded ? v.newRatePct : f.ratePct;
      const firstNew = d >= f.fixedUntil && addMonths(nextDue, k - 1) < f.fixedUntil && !v.rateEnded;
      out.push({
        from: monthStart(d),
        amount: Math.round(v.repayment + (bal * rate) / 1200),
        kind: firstNew ? 'rate' : 'step',
        note: firstNew ? rateNote : t('linear: a little less interest every month'),
      });
    }
    if (v.newPayment !== null && paymentsBefore(nextDue, f.fixedUntil) >= STEP_MONTHS)
      out.push({ from: f.fixedUntil, amount: v.newPayment, kind: 'rate', note: rateNote });
    paidOff(v.monthsLeft);
    return out;
  }
  if (v.newPayment !== null) out.push({ from: f.fixedUntil, amount: v.newPayment, kind: 'rate', note: rateNote });
  if (!f.type || f.type === 'annuity') paidOff(v.monthsLeft);
  const io = v.interestOnly;
  if (io?.endDate && io.endDate > today) {
    // The month of the end date: the whole loan at once, with that month's interest. Nothing after it.
    const rate = io.endDate >= f.fixedUntil && !v.rateEnded ? v.newRatePct : f.ratePct;
    out.push({
      from: monthStart(io.endDate),
      amount: io.dueAtEnd + Math.round((f.balance * rate) / 1200),
      kind: 'balloon',
      note: t('the whole loan of {amount} is due at once', { amount: money0(io.dueAtEnd) }),
    });
    out.push({
      from: addMonths(monthStart(io.endDate), 1),
      amount: 0,
      kind: 'payoff',
      note: t('the mortgage is repaid'),
    });
  }
  const sv = v.savings;
  // From the month after the target date the savings have paid off the loan: the deposit stops, and so does
  // the interest on what they paid off. What is left of the payment is interest on the loan they did not cover.
  if (sv && sv.targetDate > today)
    out.push({
      from: sv.payoutFrom,
      amount: sv.paymentAfter,
      kind: 'payoff',
      note: payoutNote(sv),
      paidBy: 'savings',
    });
  return out;
}

/** What stops when the savings pay out, in words. */
export const payoutNote = (sv: SavingsView) =>
  sv.loanLeft === 0
    ? t('the savings paid off the loan: the {deposit} deposit and {interest} interest stop', {
        deposit: money0(sv.depositStops),
        interest: money0(sv.interestBefore),
      })
    : t(
        'the savings paid off {paid}: the {deposit} deposit stops and the interest drops by {less} to {after} on the {left} left',
        {
          paid: money0(sv.paysOff),
          deposit: money0(sv.depositStops),
          less: money0(sv.interestStops),
          after: money0(sv.paymentAfter),
          left: money0(sv.loanLeft),
        },
      );

/** The note on a payment changed by a simulated extra repayment. */
const SIM_NOTE = msg('simulated: your extra repayment as processed by your lender');

/** A mortgage's changes; with the switch on, an extra repayment counts as processed by the lender from the next payment. */
export async function mortgageChangesFor(
  c: Pick<Client, 'query'>,
  userId: string,
  seriesId: string,
  f: MortgageFacts,
  payment: number,
  next: Day,
  today: Day,
  simulate: unknown,
): Promise<AmountChange[]> {
  const e = await effectiveMortgage(c, userId, seriesId, f, payment, simulate);
  if (!e.simulated) {
    const contract =
      f.contract && Math.round(f.contract.payment) !== Math.round(payment)
        ? [
            {
              from: next,
              amount: e.payment,
              kind: 'rate' as const,
              note: t('your new rate contract: {rate} fixed for {years} years', {
                rate: pct(f.ratePct),
                years: f.contract.years,
              }),
            },
          ]
        : [];
    return [...contract, ...mortgageChanges(f, e.payment, next, today)];
  }
  if (e.facts.balance === 0) return [{ from: next, amount: 0, kind: 'payoff', note: t(SIM_NOTE) }];
  return [
    ...(Math.round(e.payment) !== Math.round(payment)
      ? [{ from: next, amount: e.payment, kind: 'step' as const, note: t(SIM_NOTE) }]
      : []),
    ...mortgageChanges(e.facts, e.payment, next, today),
  ];
}

/** The changes per pattern, for the forecast. */
export async function amountChanges(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
): Promise<Map<string, AmountChange[]>> {
  const rows = (
    await c.query(
      `SELECT p.series_id, p.facts, p.simulate, s.amount_expected::float8 AS payment, s.next_expected AS next FROM financial_product p JOIN recurring_series s ON s.id = p.series_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL`,
      [userId],
    )
  ).rows;
  const out = new Map<string, AmountChange[]>();
  for (const r of rows) {
    const ch = await mortgageChangesFor(c, userId, r.series_id, r.facts, r.payment, r.next, today, r.simulate);
    if (ch.length) out.set(r.series_id, ch);
  }
  for (const r of (
    await c.query(
      `SELECT series_id, facts FROM financial_product WHERE user_id = $1 AND kind = 'insurance' AND status = 'active'`,
      [userId],
    )
  ).rows) {
    const ch = insuranceChanges(r.facts);
    if (ch.length) out.set(r.series_id, ch);
  }
  for (const [id, ch] of await loanChanges(c, userId)) out.set(id, ch);
  return out;
}

export const MORTGAGE_RATE_RULE: RuleInput = {
  name: 'Your fixed mortgage rate ends',
  trigger: { type: 'event', event: 'mortgage_rate_ending' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'Your fixed rate ends on {{date}} 🏠',
    body: 'At {{new_rate}} your payment would be about {{new_payment}}: {{change}} a month. Your outlook already counts with it. Ask your lender for their offer in time and compare it with others.',
  },
};

/** Nudges six, three and one month before a fixed rate ends: once for each. */
export async function warnMortgages(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT p.series_id, p.facts, s.amount_expected::float8 AS payment, s.next_expected AS next, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL AND (p.facts->>'fixedUntil')::date > $2`,
      [userId, today],
    )
  ).rows;
  const subjects = [];
  for (const r of rows) {
    const days = diffDays(r.facts.fixedUntil, today);
    const stage = days <= 31 ? '1m' : days <= 92 ? '3m' : days <= 183 ? '6m' : null;
    const v = viewOf(r.facts, r.payment, r.next, today);
    if (!stage || v.change === null) continue;
    // The pattern is the subject, so entering the facts again does not nudge a second time.
    subjects.push({
      id: r.series_id,
      name: r.name ?? t('Your mortgage'),
      amount: v.newPayment!,
      date: r.facts.fixedUntil as Day,
      key: stage,
      vars: {
        new_rate: pct(v.newRatePct),
        new_payment: money0(v.newPayment!),
        change: `${v.change >= 0 ? '+' : '−'}${money0(Math.abs(v.change))}`,
      },
    });
  }
  let n = 0;
  if (subjects.length) {
    await ensureRule(c, userId, 'mortgage_rate_ending', MORTGAGE_RATE_RULE);
    n += await evaluateRules(c, userId, today, 'mortgage_rate_ending', subjects);
  }
  return n + (await warnSavingsTargets(c, userId, today)) + (await warnEndDates(c, userId, today));
}

export const MORTGAGE_END_RULE: RuleInput = {
  name: 'Your interest-only mortgage must be repaid',
  trigger: { type: 'event', event: 'mortgage_end_date' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'Your mortgage of {{amount}} is due on {{date}} 🏠',
    body: 'It is interest only, so the whole loan must be repaid at once {{when}}. {{advice}}',
  },
};

/** Nudges two years, one year and three months before the whole loan of an interest-only mortgage is due. */
export async function warnEndDates(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT p.series_id, p.facts, s.amount_expected::float8 AS payment, s.next_expected AS next, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL AND p.facts->>'type' = 'interest_only'
       AND (p.facts->>'endDate')::date > $2`,
      [userId, today],
    )
  ).rows;
  const subjects = [];
  for (const r of rows) {
    const io = viewOf(r.facts, r.payment, r.next, today).interestOnly!;
    const days = diffDays(io.endDate!, today);
    const stage = days <= 92 ? '3m' : days <= 366 ? '12m' : days <= 731 ? '24m' : null;
    if (!stage) continue;
    subjects.push({
      id: r.series_id,
      name: r.name ?? t('Your mortgage'),
      amount: io.dueAtEnd,
      date: io.endDate!,
      key: stage,
      vars: {
        when:
          stage === '3m'
            ? t('in less than three months')
            : stage === '12m'
              ? t('within a year')
              : t('within two years'),
        advice:
          stage === '3m'
            ? t('Make sure the money or a new mortgage is arranged; your outlook counts with the full amount.')
            : t('Ask your lender in time about a new mortgage, or set aside about {amount} a month.', {
                amount: money0(io.saveMonthly ?? io.dueAtEnd),
              }),
      },
    });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'mortgage_end_date', MORTGAGE_END_RULE);
  return evaluateRules(c, userId, today, 'mortgage_end_date', subjects);
}

export const MORTGAGE_SAVINGS_RULE: RuleInput = {
  name: 'Your mortgage savings reach their target date',
  trigger: { type: 'event', event: 'mortgage_savings_target' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: '{{headline}} 🏠',
    body: 'On {{date}} the blocked savings are expected to hold {{projected}}. {{verdict}}',
  },
};

/** The tax at the payout in one sentence, for the nudge; empty without tax facts. */
export const taxSentence = (k: KewView | null) =>
  !k
    ? ''
    : !k.eligible
      ? ' ' + t('It started in 2013 or later, so it is not a KEW, SEW or BEW: the savings count in box 3.')
      : k.taxFree
        ? ' ' +
          t(
            'Tax: the payout stays within the exemption of {amount}, so no income tax, as long as the premiums were paid every year within the 1:10 band.',
            { amount: money0(k.available) },
          )
        : k.taxable !== null
          ? ' ' +
            t(
              "Tax: about {amount} of accrued interest is above the exemption and is taxed in box 1; your provider's statement gives the exact figures.",
              { amount: money0(k.taxable) },
            )
          : ' ' +
            t(
              'Tax: the payout is more than the exemption of {amount}; fill in the premiums paid to see what is taxed.',
              { amount: money0(k.available) },
            );

/** Nudges a year and a month before the savings of a savings mortgage pay off the loan, saying whether they will be enough. */
export async function warnSavingsTargets(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT p.series_id, p.facts, s.amount_expected::float8 AS payment, s.next_expected AS next, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL AND p.facts->>'type' = 'savings'
       AND (p.facts#>>'{savings,targetDate}')::date > $2`,
      [userId, today],
    )
  ).rows;
  const subjects = [];
  for (const r of rows) {
    const sv = viewOf(r.facts, r.payment, r.next, today).savings!;
    const days = diffDays(sv.targetDate, today);
    const stage = days <= 31 ? '1m' : days <= 366 ? '12m' : null;
    if (!stage) continue;
    const short = sv.shortfall > 0;
    subjects.push({
      id: r.series_id,
      name: r.name ?? t('Your mortgage'),
      amount: sv.projected,
      date: sv.targetDate,
      key: stage,
      vars: {
        headline: short
          ? t('Your mortgage savings fall {amount} short', { amount: money0(sv.shortfall) })
          : t('Your savings will pay off your mortgage'),
        projected: money0(sv.projected),
        verdict:
          (short
            ? t(
                sv.loanLeft
                  ? 'That is {short} less than the target of {target}, so {left} of the loan stays. Ask your lender in time: a higher deposit (about {deposit} a month) or keeping the rest as a loan.'
                  : 'That is {short} less than the target of {target}. Ask your lender in time: a higher deposit (about {deposit} a month) or keeping the rest as a loan.',
                {
                  short: money0(sv.shortfall),
                  target: money0(sv.target),
                  left: money0(sv.loanLeft),
                  deposit: money0(sv.depositNeeded),
                },
              )
            : t(
                sv.loanLeft
                  ? 'Enough for the target of {target}: the loan goes down to {left}. Your outlook already counts with it.'
                  : 'Enough for the target of {target}: the loan is paid off and the monthly payment stops. Your outlook already counts with it.',
                { target: money0(sv.target), left: money0(sv.loanLeft) },
              )) + taxSentence(sv.taxView),
      },
    });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'mortgage_savings_target', MORTGAGE_SAVINGS_RULE);
  return evaluateRules(c, userId, today, 'mortgage_savings_target', subjects);
}

/** Buying a home worked out for the last home the user said they bought or plan to buy, with its day. */
async function purchasePlan(c: Pick<Client, 'query'>, userId: string) {
  const row = (
    await c.query(
      `SELECT happened_on::text AS on, purchase FROM life_event
       WHERE user_id = $1 AND kind = 'home_bought' AND state = 'confirmed' AND purchase IS NOT NULL
       ORDER BY happened_on DESC LIMIT 1`,
      [userId],
    )
  ).rows[0];
  return row ? { on: row.on as Day, input: row.purchase as PurchaseInput } : null;
}

/**
 * The term life insurance worked out when buying a home, while no insurance in the app covers life
 * yet (other than this payment's): to say what a premium may be.
 */
async function lifeFromPlan(c: Pick<Client, 'query'>, userId: string, seriesId: string) {
  const plan = await purchasePlan(c, userId);
  if (!plan) return null;
  const covered = (
    await c.query(
      `SELECT 1 FROM financial_product WHERE user_id = $1 AND kind = 'insurance' AND status = 'active'
         AND series_id <> $2 AND facts->'covers' ? 'life' LIMIT 1`,
      [userId, seriesId],
    )
  ).rowCount;
  if (covered) return null;
  const r = workOutPurchase(plan.input).lifeInsurance;
  return r.insured ? { insured: r.insured, years: r.years, premium: r.premium, example: r.example } : null;
}

/** The product behind a pattern as the app shows it, or what the app suggests it might be. */
export async function productFor(
  c: Pick<Client, 'query'>,
  userId: string,
  s: {
    id: string;
    direction: string;
    categoryId?: string | null;
    name?: string | null;
    purpose?: string | null;
    amount: number;
    nextExpected: Day | null;
    endDate?: Day | null;
    cadence: string;
  },
  today: Day,
  /** The user chose this payment to add a mortgage, an investment plan or an insurance: ask for that, whatever it looks like. */
  as: 'mortgage' | 'investment' | 'insurance' | null = null,
) {
  const found = (
    await c.query(
      `SELECT id, kind, status, facts, example, simulate, updated_at AS "updatedAt" FROM financial_product WHERE user_id = $1 AND series_id = $2`,
      [userId, s.id],
    )
  ).rows[0];
  // An earlier "it is not" gives way when the user comes back to add it after all.
  const p = as && found?.status === 'dismissed' ? undefined : found;
  const monthly = s.cadence === 'monthly' && !!s.nextExpected;
  const chosen = !p && s.direction === 'out' ? as : null;
  // Investing: the deposits come from the bank, the value from the user.
  if (p?.kind === 'investment' || chosen === 'investment' || (!p && !chosen && looksLikeInvestment(s))) {
    const facts = p?.status === 'active' ? (p.facts as InvestmentFacts) : null;
    const view = await investmentView(c, userId, s.id, facts, today);
    const exampleInvest = await exampleInvestment(c, userId, s.id, today);
    if (!p)
      return {
        product: null,
        dismissed: false,
        dismissedKind: null,
        suggest: 'investment',
        investment: view,
        exampleInvestment: exampleInvest,
      };
    if (p.status === 'dismissed') return { product: null, dismissed: true, dismissedKind: 'investment', suggest: null };
    return {
      product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view },
      dismissed: false,
      dismissedKind: null,
      suggest: null,
      exampleInvestment: exampleInvest,
    };
  }
  // Insurance: the premium comes from the bank, what it covers from the user.
  if (
    p?.kind === 'insurance' ||
    chosen === 'insurance' ||
    (!p && !chosen && looksLikeInsurance(s) && !looksLikeMortgage(s))
  ) {
    const exampleIns = exampleInsurance(s, today);
    const life = p?.status === 'dismissed' ? null : await lifeFromPlan(c, userId, s.id);
    if (!p)
      return {
        product: null,
        dismissed: false,
        dismissedKind: null,
        suggest: 'insurance',
        exampleInsurance: exampleIns,
        lifeFromPlan: life,
      };
    if (p.status === 'dismissed') return { product: null, dismissed: true, dismissedKind: 'insurance', suggest: null };
    const view = await insuranceView(c, userId, s, p.facts as InsuranceFacts, today);
    return {
      product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view },
      dismissed: false,
      dismissedKind: null,
      suggest: null,
      exampleInsurance: exampleIns,
      lifeFromPlan: life,
    };
  }
  // A debt paid off from outside: the repayment comes from the bank, what is still to repay from the user's statement.
  if (p?.kind === 'loan' || (!p && !chosen && looksLikeLoan(s) && !looksLikeMortgage(s))) {
    // Example figures for the kind it looks like, and for each kind to switch to.
    const exampleL = exampleLoan(s, today),
      exampleLoans = Object.fromEntries(LOAN_KINDS.map((k) => [k, exampleLoan(s, today, k)]));
    if (!p)
      return {
        product: null,
        dismissed: false,
        dismissedKind: null,
        suggest: 'loan',
        exampleLoan: exampleL,
        exampleLoans,
      };
    if (p.status === 'dismissed') return { product: null, dismissed: true, dismissedKind: 'loan', suggest: null };
    const view = await loanView(c, userId, s, p.facts as LoanFacts);
    return {
      product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view },
      dismissed: false,
      dismissedKind: null,
      suggest: null,
      exampleLoan: exampleL,
      exampleLoans,
    };
  }
  const suggest = !p && monthly && (chosen === 'mortgage' || looksLikeMortgage(s)) ? 'mortgage' : null;
  const can = (suggest || p?.kind === 'mortgage') && monthly;
  const examples = can ? examplesFor(s.amount, today) : null;
  // A home worked out before buying: its mortgage, to fill in.
  const plan = can ? await purchasePlan(c, userId) : null;
  const ex = {
    example: examples?.annuity ?? null,
    exampleSavings: examples?.savings ?? null,
    examples,
    exampleNewRate: EXAMPLE_NEW_RATE,
    fromPlan: plan ? mortgageFromPurchase(plan.input, plan.on, today) : null,
  };
  if (!p || p.status === 'dismissed')
    return {
      product: null,
      dismissed: p?.status === 'dismissed',
      dismissedKind: p?.status === 'dismissed' ? p.kind : null,
      suggest,
      ...ex,
    };
  if (!monthly)
    return {
      product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view: null },
      dismissed: false,
      dismissedKind: null,
      suggest: null,
      ...ex,
    };
  // Extra repayments not yet in the balance, and the mortgage as if the lender had processed them.
  const pay = basePayment(p.facts, s.amount);
  const sim = simulation(
    p.facts,
    pay,
    s.nextExpected!,
    today,
    await mortgageExtras(c, userId, s.id),
    readSimulate(p.simulate),
  );
  const e = await effectiveMortgage(c, userId, s.id, p.facts, s.amount, p.simulate);
  const view =
    e.simulated && e.facts.balance > 0
      ? viewOf(e.facts, e.payment, s.nextExpected!, today)
      : viewOf(p.facts, pay, s.nextExpected!, today);
  return {
    product: {
      id: p.id,
      kind: p.kind,
      facts: p.facts,
      example: p.example,
      updatedAt: p.updatedAt,
      view,
      simulation: sim,
    },
    dismissed: false,
    dismissedKind: null,
    suggest: null,
    ...ex,
  };
}

/** A change of an amount with its sign: +€12 or −€12. */
const signed = (change: number) => `${change >= 0 ? '+' : '−'}${money0(Math.abs(change))}`;

/** Date markers for the outlook: the days a payment changes. */
export async function outlookEvents(c: Pick<Client, 'query'>, userId: string, today: Day, until: Day) {
  const names = new Map(
    (
      await c.query(
        `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id WHERE s.user_id = $1`,
        [userId],
      )
    ).rows.map((r) => [r.id, r.name]),
  );
  const out: { date: Day; text: string; name: string; seriesId: string; change: number }[] = [];
  for (const [seriesId, changes] of await amountChanges(c, userId, today)) {
    let pay = (await c.query(`SELECT amount_expected::float8 AS a FROM recurring_series WHERE id = $1`, [seriesId]))
      .rows[0].a;
    for (const ch of changes) {
      if (ch.kind === 'step') {
        pay = ch.amount;
        continue;
      }
      if (ch.from <= until)
        out.push({
          date: ch.from,
          seriesId,
          change: ch.amount - pay,
          name: names.get(seriesId) ?? t('Mortgage'),
          text:
            ch.kind === 'payoff'
              ? ch.amount === 0
                ? ch.paidBy === 'savings'
                  ? t('Paid off by savings')
                  : ch.paidBy === 'loan'
                    ? t('Loan paid off')
                    : t('Mortgage paid off')
                : t('Savings pay off −{amount}/mo', { amount: money0(pay - ch.amount) })
              : ch.kind === 'balloon'
                ? t('Loan due {amount}', { amount: money0(ch.amount) })
                : ch.kind === 'premium'
                  ? t('New premium {change}/mo', { change: signed(ch.amount - pay) })
                  : t('Rate ends {change}/mo', { change: signed(ch.amount - pay) }),
        });
      pay = ch.amount;
    }
  }
  return out;
}

export const LOAN_FIGURES_RULE: RuleInput = {
  name: 'What is still to repay on a debt',
  trigger: { type: 'event', event: 'loan_figures_asked' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'What do you still owe {{name}}? 🧾',
    body: '{{amount}} goes to {{name}} {{rhythm_text}}. {{ask_text}} The app then shows what is left after each payment, how much of it is interest, and when you make the last one.',
  },
};
const RHYTHM: Record<string, string> = {
  weekly: msg('every week'),
  four_weekly: msg('every four weeks'),
  monthly: msg('every month'),
  quarterly: msg('every quarter'),
  half_yearly: msg('every half year'),
  yearly: msg('every year'),
};

/**
 * Asks once per repayment what is still to repay: for a recurring payment that looks like a debt
 * being paid off and has no figures yet, and for a loan that still shows example figures. The nudge
 * opens the payment, where the form has the payment and its rhythm filled in from the bank data.
 * Not for a payment the user said is no debt, nor for one that looks like a mortgage, an insurance
 * or an investment plan (those are asked about as such).
 */
export async function askLoanFigures(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name, s.direction, s.category_id AS "categoryId", s.purpose, s.cadence,
              abs(s.amount_expected)::float8 AS amount, p.kind, p.example
       FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id
       LEFT JOIN financial_product p ON p.series_id = s.id AND p.user_id = s.user_id
       WHERE s.user_id = $1 AND s.status = 'active' AND s.direction = 'out' AND s.type <> 'transfer' AND s.next_expected IS NOT NULL
         AND (p.id IS NULL OR (p.kind = 'loan' AND p.status = 'active' AND p.example))`,
      [userId],
    )
  ).rows as {
    id: string;
    name: string | null;
    direction: string;
    categoryId: string | null;
    purpose: string | null;
    cadence: string;
    amount: number;
    kind: string | null;
    example: boolean | null;
  }[];
  const subjects = rows
    .filter(
      (s) =>
        s.kind === 'loan' ||
        (looksLikeLoan(s) && !looksLikeMortgage(s) && !looksLikeInvestment(s) && !looksLikeInsurance(s)),
    )
    .map((s) => ({
      id: s.id,
      name: s.name ?? t('your lender'),
      amount: s.amount,
      date: today,
      key: `figures-${s.id}`,
      vars: {
        rhythm_text: t(RHYTHM[s.cadence] ?? msg('regularly')),
        ask_text:
          s.kind === 'loan'
            ? t(
                'The figures shown for it are an example: fill in what is still to repay and the interest rate from your statement.',
              )
            : t(
                'If it is a debt you are paying off, fill in what is still to repay and the interest rate from your statement.',
              ),
      },
    }));
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'loan_figures_asked', LOAN_FIGURES_RULE);
  return evaluateRules(c, userId, today, 'loan_figures_asked', subjects);
}
