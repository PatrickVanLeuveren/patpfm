import type { Client } from './db.js';
import { addDays, addMonths, diffDays, median, monthStart, type Day } from './dates.js';
import { applyDayRule, nextDate, type Cadence, type DayRule } from './recurring.js';
import { stat } from './runlog.js';
import { amountChanges, type AmountChange } from './products.js';

export const HORIZON_DAYS = 92;

export interface ForecastItem {
  id?: string;
  seriesId: string;
  accountId: string;
  date: Day;
  /** The date it is meant for, when that differs because it is not a banking day. */
  nominal?: Day | null;
  amount: number; // signed: negative = payment
  min: number;
  max: number;
  certainty: number;
  status: 'expected' | 'missed';
  /** Why the amount differs from the pattern, such as a new mortgage rate. */
  note?: string | null;
}

export interface SeriesForForecast {
  id: string;
  accountId: string;
  cadence: Cadence;
  direction: 'in' | 'out';
  amountExpected: number;
  amountMin: number;
  amountMax: number;
  nextExpected: Day;
  confidence: number;
  dayRule?: DayRule;
  nextNominal?: Day | null;
}

/**
 * Projects a series forward. Dates that passed without a payment stay 'expected' during the
 * grace period and become 'missed' after it, so they stop counting towards the outlook.
 */
export function projectSeries(
  s: SeriesForForecast,
  today: Day,
  graceDays: number,
  horizon = HORIZON_DAYS,
): ForecastItem[] {
  const out: ForecastItem[] = [];
  const end = addDays(today, horizon);
  const sign = s.direction === 'out' ? -1 : 1;
  const dom = ['weekly', 'four_weekly'].includes(s.cadence) ? undefined : Number(s.nextExpected.slice(8));
  // With a fixed day that moves around banking days, step through the days it is meant for.
  const rule = s.nextNominal ? (s.dayRule ?? 'none') : 'none';
  const nomDay = s.nextNominal ? Number(s.nextNominal.slice(8)) : dom;
  for (let n = s.nextNominal ?? s.nextExpected, i = 0; i < 60; n = nextDate(n, s.cadence, nomDay), i++) {
    const d = applyDayRule(n, rule);
    if (d > end) break;
    out.push({
      seriesId: s.id,
      accountId: s.accountId,
      date: d,
      nominal: d === n ? null : n,
      amount: sign * s.amountExpected,
      min: s.amountMin,
      max: s.amountMax,
      certainty: s.confidence,
      status: diffDays(today, d) > graceDays ? 'missed' : 'expected',
    });
  }
  return out;
}

/**
 * Payments from the day an amount changes (a fixed mortgage rate ending, savings paying off the loan)
 * at the new amount, which is an estimate. A payment that drops to nothing is left out.
 */
export function applyChange(items: ForecastItem[], changes: AmountChange[] | undefined): ForecastItem[] {
  if (!changes?.length) return items;
  const sorted = [...changes].sort((a, b) => a.from.localeCompare(b.from));
  return items.flatMap((i) => {
    const ch = sorted.filter((c) => c.from <= i.date).pop();
    if (!ch) return [i];
    if (ch.amount === 0) return [];
    return [
      {
        ...i,
        amount: Math.sign(i.amount) * ch.amount,
        min: ch.amount,
        max: ch.amount,
        certainty: Math.min(i.certainty, 0.5),
        note: ch.note,
      },
    ];
  });
}

/** Nothing after the last payment of a pattern (an end date from the user or from the bank's payment order). */
export const untilEnd = <T extends { date: Day }>(items: T[], endDate: Day | null | undefined): T[] =>
  endDate ? items.filter((i) => i.date <= endDate) : items;

/** Which spending, how many full months back, and worked out how: the settings of *Usual spending per day*. */
export interface SpendingWindow {
  months: number;
  measure: 'median' | 'average';
  spending: 'day_to_day' | 'fixed' | 'all' | 'essential' | 'non_essential';
}
/** Free to spend: day-to-day spending without fixed costs, in a typical month of the last six. */
export const DAY_TO_DAY: SpendingWindow = { months: 6, measure: 'median', spending: 'day_to_day' };

/**
 * Spending per day from months: the median of the daily averages (a typical month, so one expensive
 * month does not count heavily), or the average over all their days.
 */
export function dayToDayFromMonths(
  months: { total: number; days: number }[],
  measure: SpendingWindow['measure'] = 'median',
): number {
  if (measure === 'average') {
    const days = months.reduce((s, m) => s + m.days, 0);
    return days ? Math.round(months.reduce((s, m) => s + m.total, 0) / days) : 0;
  }
  return Math.round(median(months.map((m) => m.total / m.days)));
}

/**
 * The categories of fixed costs: housing, phone, insurance, childcare, car insurance and road tax,
 * subscriptions, loans and taxes. A payment in one of them, or to a merchant marked as a subscription,
 * is a fixed cost even before it belongs to a pattern: patterns are only found after a few payments
 * (three for a monthly one), so without this the rent, mortgage or loan of someone with a month or two
 * of bank data would count as everyday spending.
 */
export const FIXED_COST_CATEGORIES = [
  'living.housing',
  'living.phone',
  'living.health.insurance',
  'living.children.childcare',
  'transport.car.insurance',
  'transport.car.road_tax',
  'leisure.subscriptions',
  'finance',
];
const FIXED_COST = `(coalesce(k.path <@ ARRAY[${FIXED_COST_CATEGORIES.map((p) => `'${p}'`).join(', ')}]::ltree[], false) OR coalesce(m.is_subscription, false))`;

/**
 * The condition on a payment for each kind of spending: whether it is a fixed cost (it belongs to a
 * pattern, its category is one of the fixed costs or its merchant a subscription), or its category is
 * essential.
 */
const SPENDING_WHERE: Record<SpendingWindow['spending'], string> = {
  day_to_day: `s.id IS NULL AND NOT ${FIXED_COST}`,
  fixed: `(s.id IS NOT NULL OR ${FIXED_COST})`,
  all: 'true',
  essential: 'k.is_essential',
  non_essential: 'NOT coalesce(k.is_essential, false)',
};

/**
 * Spending per month for the last full months: by default day-to-day spending, everything that is not
 * a fixed cost (a recurring payment, a payment in a category of fixed costs or to a subscription) or a
 * transfer between own accounts, on the accounts in free to spend.
 *
 * A month counts when the bank data of those accounts covers at least nine tenths of it, as for the
 * periods of the other blocks: the month the data starts in is left out when it starts later than
 * that (`partial`), so a few days of spending are never spread over a whole month. A month that
 * counts although the data starts a few days in is divided by the days it covers. Months without
 * any spending are left out as well.
 */
export async function dayToDayMonths(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
  w: Pick<SpendingWindow, 'months' | 'spending'> = DAY_TO_DAY,
): Promise<{ month: Day; days: number; total: number; perDay: number; used: boolean; partial: boolean }[]> {
  const from = addMonths(monthStart(today), -w.months);
  const { rows } = await c.query(
    `SELECT m::date::text AS month, extract(day FROM m + interval '1 month' - interval '1 day')::int AS days,
            coalesce((SELECT sum(-t.amount - t.shared_out) FROM transaction t
                      JOIN account a ON a.id = t.account_id AND a.in_free_to_spend
                      LEFT JOIN recurring_series s ON s.id = t.recurring_series_id AND s.status IN ('active','ended','paused')
                      LEFT JOIN category k ON k.id = t.category_id
                      LEFT JOIN merchant m ON m.id = t.merchant_id
                      WHERE t.user_id = $1 AND t.amount < 0 AND NOT t.is_internal_transfer AND ${SPENDING_WHERE[w.spending]}
                        AND t.booking_date >= m AND t.booking_date < m + interval '1 month'), 0)::float8 AS total,
            (SELECT min(t.booking_date)::text FROM transaction t JOIN account a ON a.id = t.account_id AND a.in_free_to_spend
             WHERE t.user_id = $1) AS start
     FROM generate_series($2::date, $3::date - interval '1 month', interval '1 month') m`,
    [userId, from, monthStart(today)],
  );
  return rows.map((r) => {
    const month = r.month as Day,
      start = r.start as Day | null;
    // The days of the month the bank data covers.
    const covered = !start || start <= month ? r.days : Math.max(0, r.days - diffDays(start, month));
    const partial = covered > 0 && covered * 10 < r.days * 9;
    const used = r.total > 0 && !partial;
    return { month, days: covered, total: r.total, perDay: used ? Math.round(r.total / covered) : 0, used, partial };
  });
}

export async function dayToDayPerDay(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
  w: SpendingWindow = DAY_TO_DAY,
): Promise<number> {
  return dayToDayFromMonths(
    (await dayToDayMonths(c, userId, today, w)).filter((m) => m.used),
    w.measure,
  );
}

/** Rebuilds the open forecast items from the active recurring series. Returns newly missed items. */
export async function refreshForecast(c: Client, userId: string, today: Day, graceDays: number) {
  const before = await c.query(
    `SELECT recurring_series_id, expected_date FROM forecast_item WHERE user_id = $1 AND status = 'missed'`,
    [userId],
  );
  const known = new Set(before.rows.map((r) => `${r.recurring_series_id}|${r.expected_date}`));
  await c.query(`DELETE FROM forecast_item WHERE user_id = $1 AND source = 'recurring'`, [userId]);
  // One-off items the user planned drop out once their date is more than the grace period ago.
  await c.query(
    `DELETE FROM forecast_item WHERE user_id = $1 AND source = 'one_off' AND expected_date < $2::date - $3::int`,
    [userId, today, graceDays],
  );
  const { rows } = await c.query(
    `SELECT id, account_id, cadence, direction, amount_expected, amount_min, amount_max, next_expected, confidence, category_id, currency, day_rule, next_nominal, end_date
     FROM recurring_series WHERE user_id = $1 AND status = 'active' AND next_expected IS NOT NULL`,
    [userId],
  );
  stat('activePatterns', rows.length);
  const changes = await amountChanges(c, userId, today);
  const newlyMissed: { seriesId: string; date: Day; amount: number }[] = [];
  for (const r of rows) {
    const items = untilEnd(
      applyChange(
        projectSeries(
          {
            id: r.id,
            accountId: r.account_id,
            cadence: r.cadence,
            direction: r.direction,
            amountExpected: r.amount_expected,
            amountMin: r.amount_min,
            amountMax: r.amount_max,
            nextExpected: r.next_expected,
            confidence: r.confidence,
            dayRule: r.day_rule,
            nextNominal: r.next_nominal,
          },
          today,
          graceDays,
        ),
        changes.get(r.id),
      ),
      r.end_date,
    );
    stat('predictionsWritten', items.length);
    for (const it of items) {
      await c.query(
        `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source,
                                    recurring_series_id, category_id, certainty, status, nominal_date, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'recurring',$8,$9,$10,$11,$12,$13)`,
        [
          userId,
          it.accountId,
          it.date,
          it.amount,
          it.min,
          it.max,
          r.currency,
          it.seriesId,
          r.category_id,
          it.certainty,
          it.status,
          it.nominal ?? null,
          it.note ?? null,
        ],
      );
      if (it.status === 'missed' && !known.has(`${it.seriesId}|${it.date}`))
        newlyMissed.push({ seriesId: it.seriesId, date: it.date, amount: it.amount });
    }
  }
  return newlyMissed;
}
