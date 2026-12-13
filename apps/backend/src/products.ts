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
  /** Still to repay now, in cents. */
  balance: number;
  /** The interest rate now, in percent a year. */
  ratePct: number;
  /** The day the fixed rate ends. */
  fixedUntil: Day;
  /** What the home is worth, in cents (optional). */
  homeValue?: number | null;
  /** The rate expected after the fixed period (optional): the example rate when left out. */
  newRatePct?: number | null;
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
  return { balance: b.balance as number, ratePct: Math.round((b.ratePct as number) * 100) / 100, fixedUntil: b.fixedUntil,
    homeValue: (b.homeValue as number | null | undefined) ?? null, newRatePct: b.newRatePct == null ? null : Math.round((b.newRatePct as number) * 100) / 100 };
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
}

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

/** A payment that looks like a mortgage: in the Mortgage category, or to a lender with mortgage in its name. */
export const looksLikeMortgage = (s: { direction: string; categoryId?: string | null; name?: string | null }) =>
  s.direction === 'out' && (!!s.categoryId && categoryById(s.categoryId)?.path === 'living.housing.mortgage' || /hypothe|mortgage/i.test(s.name ?? ''));

/** From when a pattern's amount changes, and to what: a mortgage whose fixed rate ends within the forecast. */
export interface AmountChange { from: Day; amount: number; note: string }
export function mortgageChange(f: MortgageFacts, payment: number, nextDue: Day, t: Day): AmountChange | null {
  const v = mortgageView(f, payment, nextDue, t);
  return v.newPayment === null ? null : { from: f.fixedUntil, amount: v.newPayment, note: `at ${pct(v.newRatePct)} after the fixed rate ends, an estimate` };
}

/** The changes per pattern, for the forecast. */
export async function amountChanges(c: Pick<Client, 'query'>, userId: string, t: Day): Promise<Map<string, AmountChange>> {
  const rows = (await c.query(
    `SELECT p.series_id, p.facts, s.amount_expected::float8 AS payment, s.next_expected AS next FROM financial_product p JOIN recurring_series s ON s.id = p.series_id
     WHERE p.user_id = $1 AND p.kind = 'mortgage' AND p.status = 'active' AND s.next_expected IS NOT NULL`, [userId])).rows;
  const out = new Map<string, AmountChange>();
  for (const r of rows) { const ch = mortgageChange(r.facts, r.payment, r.next, t); if (ch) out.set(r.series_id, ch); }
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
    const v = mortgageView(r.facts, r.payment, r.next, t);
    if (!stage || v.change === null) continue;
    // The pattern is the subject, so entering the facts again does not nudge a second time.
    subjects.push({ id: r.series_id, name: r.name, amount: v.newPayment!, date: r.facts.fixedUntil as Day, key: stage,
      vars: { new_rate: pct(v.newRatePct), new_payment: money0(v.newPayment!), change: `${v.change >= 0 ? '+' : '−'}${money0(Math.abs(v.change))}` } });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'mortgage_rate_ending', MORTGAGE_RATE_RULE);
  return evaluateRules(c, userId, t, 'mortgage_rate_ending', subjects);
}

/** The product behind a pattern as the app shows it, or what the app suggests it might be. */
export async function productFor(c: Pick<Client, 'query'>, userId: string, s: { id: string; direction: string; categoryId?: string | null; name?: string | null; amount: number; nextExpected: Day | null; cadence: string }, t: Day) {
  const p = (await c.query(`SELECT id, kind, status, facts, example, updated_at AS "updatedAt" FROM financial_product WHERE user_id = $1 AND series_id = $2`, [userId, s.id])).rows[0];
  const monthly = s.cadence === 'monthly' && !!s.nextExpected;
  const suggest = !p && monthly && looksLikeMortgage(s) ? 'mortgage' : null;
  const example = (suggest || p?.kind === 'mortgage') && monthly ? exampleMortgage(s.amount, t) : null;
  if (!p || p.status === 'dismissed') return { product: null, dismissed: p?.status === 'dismissed', suggest, example, exampleNewRate: EXAMPLE_NEW_RATE };
  const view = monthly ? mortgageView(p.facts, s.amount, s.nextExpected!, t) : null;
  return { product: { id: p.id, kind: p.kind, facts: p.facts, example: p.example, updatedAt: p.updatedAt, view }, dismissed: false, suggest: null, example, exampleNewRate: EXAMPLE_NEW_RATE };
}

/** Date markers for the outlook: the days a payment changes. */
export async function outlookEvents(c: Pick<Client, 'query'>, userId: string, t: Day, until: Day) {
  const names = new Map((await c.query(
    `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Mortgage') AS name FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id WHERE s.user_id = $1`, [userId])).rows.map((r) => [r.id, r.name]));
  const out: { date: Day; text: string; name: string; seriesId: string; change: number }[] = [];
  for (const [seriesId, ch] of await amountChanges(c, userId, t)) {
    if (ch.from > until) continue;
    const pay = (await c.query(`SELECT amount_expected::float8 AS a FROM recurring_series WHERE id = $1`, [seriesId])).rows[0].a;
    out.push({ date: ch.from, seriesId, change: ch.amount - pay, text: `Rate ends ${ch.amount >= pay ? '+' : '−'}${money0(Math.abs(ch.amount - pay))}/mo`, name: names.get(seriesId) ?? 'Mortgage' });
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
