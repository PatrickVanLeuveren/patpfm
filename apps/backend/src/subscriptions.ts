/**
 * Subscriptions and windfalls.
 *
 * Subscriptions: the repeating payments for services (streaming, gym, phone, internet), what they
 * cost per month and per year, and a nudge when one of them raises its price.
 *
 * Windfall: an incoming amount that is clearly more than everyday money and not one of the
 * regular incomes. A nudge and a widget offer to set a part of it aside before it blends in.
 */
import type { FastifyInstance } from 'fastify';
import { addDays, today as todayIs, type Day } from './dates.js';
import { pool, type Client } from './db.js';
import { ensureDefaultRules, evaluateRules, render, saveRule, type RuleInput } from './nudges.js';
import { categoryById, categoryIcon, categoryLabel } from './reference.js';

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const PER_YEAR: Record<string, number> = { weekly: 52, biweekly: 26, four_weekly: 13, monthly: 12, quarterly: 4, half_yearly: 2, yearly: 1 };
/** Categories that count as a subscription even though they are not under Leisure. */
const ALSO = ['living.phone', 'living.housing.internet_tv', 'leisure.subscriptions'];

export interface PriceChange { from: number; to: number; pct: number; date: Day }
/**
 * A price rise: the latest payment is higher than the price of the two payments before it.
 * Those two must be the same (within 2%), so a bill that varies anyway, such as energy by use, is
 * not reported. The rise must be more than 2% and at least 50 cents.
 */
export function priceChange(payments: { date: Day; amount: number }[]): PriceChange | null {
  if (payments.length < 3) return null;
  const [a, b, last] = payments.slice(-3).map((p) => Math.abs(p.amount));
  if (!(b > 0) || Math.abs(a - b) / b > 0.02) return null;
  if (last - b < 50 || last <= b * 1.02) return null;
  return { from: b, to: last, pct: Math.round(((last - b) / b) * 1000) / 10, date: payments[payments.length - 1].date };
}

/** More than everyday money: at least €200 and at least a fifth of the main income. */
export const isWindfall = (amount: number, mainIncome: number) => amount >= Math.max(20_000, Math.round(mainIncome * 0.2));

export const PRICE_RULE: RuleInput = {
  name: 'A subscription raised its price', trigger: { type: 'event', event: 'price_increased' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: '{{name}} now costs {{amount}} 📈', body: 'It was {{old}}: {{increase}} more each time, {{per_year}} more a year. Still worth it? Recurring shows all your subscriptions.' },
};
export const WINDFALL_RULE: RuleInput = {
  name: 'Extra money came in', trigger: { type: 'event', event: 'windfall_received' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: '{{amount}} extra came in 🎁', body: 'From {{name}}. {{share}} of it would be {{part}}: moved to savings now, it does not blend into everyday spending.' },
};

/** Adds a rule the first time its event happens; a rule the user removed stays away. */
export async function ensureRule(c: Client, userId: string, key: string, rule: RuleInput) {
  const added = ((await c.query(`SELECT rules_added FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.rules_added ?? []) as string[];
  if (added.includes(key)) return;
  await ensureDefaultRules(c, userId);
  await saveRule(c, userId, null, rule);
  await c.query(`UPDATE budget_settings SET rules_added = array_append(rules_added, $2) WHERE user_id = $1`, [userId, key]);
}

export interface Subscription { id: string; name: string; icon: string; category: string; cadence: string; amount: number; perMonth: number; perYear: number; since: Day; lastPaid: Day; nextExpected: Day | null; payments: number; price: PriceChange | null }
export async function loadSubscriptions(c: Pick<Client, 'query'>, userId: string): Promise<Subscription[]> {
  const rows = (await c.query(
    `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Subscription') AS name, s.type, s.cadence, s.amount_expected::float8 AS amount, s.category_id AS "categoryId",
            s.next_expected AS "nextExpected",
            (SELECT coalesce(json_agg(json_build_object('date', t.booking_date, 'amount', t.amount::float8) ORDER BY t.booking_date), '[]'::json)
               FROM transaction t WHERE t.user_id = s.user_id AND t.recurring_series_id = s.id AND t.status = 'booked') AS payments
     FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id
     WHERE s.user_id = $1 AND s.status = 'active' AND s.direction = 'out' AND NOT s.manual`, [userId])).rows;
  // A holiday that comes back every year repeats, but it is not a subscription.
  return rows.filter((r) => { const path = categoryById(r.categoryId)?.path ?? ''; return !path.startsWith('leisure.holidays') && (r.type === 'subscription' || ALSO.some((p) => path === p || path.startsWith(`${p}.`))); })
    .filter((r) => r.payments.length > 0)
    .map((r) => {
      // After a price rise the new price is what it costs from now on.
      const price = priceChange(r.payments), amount = price ? price.to : Math.abs(r.amount);
      const perYear = Math.round(amount * (PER_YEAR[r.cadence] ?? 12));
      return { id: r.id, name: r.name, icon: categoryIcon(r.categoryId), category: categoryLabel(r.categoryId), cadence: r.cadence, amount, perMonth: Math.round(perYear / 12), perYear,
        since: r.payments[0].date, lastPaid: r.payments[r.payments.length - 1].date, nextExpected: r.nextExpected, payments: r.payments.length, price };
    }).sort((a, b) => b.perYear - a.perYear);
}

/** Nudges once for every subscription whose latest payment, in the last ten days, was a price rise. */
export async function trackPrices(c: Client, userId: string, today: Day): Promise<number> {
  const risen = (await loadSubscriptions(c, userId)).filter((s) => s.price && s.price.date >= addDays(today, -10));
  if (!risen.length) return 0;
  await ensureRule(c, userId, 'price_increased', PRICE_RULE);
  return evaluateRules(c, userId, today, 'price_increased', risen.map((s) => ({
    id: s.id, name: s.name, amount: s.price!.to, date: s.price!.date,
    vars: { old: eur.format(s.price!.from / 100), increase: eur.format((s.price!.to - s.price!.from) / 100), per_year: eur.format(((s.price!.to - s.price!.from) * (PER_YEAR[s.cadence] ?? 12)) / 100), percent: `${s.price!.pct}%` },
  })));
}

const windfallShare = async (c: Pick<Client, 'query'>, userId: string) => Number((await c.query(`SELECT windfall_share AS s FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.s ?? 50);

/** Nudges once for every incoming amount of the last three days that is a windfall. */
export async function trackWindfall(c: Client, userId: string, today: Day): Promise<number> {
  const main = Number((await c.query(`SELECT coalesce(max(amount_expected), 0)::float8 AS v FROM recurring_series WHERE user_id = $1 AND direction = 'in' AND status = 'active'`, [userId])).rows[0].v);
  const rows = (await c.query(
    `SELECT t.id, t.amount::float8 AS amount, t.booking_date AS date, coalesce(nullif(m.display_name, 'Unknown'), t.counterparty_name, 'someone') AS name
     FROM transaction t JOIN category k ON k.id = t.category_id LEFT JOIN merchant m ON m.id = t.merchant_id
     WHERE t.user_id = $1 AND t.status = 'booked' AND t.amount > 0 AND t.booking_date >= $2 AND t.recurring_series_id IS NULL AND NOT t.is_internal_transfer AND k.kind <> 'transfer'`,
    [userId, addDays(today, -3)])).rows.filter((r) => isWindfall(r.amount, main));
  if (!rows.length) return 0;
  await ensureRule(c, userId, 'windfall_received', WINDFALL_RULE);
  const share = await windfallShare(c, userId);
  return evaluateRules(c, userId, today, 'windfall_received', rows.map((r) => ({
    id: r.id, name: r.name, amount: r.amount, date: r.date, vars: { share: `${share}%`, part: eur.format(Math.round((r.amount * share) / 100) / 100) },
  })));
}

/** The latest windfall of the last seven days that was nudged about and not answered yet. */
export async function windfallOffer(c: Pick<Client, 'query'>, userId: string) {
  const r = (await c.query(
    `SELECT n.subject_ref AS "txId", n.title, n.body, v.message AS message, r.id AS "ruleId", r.name AS rule, t.amount::float8 AS amount, t.booking_date AS date,
            coalesce(nullif(m.display_name, 'Unknown'), t.counterparty_name, 'someone') AS name
     FROM nudge n JOIN nudge_rule r ON r.id = n.rule_id AND r.status = 'active'
     JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version AND v.trigger_event = 'windfall_received'
     JOIN transaction t ON t.id = n.subject_ref AND t.user_id = n.user_id LEFT JOIN merchant m ON m.id = t.merchant_id
     WHERE n.user_id = $1 AND n.created_at > now() - interval '7 days'
       AND NOT EXISTS (SELECT 1 FROM measure_action a WHERE a.user_id = n.user_id AND a.key = 'windfall' AND a.period = n.subject_ref::text)
     ORDER BY n.created_at DESC LIMIT 1`, [userId])).rows[0];
  if (!r) return null;
  const share = await windfallShare(c, userId);
  const move = Math.round((r.amount * share) / 100);
  // The nudge was written with the share of that moment; the offer follows the share as it is now.
  const vars: Record<string, string> = { name: r.name, amount: eur.format(r.amount / 100), share: `${share}%`, part: eur.format(move / 100),
    date: new Date(`${r.date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) };
  const now = (text: unknown, sent: string) => (typeof text === 'string' && [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].every((m) => m[1] in vars) ? render(text, vars).trim() : sent);
  const { message, ...rest } = r;
  return { ...rest, title: now(message?.en?.title, r.title), body: now(message?.en?.body, r.body), share, move } as { txId: string; title: string; body: string; ruleId: string; rule: string; amount: number; date: Day; name: string; share: number; move: number };
}

export async function subscriptionRoutes(api: FastifyInstance) {
  api.get('/api/subscriptions', async (req) => {
    const subscriptions = await loadSubscriptions(pool, req.userId);
    const income = Number((await pool.query(`SELECT coalesce(sum(s.amount_sum), 0)::float8 AS v FROM spend_daily s JOIN category k ON k.id = s.category_id
      WHERE s.user_id = $1 AND s.direction = 'in' AND k.kind <> 'transfer' AND s.day BETWEEN $2 AND $3`, [req.userId, addDays(todayIs(), -90), addDays(todayIs(), -1)])).rows[0].v) / 3;
    const perMonth = subscriptions.reduce((t, s) => t + s.perMonth, 0);
    return { subscriptions, perMonth, perYear: subscriptions.reduce((t, s) => t + s.perYear, 0), shareOfIncome: income > 0 ? Math.round((perMonth / income) * 1000) / 10 : null,
      risen: subscriptions.filter((s) => s.price).length };
  });
}
