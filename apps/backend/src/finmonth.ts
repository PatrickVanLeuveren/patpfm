/**
 * The financial month: roughly from money in until the next money in.
 *
 * Three ways to set it (preference "Your financial month"):
 * - income:    it starts the day the main income arrives. Only possible with one clear monthly income.
 * - fixed_day: it starts on a day of the month the user picks (1 to 28). With "follow banking days" the
 *              start moves to the last banking day on or before it, the way a salary is paid early when
 *              the pay day falls in a weekend or on a bank holiday. That keeps an early salary in the
 *              month it is meant for.
 * - calendar:  the 1st.
 *
 * The app keeps an eye on the income pattern. When a financial month by income becomes possible, or
 * stops being possible, rules on "your income pattern changes" run and a widget explains what changed.
 */
import type { FastifyInstance } from 'fastify';
import { addDays, addMonths, diffDays, monthStart, toDate, today as todayIs, type Day } from './dates.js';
import { pool, tx, type Client } from './db.js';
import { ensureDefaultRules, evaluateRules, saveRule, type RuleInput } from './nudges.js';
import { changePreferences, loadPreferences } from './preferences.js';

// ───────────── Banking days (TARGET2: the days euro payments are not processed) ─────────────

/** Easter Sunday (Gregorian), by the anonymous algorithm. */
export function easter(year: number): Day {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
const holidayCache = new Map<number, Set<Day>>();
export function bankHolidays(year: number): Set<Day> {
  let s = holidayCache.get(year);
  if (!s) {
    const e = easter(year);
    s = new Set([`${year}-01-01`, addDays(e, -2), addDays(e, 1), `${year}-05-01`, `${year}-12-25`, `${year}-12-26`]);
    holidayCache.set(year, s);
  }
  return s;
}
export const isBankingDay = (d: Day) => { const w = toDate(d).getUTCDay(); return w !== 0 && w !== 6 && !bankHolidays(Number(d.slice(0, 4))).has(d); };
/** The banking day on or before a date: when a salary is paid if its day is not a banking day. */
export const previousBankingDay = (d: Day): Day => { let x = d; while (!isBankingDay(x)) x = addDays(x, -1); return x; };
/** The banking day on or after a date: when a collection happens if its day is not a banking day. */
export const nextBankingDay = (d: Day): Day => { let x = d; while (!isBankingDay(x)) x = addDays(x, 1); return x; };

// ───────────── Income pattern ─────────────

export interface IncomeSeries { id: string; name: string; cadence: string; amount: number; dayOfMonth: number | null }
export interface IncomePattern {
  determinable: boolean;
  reason: 'one_monthly' | 'none' | 'not_monthly' | 'several';
  /** In the user's words. */
  description: string;
  main?: IncomeSeries;
}
const PER_MONTH: Record<string, number> = { weekly: 52 / 12, four_weekly: 13 / 12, monthly: 1, quarterly: 1 / 3, half_yearly: 1 / 6, yearly: 1 / 12 };
const CADENCE: Record<string, string> = { weekly: 'every week', four_weekly: 'every four weeks', monthly: 'every month', quarterly: 'every quarter', half_yearly: 'twice a year', yearly: 'once a year' };
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** Pure: can the financial month follow the income? Only with one clear income that arrives once a month. */
export function incomePattern(series: IncomeSeries[]): IncomePattern {
  // Small or rare incomes (a yearly refund, an allowance) do not decide the month.
  const regular = series.filter((s) => ['weekly', 'four_weekly', 'monthly'].includes(s.cadence)).map((s) => ({ ...s, perMonth: s.amount * PER_MONTH[s.cadence] })).sort((a, b) => b.perMonth - a.perMonth);
  if (!regular.length) return { determinable: false, reason: 'none', description: 'no regular income was found' };
  const [main, second] = regular;
  if (second && second.perMonth >= main.perMonth * 0.5) {
    return { determinable: false, reason: 'several', main, description: `there are several incomes of similar size (${main.name} and ${second.name}), so there is no single day your month starts` };
  }
  if (main.cadence !== 'monthly') return { determinable: false, reason: 'not_monthly', main, description: `${main.name} arrives ${CADENCE[main.cadence]}, so its day moves through the month` };
  return { determinable: true, reason: 'one_monthly', main, description: `${main.name} arrives every month${main.dayOfMonth ? `, around the ${ordinal(main.dayOfMonth)}` : ''}` };
}

// ───────────── Periods ─────────────

export type FinMode = 'income' | 'fixed_day' | 'calendar';
export interface FinMonth { start: Day; end: Day; label: string; current: boolean }

/** Pure: the first days of the financial months that touch [from, to], oldest first. */
export function periodStarts(o: { mode: FinMode; day: number; shift: boolean; incomeDates?: Day[]; nextIncome?: Day | null }, from: Day, to: Day): Day[] {
  const out: Day[] = [];
  if (o.mode === 'income' && o.incomeDates?.length) {
    // One start per income; a correction or second part within two weeks belongs to the same month.
    const seen = [...o.incomeDates].sort().filter((d, i, a) => i === 0 || diffDays(d, a[i - 1]) > 14);
    let first = seen[0];
    while (first > from) { first = addMonths(first, -1); out.unshift(first); }
    out.push(...seen);
    let next = o.nextIncome && o.nextIncome > seen[seen.length - 1] ? o.nextIncome : addMonths(seen[seen.length - 1], 1);
    while (out[out.length - 1] <= to) { out.push(next); next = addMonths(next, 1); }
  } else {
    const day = o.mode === 'calendar' ? 1 : o.day;
    for (let m = addMonths(monthStart(from), -1); ; m = addMonths(m, 1)) {
      const d = `${m.slice(0, 8)}${String(day).padStart(2, '0')}`;
      out.push(o.mode === 'fixed_day' && o.shift ? previousBankingDay(d) : d);
      if (out[out.length - 1] > to) break;
    }
  }
  // Keep the last start on or before `from`, and one start after `to` to close the last period.
  let begin = 0;
  out.forEach((d, i) => { if (d <= from) begin = i; });
  return out.slice(begin);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Pure: periods from their start days. A period is named after the calendar month most of it falls in. */
export function buildMonths(starts: Day[], today: Day): FinMonth[] {
  return starts.slice(0, -1).map((start, i) => {
    const end = addDays(starts[i + 1], -1);
    return { start, end, label: MONTHS[toDate(addDays(start, Math.floor(diffDays(end, start) / 2))).getUTCMonth()], current: start <= today && today <= end };
  });
}

export async function loadIncomeSeries(c: Pick<Client, 'query'>, userId: string): Promise<IncomeSeries[]> {
  return (await c.query(
    `SELECT s.id, CASE WHEN m.id IS NULL OR m.id = '00000000-0000-0000-0000-000000000000' THEN coalesce(initcap(s.label), 'Income') ELSE m.display_name END AS name, s.cadence, s.amount_expected::float8 AS amount,
            (SELECT mode() WITHIN GROUP (ORDER BY extract(day FROM t.booking_date)::int) FROM transaction t WHERE t.recurring_series_id = s.id AND t.user_id = s.user_id) AS "dayOfMonth"
     FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id AND a.in_free_to_spend
     WHERE s.user_id = $1 AND s.direction = 'in' AND s.status = 'active' ORDER BY s.amount_expected DESC`, [userId])).rows;
}

export interface FinancialMonths { mode: FinMode; effectiveMode: FinMode; day: number; shift: boolean; pattern: IncomePattern; months: FinMonth[]; current: FinMonth; previous: FinMonth | null }

/** The user's financial months, from `back` months ago up to and including the current one. */
export async function loadFinancialMonths(c: Pick<Client, 'query'>, userId: string, today: Day, back = 13): Promise<FinancialMonths> {
  const p = await loadPreferences(c, userId);
  const mode = p.financialMonth as FinMode, day = Number(p.financialMonthDay), shift = p.financialMonthShift === true;
  const pattern = incomePattern(await loadIncomeSeries(c, userId));
  // By income is only possible with one clear monthly income; otherwise the fixed day applies.
  const effectiveMode: FinMode = mode === 'income' && !pattern.determinable ? 'fixed_day' : mode;
  let incomeDates: Day[] = [], nextIncome: Day | null = null;
  if (effectiveMode === 'income') {
    incomeDates = (await c.query(`SELECT DISTINCT booking_date AS d FROM transaction WHERE user_id = $1 AND recurring_series_id = $2 AND amount > 0 ORDER BY 1`, [userId, pattern.main!.id])).rows.map((r) => r.d);
    nextIncome = (await c.query(`SELECT next_expected AS d FROM recurring_series WHERE id = $1`, [pattern.main!.id])).rows[0]?.d ?? null;
  }
  const useMode: FinMode = effectiveMode === 'income' && !incomeDates.length ? 'fixed_day' : effectiveMode;
  const months = buildMonths(periodStarts({ mode: useMode, day, shift, incomeDates, nextIncome }, addMonths(today, -back), today), today);
  const i = months.findIndex((m) => m.current);
  const current = months[i] ?? months[months.length - 1];
  return { mode, effectiveMode: useMode, day, shift, pattern, months: months.slice(0, months.indexOf(current) + 1), current, previous: months[months.indexOf(current) - 1] ?? null };
}

// ───────────── Watching the income pattern ─────────────

export const PATTERN_RULE: RuleInput = {
  name: 'Income pattern changed', trigger: { type: 'event', event: 'income_pattern_changed' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: 'Your income pattern changed 🗓️', body: '{{what_changed}} {{advice}}' },
};
export const PATTERN_WIDGET = 'financial_month_review';

interface Review { at: string; before: string; now: string; determinable: boolean; suggest: { financialMonth: FinMode; financialMonthDay?: number } | null; advice: string }

/**
 * Runs in every recalculation. Remembers whether the financial month can follow the income and, when
 * that flips, tells the rules and leaves a note for the widget with what changed and what to do about it.
 */
export async function trackIncomePattern(c: Client, userId: string, today: Day): Promise<boolean> {
  const p = incomePattern(await loadIncomeSeries(c, userId));
  const stored = (await c.query(`SELECT income_pattern AS p FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.p as { determinable: boolean; description: string } | null;
  const now = { determinable: p.determinable, description: p.description };
  if (stored && stored.determinable === now.determinable) {
    if (stored.description !== now.description) await c.query(`UPDATE budget_settings SET income_pattern = $2 WHERE user_id = $1`, [userId, JSON.stringify(now)]);
    return false;
  }
  await c.query(`UPDATE budget_settings SET income_pattern = $2 WHERE user_id = $1`, [userId, JSON.stringify(now)]);
  if (!stored) return false; // the first look is not a change
  const prefs = await loadPreferences(c, userId);
  const mode = prefs.financialMonth as FinMode;
  const day = Math.min(28, p.main?.dayOfMonth ?? Number(prefs.financialMonthDay));
  const suggest: Review['suggest'] = p.determinable ? (mode === 'income' ? null : { financialMonth: 'income' }) : mode === 'income' ? { financialMonth: 'fixed_day', financialMonthDay: day } : null;
  const advice = p.determinable
    ? (suggest ? 'Your financial month can now follow your income: it then starts the day your income arrives.' : 'Your financial month follows your income again.')
    : (suggest ? `Your financial month can no longer follow your income. Until you choose, it starts on the ${ordinal(Number(prefs.financialMonthDay))}; pick the day that suits you under Preferences.` : 'Your financial month does not depend on it, so nothing changes.');
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const review: Review = { at: new Date().toISOString(), before: cap(stored.description) + '.', now: cap(p.description) + '.', determinable: p.determinable, suggest, advice };
  await c.query(`UPDATE budget_settings SET fin_month_review = $2 WHERE user_id = $1`, [userId, JSON.stringify(review)]);
  const has = (await c.query(`SELECT 1 FROM nudge_rule WHERE owner_user_id = $1 AND widget = $2 LIMIT 1`, [userId, PATTERN_WIDGET])).rowCount;
  const added = (await c.query(`SELECT pattern_rule_added AS a FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.a;
  if (!has && !added) {
    await ensureDefaultRules(c, userId);
    const r = await saveRule(c, userId, null, PATTERN_RULE);
    await c.query(`UPDATE nudge_rule SET widget = $2 WHERE id = $1`, [r.id, PATTERN_WIDGET]);
    await c.query(`UPDATE budget_settings SET pattern_rule_added = true WHERE user_id = $1`, [userId]);
  }
  await evaluateRules(c, userId, today, 'income_pattern_changed', [{
    id: '5f1e7a50-0000-4000-8000-000000000001', name: 'Income pattern', amount: 0, date: today, key: String(p.determinable),
    vars: { what_changed: `Before: ${stored.description}. Now: ${p.description}.`, advice, before: stored.description, now: p.description },
  }]);
  return true;
}

/** The widget that explains the change, while its rule is active and the note has not been dealt with. */
export async function patternWidget(c: Pick<Client, 'query'>, userId: string) {
  const row = (await c.query(
    `SELECT b.fin_month_review AS review, b.fin_month_mode AS mode, r.id, r.name FROM budget_settings b
     JOIN nudge_rule r ON r.owner_user_id = b.user_id AND r.widget = $2 AND r.status = 'active' WHERE b.user_id = $1`, [userId, PATTERN_WIDGET])).rows[0];
  const review = row?.review as Review | null;
  if (!review) return null;
  // Followed the suggestion already? Then there is nothing left to explain.
  if (review.suggest && review.suggest.financialMonth === row.mode) return null;
  return { key: PATTERN_WIDGET, ruleId: row.id, rule: row.name, title: 'Your income pattern changed 🗓️', body: review.advice, threshold: null, data: review };
}

export async function financialMonthRoutes(api: FastifyInstance) {
  /** The financial months with what was spent and received in each. `?months=` how far back (default 12). */
  api.get('/api/financial-months', async (req) => {
    const today = todayIs();
    const back = Math.min(36, Math.max(1, Number((req.query as { months?: string }).months) || 12));
    const f = await loadFinancialMonths(pool, req.userId, today, back);
    const sums = (await pool.query(
      `SELECT s.day, s.direction, sum(s.amount_sum)::float8 AS amount FROM spend_daily s JOIN category k ON k.id = s.category_id
       WHERE s.user_id = $1 AND s.day >= $2 AND k.kind <> 'transfer' GROUP BY 1, 2`, [req.userId, f.months[0].start])).rows;
    const months = f.months.map((m) => {
      const inside = sums.filter((r) => r.day >= m.start && r.day <= m.end);
      const total = (dir: string) => inside.filter((r) => r.direction === dir).reduce((t, r) => t + r.amount, 0);
      return { ...m, days: diffDays(m.end, m.start) + 1, spent: total('out'), income: total('in') };
    });
    return { today, mode: f.mode, effectiveMode: f.effectiveMode, day: f.day, shift: f.shift,
      pattern: { determinable: f.pattern.determinable, description: f.pattern.description }, months,
      // By income was asked for but is not possible now: say why the fixed day is used.
      fallback: f.mode === 'income' && f.effectiveMode !== 'income' ? `Your financial month cannot follow your income now: ${f.pattern.description}. It starts on the ${ordinal(f.day)} instead.` : null };
  });

  /** Answers the note about a changed income pattern: `apply` takes over the suggestion, `dismiss` only hides it. */
  api.post('/api/financial-months/review', async (req, reply) => {
    const action = (req.body as { action?: string } | null)?.action;
    if (action !== 'apply' && action !== 'dismiss') return reply.code(400).send({ error: 'Choose apply or dismiss' });
    return tx(async (c) => {
      const review = (await c.query(`SELECT fin_month_review AS r FROM budget_settings WHERE user_id = $1 FOR UPDATE`, [req.userId])).rows[0]?.r as Review | null;
      if (!review) return reply.code(404).send({ error: 'There is nothing to answer' });
      if (action === 'apply' && review.suggest) {
        const r = await changePreferences(c, req.userId, review.suggest, todayIs());
        if ('error' in r) return reply.code(400).send(r);
      }
      await c.query(`UPDATE budget_settings SET fin_month_review = NULL WHERE user_id = $1`, [req.userId]);
      return { ok: true };
    });
  });
}
