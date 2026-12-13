/**
 * Seasonal forecast of a monthly series (spending or income, for everything or one category).
 *
 * The forecast is a level (with a damped trend) times a factor per calendar month. The band around
 * it comes from how far history strayed from that pattern: a regular history gives a narrow band,
 * an erratic or short one a wide band. Nothing here knows about money or the database.
 */
import type { Client } from './db.js';
import { addMonths, monthStart, type Day } from './dates.js';

export type Shape = 'too_short' | 'steady' | 'seasonal' | 'trending' | 'irregular';

export interface SeasonalPoint {
  month: Day;
  expected: number;
  low: number;
  high: number;
}
export interface SeasonalModel {
  months: number; // complete months of history used
  level: number; // typical month now, season removed
  trendPerMonth: number;
  factors: number[]; // per calendar month (0 = January), average 1
  seasonalStrength: number; // 0–1: how much of the month-to-month movement the calendar explains
  spread: number; // typical distance between a month and its expectation
  certainty: number; // 0–1
  shape: Shape;
  forecast: SeasonalPoint[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const med = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const variance = (xs: number[]) => {
  const m = mean(xs);
  return mean(xs.map((x) => (x - m) ** 2));
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Robust spread: the median distance, but never far below the ordinary standard deviation, so real outliers still widen the band. */
const robustSpread = (res: number[]) =>
  Math.max(1.4826 * med(res.map((r) => Math.abs(r - med(res)))), 0.6 * Math.sqrt(variance(res)));
const calendarMonth = (first: Day, i: number) => (Number(first.slice(5, 7)) - 1 + i) % 12;

const Z80 = 1.2816; // the band is meant to hold about 8 months in 10

/**
 * @param history  totals per complete month, oldest first
 * @param first    the month of history[0]
 * @param horizon  months to forecast, starting with the month after the history
 */
export function seasonalForecast(history: number[], first: Day, horizon: number): SeasonalModel {
  const n = history.length;
  const start = n ? addMonths(monthStart(first), n) : monthStart(first);
  const overall = mean(history);

  // Factor per calendar month, from the ratio to a centred year average. A month that looked
  // different only once, or differently every year, is weak evidence: its factor is pulled towards 1.
  const factors = new Array<number>(12).fill(1);
  if (n >= 13 && overall > 0) {
    const ratios: number[][] = Array.from({ length: 12 }, () => []);
    for (let i = 0; i < n; i++) {
      const from = clamp(i - 6, 0, n - 12);
      const base = mean(history.slice(from, from + 12));
      if (base > 0) ratios[calendarMonth(first, i)].push(history[i] / base);
    }
    // How much the same calendar month differs from year to year, pooled over all months.
    const within = ratios
      .filter((r) => r.length >= 2)
      .flatMap((r) => r.map((x) => (x - mean(r)) ** 2 * (r.length / (r.length - 1))));
    const noise = within.length ? mean(within) : null;
    for (let m = 0; m < 12; m++) {
      const k = ratios[m].length;
      if (!k) continue;
      const d = mean(ratios[m]) - 1;
      // Trust a month's own average as far as it stands out from that noise; seen once, half.
      const trust = noise === null ? 0.5 : d * d + noise / k > 0 ? (d * d) / (d * d + noise / k) : 0;
      factors[m] = 1 + trust * d;
    }
    const avg = mean(factors);
    for (let m = 0; m < 12; m++) factors[m] = Math.max(0.05, factors[m] / avg);
  }

  const flat = history.map((y, i) => y / factors[calendarMonth(first, i)]);
  // Trend: the median of all pairwise slopes, which one odd month cannot bend.
  let slope = 0;
  if (n >= 12) {
    const slopes: number[] = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) slopes.push((flat[j] - flat[i]) / (j - i));
    slope = med(slopes);
  }
  const recent = flat.slice(-Math.min(6, n));
  const level = n ? Math.max(0, med(recent) + slope * ((recent.length - 1) / 2)) : 0;
  // A trend counts only when it would move the level by a tenth or more in a year.
  if (Math.abs(slope * 12) < 0.1 * Math.max(level, 1)) slope = 0;

  const fitted = history.map((_, i) => Math.max(0, level + slope * (i - (n - 1))) * factors[calendarMonth(first, i)]);
  const residuals = history.map((y, i) => y - fitted[i]);
  // The factors were fitted on the same months, which flatters the fit; correct for the freedom used.
  const used = n >= 13 ? Math.min(11, n / 2) + 1 : 1;
  // Never below a few percent of the level: a history that fits perfectly still does not promise the future.
  const spread =
    n >= 2 ? Math.max(robustSpread(residuals) * Math.sqrt(n / Math.max(1, n - used)), 0.03 * level) : overall;

  const trendless = history.map((y, i) => y - Math.max(0, level + slope * (i - (n - 1))));
  const seasonalStrength =
    n >= 13 && variance(trendless) > 0 ? clamp(1 - variance(residuals) / variance(trendless), 0, 1) : 0;

  const relative = level > 0 ? spread / level : 1;
  const certainty = n < 3 ? 0.05 : clamp(1 - 1.6 * relative, 0, 1) * clamp(n / 18, 0.15, 1);
  const shape: Shape =
    n < 6
      ? 'too_short'
      : relative > 0.45
        ? 'irregular'
        : seasonalStrength >= 0.4
          ? 'seasonal'
          : slope !== 0
            ? 'trending'
            : 'steady';

  const forecast: SeasonalPoint[] = [];
  let drift = 0;
  for (let h = 1; h <= horizon; h++) {
    drift += slope * 0.85 ** h; // damped: a trend is not assumed to run on for ever
    const f = factors[calendarMonth(first, n + h - 1)];
    const expected = Math.max(0, (level + drift) * f);
    // Further ahead is less certain, a short history too; busier months vary more in absolute terms.
    const half = Z80 * spread * Math.sqrt(1 + 0.15 * (h - 1)) * (1 + 3 / Math.max(n, 1)) * Math.max(0.5, Math.sqrt(f));
    forecast.push({
      month: addMonths(start, h - 1),
      expected: Math.round(expected),
      low: Math.round(Math.max(0, expected - half)),
      high: Math.round(expected + half),
    });
  }
  return {
    months: n,
    level: Math.round(level),
    trendPerMonth: Math.round(slope),
    factors,
    seasonalStrength,
    spread: Math.round(spread),
    certainty,
    shape,
    forecast,
  };
}

/**
 * Monthly totals from the rollups, from the user's first month with any data up to last month,
 * with empty months as zero. At most three years: older behaviour says little about now.
 */
export async function monthlyHistory(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
  direction: 'in' | 'out',
  category?: { id: string; level: number } | { id: string; level: number }[],
) {
  // One category or several; each counts with everything below it.
  const ids = category ? (Array.isArray(category) ? category : [category]).map((x) => x.id) : null;
  const any = (p: string) => `AND (${[1, 2, 3, 4].map((l) => `s.cat_l${l} = ANY(${p}::uuid[])`).join(' OR ')})`;
  const thisMonth = monthStart(today);
  const firstRow = (await c.query(`SELECT min(month) AS m FROM spend_monthly WHERE user_id = $1`, [userId])).rows[0]
    .m as Day | null;
  if (!firstRow || firstRow >= thisMonth)
    return { first: thisMonth, history: [] as number[], current: await currentMonth() };
  const first = firstRow < addMonths(thisMonth, -36) ? addMonths(thisMonth, -36) : firstRow;
  const args: unknown[] = [userId, first, addMonths(thisMonth, -1), direction];
  const scope = ids ? (args.push(ids), any('$5')) : '';
  const rows = (
    await c.query(
      `SELECT coalesce(sum(s.amount_sum), 0)::bigint AS amount
     FROM generate_series($2::date, $3::date, interval '1 month') g
     LEFT JOIN (spend_monthly s JOIN category k ON k.id = s.category_id AND k.kind <> 'transfer')
       ON s.user_id = $1 AND s.month = g AND s.direction = $4 ${scope}
     GROUP BY g ORDER BY g`,
      args,
    )
  ).rows;
  return { first, history: rows.map((r) => Number(r.amount)), current: await currentMonth() };

  async function currentMonth() {
    const a: unknown[] = [userId, thisMonth, direction];
    const sc = ids ? (a.push(ids), any('$4')) : '';
    return Number(
      (
        await c.query(
          `SELECT coalesce(sum(s.amount_sum), 0)::bigint AS v FROM spend_monthly s JOIN category k ON k.id = s.category_id AND k.kind <> 'transfer'
       WHERE s.user_id = $1 AND s.month = $2 AND s.direction = $3 ${sc}`,
          a,
        )
      ).rows[0].v,
    );
  }
}

// ───────────── Rhythm: weeks, days of the month, weekdays ─────────────

const quantile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const p = (s.length - 1) * q,
    lo = Math.floor(p);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (p - lo);
};
const dayNumber = (d: Day) => Date.parse(d + 'T00:00:00Z') / 86400000;
const dayOf = (n: number): Day => new Date(n * 86400000).toISOString().slice(0, 10);
/** 0 = Monday … 6 = Sunday. */
const weekdayOf = (n: number) => (((n + 3) % 7) + 7) % 7;

export interface Rhythm {
  days: number; // days of history used
  spikiness: { topDaysShare: number; label: 'even' | 'mixed' | 'spiky' }; // share of the total that falls on the heaviest tenth of days
  weekdays: { weekday: number; average: number; low: number; high: number; share: number }[];
  monthDays: { day: number; average: number; usualShare: number }[]; // usualShare: part of a month's total usually reached by the end of this day
  pace: { day: number; spent: number; usualShare: number; projected: number; low: number; high: number } | null;
  weeks: { start: Day; amount: number }[];
  weekForecast: { start: Day; expected: number; low: number; high: number }[];
}

/**
 * @param daily  totals per day, oldest first, without gaps, ending today
 * @param first  the date of daily[0]
 */
export function rhythm(daily: number[], first: Day, weeksAhead = 4): Rhythm {
  const n0 = dayNumber(first),
    n = daily.length,
    todayN = n0 + n - 1,
    today = dayOf(todayN);
  const total = daily.reduce((a, b) => a + b, 0);
  const top = [...daily].sort((a, b) => b - a).slice(0, Math.max(1, Math.round(n / 10)));
  const topShare = total > 0 ? top.reduce((a, b) => a + b, 0) / total : 0;

  const perWeekday: number[][] = Array.from({ length: 7 }, () => []);
  daily.forEach((v, i) => perWeekday[weekdayOf(n0 + i)].push(v));
  const weekdays = perWeekday.map((xs, weekday) => ({
    weekday,
    average: Math.round(mean(xs)),
    low: Math.round(quantile(xs, 0.25)),
    high: Math.round(quantile(xs, 0.75)),
    share: total > 0 ? xs.reduce((a, b) => a + b, 0) / total : 0,
  }));

  // Complete months inside the window: what falls on each day number, and how the month builds up.
  const thisMonth = monthStart(today);
  const perDay: number[][] = Array.from({ length: 31 }, () => []);
  const shares: number[][] = Array.from({ length: 31 }, () => []);
  for (let m = monthStart(addMonths(first, 1)); m < thisMonth; m = addMonths(m, 1)) {
    const from = dayNumber(m) - n0,
      len = dayNumber(addMonths(m, 1)) - dayNumber(m);
    if (from < 0) continue;
    const month = daily.slice(from, from + len),
      sum = month.reduce((a, b) => a + b, 0);
    let run = 0;
    for (let d = 0; d < 31; d++) {
      if (d < len) {
        perDay[d].push(month[d]);
        run += month[d];
      }
      if (sum > 0) shares[d].push(run / sum);
    }
  }
  const monthDays = perDay.map((xs, d) => ({
    day: d + 1,
    average: Math.round(mean(xs)),
    usualShare: shares[d].length ? med(shares[d]) : 0,
  }));

  // Where this month is heading, judged by how far along earlier months were on the same day.
  const dom = Number(today.slice(8, 10)),
    spent = daily.slice(Math.max(0, dayNumber(thisMonth) - n0)).reduce((a, b) => a + b, 0);
  const s = shares[dom - 1];
  const usual = s.length ? med(s) : 0;
  const pace =
    s.length >= 3 && usual >= 0.05
      ? {
          day: dom,
          spent,
          usualShare: usual,
          projected: Math.round(spent / usual),
          low: Math.round(spent / Math.max(quantile(s, 0.75), usual)),
          high: Math.round(spent / Math.max(0.02, Math.min(quantile(s, 0.25), usual))),
        }
      : null;

  // Whole weeks (Monday to Sunday). Next weeks: what usually falls on those day numbers; the range
  // is how far that same rule missed in the past weeks.
  const firstMonday = n0 + ((7 - weekdayOf(n0)) % 7);
  const weeks: { start: Day; amount: number }[] = [];
  const misses: number[] = [];
  const usualOn = (dayN: number) => monthDays[Number(dayOf(dayN).slice(8, 10)) - 1].average;
  for (let w = firstMonday; w + 6 <= todayN; w += 7) {
    const amount = daily.slice(w - n0, w - n0 + 7).reduce((a, b) => a + b, 0);
    weeks.push({ start: dayOf(w), amount });
    let predicted = 0;
    for (let d = w; d < w + 7; d++) predicted += usualOn(d);
    misses.push(amount - predicted);
  }
  const weekSpread = misses.length >= 4 ? robustSpread(misses) : mean(weeks.map((w) => w.amount));
  const nextMonday = todayN + ((7 - weekdayOf(todayN)) % 7 || 7);
  const weekForecast = Array.from({ length: weeksAhead }, (_, k) => {
    const w = nextMonday + 7 * k;
    let expected = 0;
    for (let d = w; d < w + 7; d++) expected += usualOn(d);
    const half = Z80 * weekSpread * Math.sqrt(1 + 0.1 * k);
    return {
      start: dayOf(w),
      expected: Math.round(expected),
      low: Math.round(Math.max(0, expected - half)),
      high: Math.round(expected + half),
    };
  });

  return {
    days: n,
    spikiness: { topDaysShare: topShare, label: topShare >= 0.6 ? 'spiky' : topShare <= 0.35 ? 'even' : 'mixed' },
    weekdays,
    monthDays,
    pace,
    weeks: weeks.slice(-26),
    weekForecast,
  };
}

/** Daily totals for the last year (or since the first transaction), without gaps, ending today. */
export async function dailyHistory(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
  direction: 'in' | 'out',
  category?: { id: string; level: number },
) {
  const earliest = (await c.query(`SELECT min(day) AS d FROM spend_daily WHERE user_id = $1`, [userId])).rows[0]
    .d as Day | null;
  const yearAgo = monthStart(addMonths(today, -12));
  const first = !earliest || earliest > today ? today : earliest > yearAgo ? earliest : yearAgo;
  const args: unknown[] = [userId, first, today, direction];
  const scope = category ? (args.push(category.id), `AND s.cat_l${category.level} = $5`) : '';
  const rows = (
    await c.query(
      `SELECT coalesce(sum(s.amount_sum), 0)::bigint AS amount
     FROM generate_series($2::date, $3::date, interval '1 day') g
     LEFT JOIN (spend_daily s JOIN category k ON k.id = s.category_id AND k.kind <> 'transfer')
       ON s.user_id = $1 AND s.day = g AND s.direction = $4 ${scope}
     GROUP BY g ORDER BY g`,
      args,
    )
  ).rows;
  return { first, daily: rows.map((r) => Number(r.amount)) };
}
