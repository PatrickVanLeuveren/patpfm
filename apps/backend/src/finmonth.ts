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
import { addDays, addMonths, diffDays, monthStart, previousBankingDay, toDate, type Day } from './dates.js';
import { type Client } from './db.js';
import { msg, t } from './i18n.js';
import { language, locale } from './language.js';
import { ensureDefaultRules, evaluateRules, saveRule, type RuleInput } from './nudges.js';
import { loadPreferences } from './preferences.js';

export { bankHolidays, easter, isBankingDay, nextBankingDay, previousBankingDay } from './dates.js';

// ───────────── Income pattern ─────────────

export interface IncomeSeries {
  id: string;
  name: string;
  cadence: string;
  amount: number;
  dayOfMonth: number | null;
}
export interface IncomePattern {
  determinable: boolean;
  reason: 'one_monthly' | 'none' | 'not_monthly' | 'several';
  /** In the user's words. */
  description: string;
  main?: IncomeSeries;
}
/** How many times a month a recurring payment comes, on average. */
export const PER_MONTH: Record<string, number> = {
  weekly: 52 / 12,
  four_weekly: 13 / 12,
  monthly: 1,
  quarterly: 1 / 3,
  half_yearly: 1 / 6,
  yearly: 1 / 12,
};
const CADENCE: Record<string, string> = {
  weekly: msg('every week'),
  four_weekly: msg('every four weeks'),
  monthly: msg('every month'),
  quarterly: msg('every quarter'),
  half_yearly: msg('twice a year'),
  yearly: msg('once a year'),
};
/** A day of the month as it is said: the 24th, in Dutch "de 24e". */
export const ordinal = (n: number) =>
  language() === 'nl'
    ? `${n}e`
    : `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** Pure: can the financial month follow the income? Only with one clear income that arrives once a month. */
export function incomePattern(series: IncomeSeries[]): IncomePattern {
  // Small or rare incomes (a yearly refund, an allowance) do not decide the month.
  const regular = series
    .filter((s) => ['weekly', 'four_weekly', 'monthly'].includes(s.cadence))
    .map((s) => ({ ...s, perMonth: s.amount * PER_MONTH[s.cadence] }))
    .sort((a, b) => b.perMonth - a.perMonth);
  if (!regular.length) return { determinable: false, reason: 'none', description: t('no regular income was found') };
  const [main, second] = regular;
  if (second && second.perMonth >= main.perMonth * 0.5) {
    return {
      determinable: false,
      reason: 'several',
      main,
      description: t(
        'there are several incomes of similar size ({first} and {second}), so there is no single day your month starts',
        { first: main.name, second: second.name },
      ),
    };
  }
  if (main.cadence !== 'monthly')
    return {
      determinable: false,
      reason: 'not_monthly',
      main,
      description: t('{name} arrives {howOften}, so its day moves through the month', {
        name: main.name,
        howOften: t(CADENCE[main.cadence]),
      }),
    };
  return {
    determinable: true,
    reason: 'one_monthly',
    main,
    description: main.dayOfMonth
      ? t('{name} arrives every month, around the {day}', { name: main.name, day: ordinal(main.dayOfMonth) })
      : t('{name} arrives every month', { name: main.name }),
  };
}

// ───────────── Periods ─────────────

export type FinMode = 'income' | 'fixed_day' | 'calendar';
export interface FinMonth {
  start: Day;
  end: Day;
  label: string;
  current: boolean;
}

/** Pure: the first days of the financial months that touch [from, to], oldest first. */
export function periodStarts(
  o: { mode: FinMode; day: number; shift: boolean; incomeDates?: Day[]; nextIncome?: Day | null },
  from: Day,
  to: Day,
): Day[] {
  const out: Day[] = [];
  if (o.mode === 'income' && o.incomeDates?.length) {
    // One start per income; a correction or second part within two weeks belongs to the same month.
    const seen = [...o.incomeDates].sort().filter((d, i, a) => i === 0 || diffDays(d, a[i - 1]) > 14);
    let first = seen[0];
    while (first > from) {
      first = addMonths(first, -1);
      out.unshift(first);
    }
    out.push(...seen);
    let next =
      o.nextIncome && o.nextIncome > seen[seen.length - 1] ? o.nextIncome : addMonths(seen[seen.length - 1], 1);
    while (out[out.length - 1] <= to) {
      out.push(next);
      next = addMonths(next, 1);
    }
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
  out.forEach((d, i) => {
    if (d <= from) begin = i;
  });
  return out.slice(begin);
}

/** The name of the month a day is in, in the running language: January, januari. */
const monthName = (d: Day) => toDate(d).toLocaleDateString(locale(), { month: 'long', timeZone: 'UTC' });
/** Pure: periods from their start days. A period is named after the calendar month most of it falls in. */
export function buildMonths(starts: Day[], today: Day): FinMonth[] {
  return starts.slice(0, -1).map((start, i) => {
    const end = addDays(starts[i + 1], -1);
    return {
      start,
      end,
      label: monthName(addDays(start, Math.floor(diffDays(end, start) / 2))),
      current: start <= today && today <= end,
    };
  });
}

export async function loadIncomeSeries(c: Pick<Client, 'query'>, userId: string): Promise<IncomeSeries[]> {
  return (
    await c.query(
      `SELECT s.id, CASE WHEN m.id IS NULL OR m.id = '00000000-0000-0000-0000-000000000000' THEN coalesce(initcap(s.label), 'Income') ELSE m.display_name END AS name, s.cadence, s.amount_expected::float8 AS amount,
            (SELECT mode() WITHIN GROUP (ORDER BY extract(day FROM t.booking_date)::int) FROM transaction t WHERE t.recurring_series_id = s.id AND t.user_id = s.user_id) AS "dayOfMonth"
     FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id AND a.in_free_to_spend
     WHERE s.user_id = $1 AND s.direction = 'in' AND s.status = 'active' ORDER BY s.amount_expected DESC`,
      [userId],
    )
  ).rows.map((r) => ({ ...r, name: r.name === 'Income' ? t('Income') : r.name }));
}

export interface FinancialMonths {
  mode: FinMode;
  effectiveMode: FinMode;
  day: number;
  shift: boolean;
  pattern: IncomePattern;
  months: FinMonth[];
  current: FinMonth;
  previous: FinMonth | null;
}

/** The user's financial months, from `back` months ago up to and including the current one. */
export async function loadFinancialMonths(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
  back = 13,
): Promise<FinancialMonths> {
  const p = await loadPreferences(c, userId);
  const mode = p.financialMonth as FinMode,
    day = Number(p.financialMonthDay),
    shift = p.financialMonthShift === true;
  const pattern = incomePattern(await loadIncomeSeries(c, userId));
  // By income is only possible with one clear monthly income; otherwise the fixed day applies.
  const effectiveMode: FinMode = mode === 'income' && !pattern.determinable ? 'fixed_day' : mode;
  let incomeDates: Day[] = [],
    nextIncome: Day | null = null;
  if (effectiveMode === 'income') {
    incomeDates = (
      await c.query(
        `SELECT DISTINCT booking_date AS d FROM transaction WHERE user_id = $1 AND recurring_series_id = $2 AND amount > 0 ORDER BY 1`,
        [userId, pattern.main!.id],
      )
    ).rows.map((r) => r.d);
    nextIncome =
      (await c.query(`SELECT next_expected AS d FROM recurring_series WHERE id = $1`, [pattern.main!.id])).rows[0]?.d ??
      null;
  }
  const useMode: FinMode = effectiveMode === 'income' && !incomeDates.length ? 'fixed_day' : effectiveMode;
  const months = buildMonths(
    periodStarts({ mode: useMode, day, shift, incomeDates, nextIncome }, addMonths(today, -back), today),
    today,
  );
  const i = months.findIndex((m) => m.current);
  const current = months[i] ?? months[months.length - 1];
  return {
    mode,
    effectiveMode: useMode,
    day,
    shift,
    pattern,
    months: months.slice(0, months.indexOf(current) + 1),
    current,
    previous: months[months.indexOf(current) - 1] ?? null,
  };
}

/**
 * The first day of the next period: where free to spend looks until. By income (the default) that is the
 * day the next main income is expected; with a fixed day or the calendar month, the start of the next financial month.
 */
export async function periodEnd(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<Day> {
  const mode = (await c.query(`SELECT fin_month_mode AS m FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]
    ?.m;
  if (mode === 'fixed_day' || mode === 'calendar')
    return addDays((await loadFinancialMonths(c, userId, today, 1)).current.end, 1);
  const r = await c.query(
    `SELECT f.expected_date FROM forecast_item f JOIN recurring_series s ON s.id = f.recurring_series_id
     JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
     WHERE f.user_id = $1 AND f.status = 'expected' AND f.expected_date > $2 AND s.direction = 'in'
       AND s.amount_expected = (SELECT max(amount_expected) FROM recurring_series WHERE user_id = $1 AND direction = 'in' AND status = 'active')
     ORDER BY f.expected_date LIMIT 1`,
    [userId, today],
  );
  return r.rows[0]?.expected_date ?? addMonths(monthStart(today), 1);
}

// ───────────── Watching the income pattern ─────────────

export const PATTERN_RULE: RuleInput = {
  name: msg('Income pattern changed'),
  trigger: { type: 'event', event: 'income_pattern_changed' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: msg('Your income pattern changed 🗓️'), body: '{{what_changed}} {{advice}}' },
};
export const PATTERN_WIDGET = 'financial_month_review';

export interface Review {
  at: string;
  before: string;
  now: string;
  determinable: boolean;
  suggest: { financialMonth: FinMode; financialMonthDay?: number } | null;
  advice: string;
}

/**
 * Runs in every recalculation. Remembers whether the financial month can follow the income and, when
 * that flips, tells the rules and leaves a note for the widget with what changed and what to do about it.
 */
export async function trackIncomePattern(c: Client, userId: string, today: Day): Promise<boolean> {
  const p = incomePattern(await loadIncomeSeries(c, userId));
  const stored = (await c.query(`SELECT income_pattern AS p FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]
    ?.p as { determinable: boolean; description: string } | null;
  const now = { determinable: p.determinable, description: p.description };
  if (stored && stored.determinable === now.determinable) {
    if (stored.description !== now.description)
      await c.query(`UPDATE budget_settings SET income_pattern = $2 WHERE user_id = $1`, [userId, JSON.stringify(now)]);
    return false;
  }
  await c.query(`UPDATE budget_settings SET income_pattern = $2 WHERE user_id = $1`, [userId, JSON.stringify(now)]);
  if (!stored) return false; // the first look is not a change
  const prefs = await loadPreferences(c, userId);
  const mode = prefs.financialMonth as FinMode;
  const day = Math.min(28, p.main?.dayOfMonth ?? Number(prefs.financialMonthDay));
  const suggest: Review['suggest'] = p.determinable
    ? mode === 'income'
      ? null
      : { financialMonth: 'income' }
    : mode === 'income'
      ? { financialMonth: 'fixed_day', financialMonthDay: day }
      : null;
  const advice = p.determinable
    ? suggest
      ? t('Your financial month can now follow your income: it then starts the day your income arrives.')
      : t('Your financial month follows your income again.')
    : suggest
      ? t(
          'Your financial month can no longer follow your income. Until you choose, it starts on the {day}; pick the day that suits you under Preferences.',
          { day: ordinal(Number(prefs.financialMonthDay)) },
        )
      : t('Your financial month does not depend on it, so nothing changes.');
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const review: Review = {
    at: new Date().toISOString(),
    before: cap(stored.description) + '.',
    now: cap(p.description) + '.',
    determinable: p.determinable,
    suggest,
    advice,
  };
  await c.query(`UPDATE budget_settings SET fin_month_review = $2 WHERE user_id = $1`, [
    userId,
    JSON.stringify(review),
  ]);
  const has = (
    await c.query(`SELECT 1 FROM nudge_rule WHERE owner_user_id = $1 AND widget = $2 LIMIT 1`, [userId, PATTERN_WIDGET])
  ).rowCount;
  const added = (await c.query(`SELECT pattern_rule_added AS a FROM budget_settings WHERE user_id = $1`, [userId]))
    .rows[0]?.a;
  if (!has && !added) {
    await ensureDefaultRules(c, userId);
    const r = await saveRule(c, userId, null, PATTERN_RULE);
    await c.query(`UPDATE nudge_rule SET widget = $2 WHERE id = $1`, [r.id, PATTERN_WIDGET]);
    await c.query(`UPDATE budget_settings SET pattern_rule_added = true WHERE user_id = $1`, [userId]);
  }
  await evaluateRules(c, userId, today, 'income_pattern_changed', [
    {
      id: '5f1e7a50-0000-4000-8000-000000000001',
      name: t('Income pattern'),
      amount: 0,
      date: today,
      key: String(p.determinable),
      vars: {
        what_changed: t('Before: {before}. Now: {now}.', { before: stored.description, now: p.description }),
        advice,
        before: stored.description,
        now: p.description,
      },
    },
  ]);
  return true;
}

/** The widget that explains the change, while its rule is active and the note has not been dealt with. */
export async function patternWidget(c: Pick<Client, 'query'>, userId: string) {
  const row = (
    await c.query(
      `SELECT b.fin_month_review AS review, b.fin_month_mode AS mode, r.id, r.name FROM budget_settings b
     JOIN nudge_rule r ON r.owner_user_id = b.user_id AND r.widget = $2 AND r.status = 'active' WHERE b.user_id = $1`,
      [userId, PATTERN_WIDGET],
    )
  ).rows[0];
  const review = row?.review as Review | null;
  if (!review) return null;
  // Followed the suggestion already? Then there is nothing left to explain.
  if (review.suggest && review.suggest.financialMonth === row.mode) return null;
  return {
    key: PATTERN_WIDGET,
    ruleId: row.id,
    rule: t(row.name),
    title: t('Your income pattern changed 🗓️'),
    body: review.advice,
    threshold: null,
    data: review,
  };
}
