import type { Client } from './db.js';
import { addDays, addMonths, diffDays, median, monthStart, type Day } from './dates.js';
import { FIXED_COST_SQL, SEEN_TWICE_SQL, applyDayRule, nextDate, type Cadence, type DayRule } from './recurring.js';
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
 * The condition on a payment for each kind of spending: whether it is a fixed cost (it belongs to a
 * pattern, its category is one of the fixed costs or its merchant a subscription), or its category is
 * essential.
 */
const SPENDING_WHERE: Record<SpendingWindow['spending'], string> = {
  day_to_day: `s.id IS NULL AND NOT ${FIXED_COST_SQL}`,
  fixed: `(s.id IS NOT NULL OR ${FIXED_COST_SQL})`,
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

/**
 * Brings the predicted items in line with the active recurring series. Returns newly missed items.
 *
 * What the outlook should hold is worked out from the patterns (a few dozen items, in memory) and
 * compared with what it holds: only items that are new, gone or different are written. A run in
 * which no pattern moved and no date passed writes nothing here.
 */
export async function refreshForecast(c: Client, userId: string, today: Day, graceDays: number) {
  const held = (
    await c.query(
      `SELECT id, recurring_series_id AS series, expected_date AS date, account_id AS account, amount_expected::float8 AS amount,
              amount_min::float8 AS min, amount_max::float8 AS max, currency, category_id AS category, certainty, status,
              nominal_date AS nominal, note
       FROM forecast_item WHERE user_id = $1 AND source = 'recurring'`,
      [userId],
    )
  ).rows;
  const known = new Set(held.filter((h) => h.status === 'missed').map((h) => `${h.series}|${h.date}`));
  // One-off items the user planned drop out once their date is more than the grace period ago.
  await c.query(
    `DELETE FROM forecast_item WHERE user_id = $1 AND source = 'one_off' AND expected_date < $2::date - $3::int`,
    [userId, today, graceDays],
  );
  const { rows } = await c.query(
    `SELECT id, account_id, cadence, direction, amount_expected, amount_min, amount_max, next_expected, confidence, category_id, currency, day_rule, next_nominal, end_date,
            ${SEEN_TWICE_SQL} AS seen_twice
     FROM recurring_series s WHERE user_id = $1 AND status = 'active' AND next_expected IS NOT NULL`,
    [userId],
  );
  stat('activePatterns', rows.length);
  const changes = await amountChanges(c, userId, today);
  const newlyMissed: { seriesId: string; date: Day; amount: number }[] = [];
  /** What an item is compared by: everything that is stored of it. */
  const same = (h: (typeof held)[number], w: Wanted) =>
    h.account === w.account &&
    Number(h.amount) === w.amount &&
    Number(h.min) === w.min &&
    Number(h.max) === w.max &&
    h.currency === w.currency &&
    h.category === w.category &&
    Math.fround(h.certainty) === Math.fround(w.certainty) &&
    h.status === w.status &&
    (h.nominal ?? null) === w.nominal &&
    (h.note ?? null) === w.note;
  interface Wanted {
    series: string;
    date: Day;
    account: string;
    amount: number;
    min: number;
    max: number;
    currency: string;
    category: string | null;
    certainty: number;
    status: string;
    nominal: Day | null;
    note: string | null;
  }
  // Items held per pattern and date; one that is wanted unchanged is taken out, what is left goes.
  const left = new Map<string, (typeof held)[number][]>();
  for (const h of held) {
    const key = `${h.series}|${h.date}`;
    (left.get(key) ?? left.set(key, []).get(key)!).push(h);
  }
  const add: Wanted[] = [];
  let wanted = 0;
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
    for (const it of items) {
      // Seen twice: a third payment that does not come is no missed payment; the pattern just stops.
      if (r.seen_twice && it.status === 'missed') continue;
      wanted++;
      const w: Wanted = {
        series: it.seriesId,
        date: it.date,
        account: it.accountId,
        amount: Number(it.amount),
        min: Number(it.min),
        max: Number(it.max),
        currency: r.currency,
        category: r.category_id,
        certainty: it.certainty,
        status: it.status,
        nominal: it.nominal ?? null,
        note: it.note ?? null,
      };
      const there = left.get(`${w.series}|${w.date}`);
      const at = there?.findIndex((h) => same(h, w)) ?? -1;
      if (at >= 0) there!.splice(at, 1);
      else add.push(w);
      if (it.status === 'missed' && !known.has(`${it.seriesId}|${it.date}`))
        newlyMissed.push({ seriesId: it.seriesId, date: it.date, amount: it.amount });
    }
  }
  const gone = [...left.values()].flat().map((h) => h.id as string);
  stat('predictionsWritten', wanted);
  stat('predictionsChanged', add.length + gone.length);
  if (gone.length)
    await c.query(`DELETE FROM forecast_item WHERE user_id = $1 AND id = ANY($2::uuid[])`, [userId, gone]);
  if (add.length)
    await c.query(
      `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source,
                                  recurring_series_id, category_id, certainty, status, nominal_date, note)
       SELECT $1, x.account, x.date, x.amount, x.min, x.max, x.currency, 'recurring', x.series, x.category, x.certainty, x.status, x.nominal, x.note
       FROM unnest($2::uuid[], $3::date[], $4::bigint[], $5::bigint[], $6::bigint[], $7::text[], $8::uuid[], $9::uuid[], $10::real[], $11::text[], $12::date[], $13::text[])
            AS x(account, date, amount, min, max, currency, series, category, certainty, status, nominal, note)`,
      [
        userId,
        add.map((w) => w.account),
        add.map((w) => w.date),
        add.map((w) => w.amount),
        add.map((w) => w.min),
        add.map((w) => w.max),
        add.map((w) => w.currency),
        add.map((w) => w.series),
        add.map((w) => w.category),
        add.map((w) => w.certainty),
        add.map((w) => w.status),
        add.map((w) => w.nominal),
        add.map((w) => w.note),
      ],
    );
  return newlyMissed;
}
