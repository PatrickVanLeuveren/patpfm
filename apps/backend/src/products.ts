import type { FastifyInstance } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { addMonths, diffDays, monthStart, today, type Day } from './dates.js';
import { recompute } from './budget.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { categoryById } from './reference.js';

/**
 * Financial products behind a recurring payment. Bank data shows the payment, not the product: the
 * facts come from the user's own papers (or from example figures). A mortgage is the first kind;
 * the facts turn the payment into what is left to repay and what happens when the fixed rate ends.
 */
export interface MortgageFacts {
  /** How it is repaid: an annuity (the default), or interest only with a blocked savings account (ROH + ROS). */
  type?: 'annuity' | 'savings';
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
}

/** A blocked savings account next to an interest-only loan: at the target date its value pays off the loan. */
export interface SavingsPart {
  /** What is in it now, in cents. */
  balance: number;
  /** The interest it earns, in percent a year. */
  ratePct: number;
  /** What it should hold at the target date, in cents (usually the loan). */
  target: number;
  targetDate: Day;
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
  if (b.type !== 'savings') throw new FactsError('How it is repaid must be annuity or savings', 'type');
  const v2 = (b.savings ?? {}) as Record<string, unknown>;
  if (!(typeof v2.balance === 'number' && Number.isInteger(v2.balance) && v2.balance >= 0 && v2.balance <= 5_000_000_000)) throw new FactsError('The savings now must be €0 or more', 'savings.balance');
  if (!rate(v2.ratePct)) throw new FactsError('The savings rate must be between 0 and 15%', 'savings.ratePct');
  if (!cents(v2.target)) throw new FactsError('The target amount must be more than €0', 'savings.target');
  if ((v2.balance as number) > (v2.target as number)) throw new FactsError('The savings now are more than the target: the loan would be paid off already', 'savings.balance');
  if (!isDay(v2.targetDate) || v2.targetDate <= t || v2.targetDate > addMonths(t, 360)) throw new FactsError('The target date must be a date within 30 years from today', 'savings.targetDate');
  return { ...base, type: 'savings', savings: { balance: v2.balance as number, ratePct: Math.round((v2.ratePct as number) * 100) / 100, target: v2.target as number, targetDate: v2.targetDate } };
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
      payoutFrom: addMonths(monthStart(sv.targetDate), 1) },
  };
}

/** The view of either kind of mortgage. */
export const viewOf = (f: MortgageFacts, payment: number, nextDue: Day, t: Day) =>
  f.type === 'savings' && f.savings ? savingsMortgageView(f, payment, nextDue, t) : mortgageView(f, payment, nextDue, t);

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
    savings: { balance: saved, ratePct, target: balance, targetDate } };
}

/** A payment that looks like a mortgage: in the Mortgage category, or to a lender with mortgage in its name. */
export const looksLikeMortgage = (s: { direction: string; categoryId?: string | null; name?: string | null }) =>
  s.direction === 'out' && (!!s.categoryId && categoryById(s.categoryId)?.path === 'living.housing.mortgage' || /hypothe|mortgage/i.test(s.name ?? ''));

/** From when a pattern's amount changes, and to what: a mortgage whose fixed rate ends within the forecast. */
export interface AmountChange { from: Day; amount: number; note: string; kind: 'rate' | 'payoff' }
export function mortgageChanges(f: MortgageFacts, payment: number, nextDue: Day, t: Day): AmountChange[] {
  const v = viewOf(f, payment, nextDue, t), out: AmountChange[] = [];
  if (v.newPayment !== null) out.push({ from: f.fixedUntil, amount: v.newPayment, kind: 'rate', note: `at ${pct(v.newRatePct)} after the fixed rate ends, an estimate` });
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

/** The changes per pattern, for the forecast. */
export async function amountChanges(c: Pick<Client, 'query'>, userId: string, t: Day): Promise<Map<string, AmountChange[]>> {
  const rows = (await c.query(
    `SELECT p.series_id, p.facts, s.amount_expected::float8 AS payment, s.next_expected AS next FROM financial_product p JOIN recurring_series s ON s.id = p.series_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL`, [userId])).rows;
  const out = new Map<string, AmountChange[]>();
  for (const r of rows) { const ch = mortgageChanges(r.facts, r.payment, r.next, t); if (ch.length) out.set(r.series_id, ch); }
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
  return n + await warnSavingsTargets(c, userId, t);
}

export const MORTGAGE_SAVINGS_RULE: RuleInput = {
  name: 'Your mortgage savings reach their target date', trigger: { type: 'event', event: 'mortgage_savings_target' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: '{{headline}} 🏠', body: 'On {{date}} the blocked savings are expected to hold {{projected}}. {{verdict}}' },
};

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
      verdict: short
        ? `That is ${money0(sv.shortfall)} less than the target of ${money0(sv.target)}${sv.loanLeft ? `, so ${money0(sv.loanLeft)} of the loan stays` : ''}. Ask your lender in time: a higher deposit (about ${money0(sv.depositNeeded)} a month) or keeping the rest as a loan.`
        : `Enough for the target of ${money0(sv.target)}: ${sv.loanLeft ? `the loan goes down to ${money0(sv.loanLeft)}` : 'the loan is paid off and the monthly payment stops'}. Your outlook already counts with it.`,
    } });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'mortgage_savings_target', MORTGAGE_SAVINGS_RULE);
  return evaluateRules(c, userId, t, 'mortgage_savings_target', subjects);
}

/** The product behind a pattern as the app shows it, or what the app suggests it might be. */
export async function productFor(c: Pick<Client, 'query'>, userId: string, s: { id: string; direction: string; categoryId?: string | null; name?: string | null; amount: number; nextExpected: Day | null; cadence: string }, t: Day) {
  const p = (await c.query(`SELECT id, kind, status, facts, example, updated_at AS "updatedAt" FROM financial_product WHERE user_id = $1 AND series_id = $2`, [userId, s.id])).rows[0];
  const monthly = s.cadence === 'monthly' && !!s.nextExpected;
  const suggest = !p && monthly && looksLikeMortgage(s) ? 'mortgage' : null;
  const can = (suggest || p?.kind === 'mortgage') && monthly;
  const example = can ? exampleMortgage(s.amount, t) : null, exampleSavings = can ? exampleSavingsMortgage(s.amount, t) : null;
  if (!p || p.status === 'dismissed') return { product: null, dismissed: p?.status === 'dismissed', suggest, example, exampleSavings, exampleNewRate: EXAMPLE_NEW_RATE };
  const view = monthly ? viewOf(p.facts, s.amount, s.nextExpected!, t) : null;
  return { product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view }, dismissed: false, suggest: null, example, exampleSavings, exampleNewRate: EXAMPLE_NEW_RATE };
}

/** Date markers for the outlook: the days a payment changes. */
export async function outlookEvents(c: Pick<Client, 'query'>, userId: string, t: Day, until: Day) {
  const names = new Map((await c.query(
    `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Mortgage') AS name FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id WHERE s.user_id = $1`, [userId])).rows.map((r) => [r.id, r.name]));
  const out: { date: Day; text: string; name: string; seriesId: string; change: number }[] = [];
  for (const [seriesId, changes] of await amountChanges(c, userId, t)) {
    let pay = (await c.query(`SELECT amount_expected::float8 AS a FROM recurring_series WHERE id = $1`, [seriesId])).rows[0].a;
    for (const ch of changes) {
      if (ch.from <= until) out.push({ date: ch.from, seriesId, change: ch.amount - pay, name: names.get(seriesId) ?? 'Mortgage',
        text: ch.kind === 'payoff' ? (ch.amount === 0 ? 'Paid off by savings' : `Savings pay off −${money0(pay - ch.amount)}/mo`) : `Rate ends ${ch.amount >= pay ? '+' : '−'}${money0(Math.abs(ch.amount - pay))}/mo` });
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
    if (b.kind !== 'mortgage') return reply.code(400).send({ error: 'kind must be mortgage', field: 'kind' });
    const t = today();
    const s = (await pool.query(`SELECT id, direction, cadence FROM recurring_series WHERE user_id = $1 AND id = $2`, [req.userId, id])).rows[0];
    if (!s) return reply.code(404).send({ error: 'Not found' });
    let facts: MortgageFacts | Record<string, never> = {};
    if (!b.dismissed) {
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
      if (!b.dismissed) await warnMortgages(c, req.userId, t);
    });
    return { ok: true };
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
