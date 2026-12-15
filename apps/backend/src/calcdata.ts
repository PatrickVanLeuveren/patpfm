import {
  CALENDAR,
  COVER_OUTCOMES,
  CalcError,
  INCOME_FACTS,
  NECESSITY,
  PERIODS,
  ROUND_STEPS,
  MONTHS_BACK,
  MEASURES,
  SPENDING_KINDS,
  WINDOWS,
  WINDOW_DAYS,
  GUARD_SOURCE,
  evaluateGraph,
  referencedCalculations,
  type Graph,
  type GraphGuard,
  type GraphNode,
  type SourceResolver,
  type Value,
} from './calc.js';
import { preferenceValue } from './preferences.js';
import { incomePattern, loadFinancialMonths, loadIncomeSeries, periodEnd, type FinancialMonths } from './finmonth.js';
import { monthlyHistory, seasonalForecast } from './seasonal.js';
import { addDays, addMonths, diffDays, monthStart, toDate, type Day } from './dates.js';
import type { Client } from './db.js';
import { dayToDayFromMonths, dayToDayMonths, dayToDayPerDay, type SpendingWindow } from './forecast.js';
import { balanceHistory, movingAverage, TREND_WINDOW } from './trend.js';
import { categoryById } from './reference.js';
import { goalStatus, loadGoals } from './goals.js';
import { billReserve, latestPayday, loadBills, paydayPlan } from './setaside.js';
import { loadBudgets } from './budgets.js';
import { isUuid } from './values.js';

/** The categories a block is limited to: none (all), one id, or a list of ids. */
export function chosenCategories(n: GraphNode) {
  const raw = n.params?.category;
  const ids = Array.isArray(raw) ? raw : raw ? [raw] : [];
  if (ids.length > 50) throw new CalcError('Too many categories');
  return ids.map((id) => {
    const cat = isUuid(id) ? categoryById(id) : undefined;
    if (!cat) throw new CalcError('Unknown category');
    return cat;
  });
}

const shortDay = (d: Day) =>
  toDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Full calendar months of bank data before this month, from the first day of bank data. */
export function fullMonths(start: Day | null, today: Day): number {
  if (!start) return 0;
  const first = start.endsWith('-01') ? start : addMonths(monthStart(start), 1);
  let n = 0;
  while (addMonths(first, n + 1) <= monthStart(today)) n++;
  return n;
}

/**
 * Why a period has too little bank data to count, or null. A period counts when the bank data covers
 * at least nine tenths of it: the first transaction can come a few days after the data starts.
 * `months` names the months of an average over whole months.
 */
export function periodGap(from: Day, to: Day, start: Day | null, today: Day, months?: number): string | null {
  if (!start) return 'There is no bank data yet';
  if (start <= from || diffDays(start, from) * 10 <= diffDays(to, from) + 1) return null;
  if (months) return `Only ${Math.min(fullMonths(start, today), months)} of ${months} months of bank data`;
  return `Your bank data starts on ${shortDay(start)}, after this period starts (${shortDay(from)})`;
}

/** The blocks that read a period of bank data, with the kind of value they give. */
const PERIOD_BLOCKS: Record<string, Value['type']> = {
  spending: 'money',
  income: 'money',
  transaction_count: 'number',
  net_cashflow: 'money',
  savings_rate: 'percentage',
  necessity_spending: 'money',
  merchant_spending: 'money',
  tag_spending: 'money',
  average_per_day: 'money',
  average_payment: 'money',
  round_ups: 'money',
  largest_payment: 'money',
  no_spend_days: 'number',
};

/** 0 = Monday … 6 = Sunday. */
const weekday = (d: Day) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;

const quarterStart = (d: Day): Day =>
  `${d.slice(0, 5)}${String(Math.floor((Number(d.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;

/** [from, to] inclusive, plus a divisor for averages. */
export function periodRange(period: string, today: Day): { from: Day; to: Day; divide: number } {
  const m = monthStart(today);
  switch (period) {
    case 'this_month':
      return { from: m, to: today, divide: 1 };
    case 'last_month':
      return { from: addMonths(m, -1), to: addDays(m, -1), divide: 1 };
    case 'same_days_last_month':
      return { from: addMonths(m, -1), to: addMonths(today, -1), divide: 1 };
    case 'last_30_days':
      return { from: addDays(today, -29), to: today, divide: 1 };
    case 'previous_30_days':
      return { from: addDays(today, -59), to: addDays(today, -30), divide: 1 };
    case 'today':
      return { from: today, to: today, divide: 1 };
    case 'yesterday':
      return { from: addDays(today, -1), to: addDays(today, -1), divide: 1 };
    case 'previous_7_days':
      return { from: addDays(today, -13), to: addDays(today, -7), divide: 1 };
    case 'last_90_days':
      return { from: addDays(today, -89), to: today, divide: 1 };
    case 'this_quarter':
      return { from: quarterStart(today), to: today, divide: 1 };
    case 'last_quarter':
      return { from: addMonths(quarterStart(today), -3), to: addDays(quarterStart(today), -1), divide: 1 };
    case 'same_days_last_year':
      return { from: `${Number(today.slice(0, 4)) - 1}-01-01`, to: addMonths(today, -12), divide: 1 };
    case 'last_year':
      return {
        from: `${Number(today.slice(0, 4)) - 1}-01-01`,
        to: `${Number(today.slice(0, 4)) - 1}-12-31`,
        divide: 1,
      };
    case 'last_12_months':
      return { from: addDays(addMonths(today, -12), 1), to: today, divide: 1 };
    case 'this_week':
      return { from: addDays(today, -weekday(today)), to: today, divide: 1 };
    case 'last_week':
      return { from: addDays(today, -weekday(today) - 7), to: addDays(today, -weekday(today) - 1), divide: 1 };
    case 'last_7_days':
      return { from: addDays(today, -6), to: today, divide: 1 };
    case 'avg_3_months':
      return { from: addMonths(m, -3), to: addDays(m, -1), divide: 3 };
    case 'avg_6_months':
      return { from: addMonths(m, -6), to: addDays(m, -1), divide: 6 };
    case 'avg_12_months':
      return { from: addMonths(m, -12), to: addDays(m, -1), divide: 12 };
    case 'same_month_last_year':
      return { from: addMonths(m, -12), to: addDays(addMonths(m, -11), -1), divide: 1 };
    case 'this_year':
      return { from: today.slice(0, 4) + '-01-01', to: today, divide: 1 };
  }
  throw new CalcError('Choose a period');
}

/** Pure: the periods that follow the user's financial month. */
export function financialRange(
  period: string,
  f: Pick<FinancialMonths, 'current' | 'previous'>,
  today: Day,
): { from: Day; to: Day; divide: number } | null {
  const prev = f.previous ?? { start: addMonths(f.current.start, -1), end: addDays(f.current.start, -1) };
  switch (period) {
    case 'this_financial_month':
      return { from: f.current.start, to: today, divide: 1 };
    case 'last_financial_month':
      return { from: prev.start, to: prev.end, divide: 1 };
    case 'same_days_last_financial_month': {
      const to = addDays(prev.start, diffDays(today, f.current.start));
      return { from: prev.start, to: to > prev.end ? prev.end : to, divide: 1 };
    }
  }
  return null;
}

/** Reads the data blocks from the database. Calculation blocks evaluate the referenced graph. */
/** What a calculation is evaluated for: in a goal nudge, goal blocks without a chosen goal mean that goal. */
export interface CalcContext {
  goalId?: string;
  /** Whose calculations a calculation block may use, when that is not the user whose data is read (an example person). */
  calculationsOf?: string;
  /** Counts the data blocks that are read, also those of the calculations it uses. */
  meter?: { reads: number };
}

/**
 * The most data blocks a calculation may read, counting those of the calculations it uses. Every
 * data block is a question to the database for one user, and a published calculation is worked out
 * for every user it is shown to or a rule checks it for: this keeps one calculation from becoming
 * expensive for everyone. Free to spend, the largest system calculation, reads about a dozen.
 */
export const MAX_DATA_READS = 40;
/** The sentence for a calculation that reads more than `MAX_DATA_READS`, or null. */
export const tooCostly = (reads: number) =>
  reads > MAX_DATA_READS
    ? `This calculation reads data in ${reads} places, counting the calculations it uses; ${MAX_DATA_READS} is the most. Use fewer data blocks, or a longer period in one block instead of several.`
    : null;

export function dataResolver(
  c: Client,
  userId: string,
  today: Day,
  stack: string[] = [],
  ctx: CalcContext = {},
): SourceResolver {
  const money = (v: unknown): Value => ({ type: 'money', value: Number(v) });
  /** No value, and why. */
  const none = (type: Value['type'], why: string): Value => ({ type, value: null, why });
  let first: Promise<Day | null> | undefined;
  /** The first day of bank data: the first booked transaction on any account. */
  const dataStart = () =>
    (first ??= c
      .query(`SELECT min(booking_date)::text AS d FROM transaction WHERE user_id = $1`, [userId])
      .then((r) => (r.rows[0].d as Day | null) ?? null));
  /** Why there is no full month of bank data yet. */
  const noFullMonth = async () => {
    const start = await dataStart();
    return start ? `Needs a full month of bank data; it starts on ${shortDay(start)}` : 'There is no bank data yet';
  };
  let end: Promise<Day> | undefined;
  const untilIncome = () => (end ??= periodEnd(c, userId, today));
  let fin: Promise<FinancialMonths> | undefined;
  /** Calendar periods are worked out from the date; financial ones from the user's financial months. */
  const rangeOf = async (p: string) =>
    p.includes('financial_month')
      ? financialRange(p, await (fin ??= loadFinancialMonths(c, userId, today, 2)), today)!
      : periodRange(p, today);
  /** Limits a query to the chosen categories and everything below them. A row is counted once, also when a category and its parent are both chosen. */
  const categoryScope = (n: GraphNode, args: unknown[], alias: string) => {
    const cats = chosenCategories(n);
    if (!cats.length) return '';
    args.push(cats.map((x) => x.id));
    const p = `$${args.length}::uuid[]`;
    // Rollups carry the ancestors per level; transactions (alias t) are matched through the category tree (k).
    return alias === 't'
      ? `AND k.path <@ ANY(ARRAY(SELECT path FROM category WHERE id = ANY(${p})))`
      : `AND (${[1, 2, 3, 4].map((l) => `${alias}.cat_l${l} = ANY(${p})`).join(' OR ')})`;
  };
  const rollup = async (n: GraphNode, direction: 'in' | 'out', column: 'amount_sum' | 'txn_count') => {
    const p = String(n.params?.period ?? '');
    if (!(p in PERIODS)) throw new CalcError('Choose a period');
    const { from, to, divide } = await rangeOf(p);
    const args: unknown[] = [userId, from, to, direction];
    const scope = categoryScope(n, args, 's');
    const r = await c.query(
      `SELECT coalesce(sum(s.${column}), 0)::bigint AS v FROM spend_daily s JOIN category k ON k.id = s.category_id
       WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope}`,
      args,
    );
    return Math.round(r.rows[0].v / divide);
  };
  /** The first day after a forward window. */
  const windowEnd = async (w: string): Promise<Day> => {
    if (!(w in WINDOWS)) throw new CalcError('Choose when');
    // "Until next income" stops the day before it arrives; the others include their last day.
    return w === 'until_income'
      ? untilIncome()
      : w === 'month_end'
        ? addMonths(monthStart(today), 1)
        : addDays(today, WINDOW_DAYS[w] + 1);
  };
  const range = async (n: GraphNode) => {
    const p = String(n.params?.period ?? '');
    if (!(p in PERIODS)) throw new CalcError('Choose a period');
    return rangeOf(p);
  };
  /** Predicted balance per day until the end of a window: known payments and incomes, plus the usual daily spending. */
  const projection = async (n: GraphNode) => {
    const days = Math.max(1, diffDays(await windowEnd(String(n.params?.window ?? '')), today) - 1);
    const bal = Number(
      (
        await c.query(
          `SELECT coalesce(sum(balance), 0)::bigint AS v FROM account WHERE user_id = $1 AND status = 'active' AND in_free_to_spend`,
          [userId],
        )
      ).rows[0].v,
    );
    const items = (
      await c.query(
        `SELECT f.expected_date AS date, f.amount_expected::bigint AS amount FROM forecast_item f JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
       WHERE f.user_id = $1 AND f.status = 'expected' AND f.expected_date <= $2 AND f.source <> 'payment_request'`,
        [userId, addDays(today, days)],
      )
    ).rows;
    const perDay = await dayToDayPerDay(c, userId, today);
    const out: number[] = [];
    let b = bal;
    for (let i = 0; i <= days; i++) {
      const d = addDays(today, i);
      for (const it of items) if (it.date === d || (i === 0 && it.date < d)) b += Number(it.amount);
      if (i > 0) b -= perDay;
      out.push(b);
    }
    return out;
  };
  const expected = async (n: GraphNode, sign: 1 | -1) => {
    const w = String(n.params?.window ?? '');
    const before = await windowEnd(w);
    const args: unknown[] = [userId, before, sign];
    // Matched through the category tree (k), like transactions.
    const scope = categoryScope(n, args, 't');
    const r = await c.query(
      `SELECT coalesce(sum(abs(f.amount_expected)), 0)::bigint AS v FROM forecast_item f JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
       LEFT JOIN category k ON k.id = f.category_id
       WHERE f.user_id = $1 AND f.status = 'expected' AND f.expected_date < $2 AND sign(f.amount_expected) = $3 AND f.source <> 'payment_request' ${scope}`,
      args,
    );
    return money(r.rows[0].v);
  };
  return async (n) => {
    if (ctx.meter && n.type !== 'calculation') ctx.meter.reads++;
    // A block over a period gives no value when the bank data does not cover the period.
    if (n.type in PERIOD_BLOCKS) {
      const p = String(n.params?.period ?? '');
      if (!(p in PERIODS)) throw new CalcError('Choose a period');
      const { from, to, divide } = await rangeOf(p);
      const gap = periodGap(from, to, await dataStart(), today, p.startsWith('avg_') ? divide : undefined);
      if (gap) return none(PERIOD_BLOCKS[n.type], gap);
    }
    switch (n.type) {
      case GUARD_SOURCE: {
        // What a calculation's guard needs, read the same way as the blocks.
        const guard = n.params as unknown as GraphGuard;
        const reasons: string[] = [];
        if (guard.months) {
          const have = fullMonths(await dataStart(), today);
          if (have < guard.months) reasons.push(`Only ${have} of ${guard.months} full months of bank data so far`);
        }
        if (guard.income) {
          const regular = (await loadIncomeSeries(c, userId)).filter(
            (x) => x.cadence !== 'yearly' && x.cadence !== 'half_yearly',
          );
          if (!regular.length) reasons.push('No regular income found yet');
        }
        return reasons.length ? none('boolean', reasons.join('; ')) : { type: 'boolean', value: true };
      }
      case 'spending':
        return money(await rollup(n, 'out', 'amount_sum'));
      case 'income':
        return money(await rollup(n, 'in', 'amount_sum'));
      case 'transaction_count':
        return { type: 'number', value: await rollup(n, 'out', 'txn_count') };
      case 'net_cashflow':
        return money((await rollup(n, 'in', 'amount_sum')) - (await rollup(n, 'out', 'amount_sum')));
      case 'savings_rate': {
        const inc = await rollup(n, 'in', 'amount_sum');
        if (inc <= 0) return none('percentage', 'No income in this period');
        return { type: 'percentage', value: ((inc - (await rollup(n, 'out', 'amount_sum'))) / inc) * 100 };
      }
      case 'necessity_spending':
      case 'merchant_spending': {
        const { from, to, divide } = await range(n);
        const byMerchant = n.type === 'merchant_spending';
        if (byMerchant ? !isUuid(n.params?.merchant) : !(String(n.params?.necessity) in NECESSITY))
          throw new CalcError(byMerchant ? 'Choose a merchant' : 'Choose essentials or the rest');
        const r = await c.query(
          `SELECT coalesce(sum(s.amount_sum), 0)::bigint AS v FROM spend_daily s JOIN category k ON k.id = s.category_id
           WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = 'out' AND k.kind <> 'transfer' AND ${byMerchant ? 's.merchant_id = $4' : 'k.is_essential = $4'}`,
          [userId, from, to, byMerchant ? n.params!.merchant : n.params!.necessity === 'essential'],
        );
        return money(Math.round(r.rows[0].v / divide));
      }
      case 'tag_spending': {
        const { from, to, divide } = await range(n);
        const tag = n.params?.tag;
        if (typeof tag !== 'string' || !tag) throw new CalcError('Choose a tag');
        const r = await c.query(
          `SELECT coalesce(sum(-t.amount - t.shared_out), 0)::bigint AS v FROM transaction t JOIN category k ON k.id = t.category_id
           WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount < 0 AND k.kind <> 'transfer' AND t.tags @> ARRAY[$4::text]`,
          [userId, from, to, tag],
        );
        return money(Math.round(r.rows[0].v / divide));
      }
      case 'account_balance': {
        const r = isUuid(n.params?.account)
          ? (
              await c.query(`SELECT balance::bigint AS v FROM account WHERE user_id = $1 AND id = $2`, [
                userId,
                n.params!.account,
              ])
            ).rows[0]
          : undefined;
        if (!r) throw new CalcError('Choose an account');
        return money(r.v);
      }
      case 'average_per_day': {
        const { from, to, divide } = await range(n);
        return money(Math.round(((await rollup(n, 'out', 'amount_sum')) * divide) / (diffDays(to, from) + 1)));
      }
      case 'average_payment': {
        const count = await rollup(n, 'out', 'txn_count');
        if (!count) return none('money', 'No payments in this period');
        return money(Math.round((await rollup(n, 'out', 'amount_sum')) / count));
      }
      case 'preference': {
        const v = await preferenceValue(c, userId, n.params?.preference);
        if (!v) throw new CalcError('Choose a preference');
        return v;
      }
      case 'bank_data_months':
        return { type: 'number', value: fullMonths(await dataStart(), today) };
      case 'calendar': {
        const what = String(n.params?.what ?? '');
        if (!(what in CALENDAR)) throw new CalcError('Choose what to read from the calendar');
        if (what.includes('financial_month')) {
          const cur = (await (fin ??= loadFinancialMonths(c, userId, today, 2))).current;
          const days = diffDays(cur.end, cur.start) + 1,
            dayNo = diffDays(today, cur.start) + 1;
          return {
            type: 'number',
            value: what === 'day_of_financial_month' ? dayNo : what === 'days_in_financial_month' ? days : days - dayNo,
          };
        }
        const m = monthStart(today),
          inMonth = diffDays(addMonths(m, 1), m),
          dom = Number(today.slice(8)),
          jan1 = today.slice(0, 4) + '-01-01';
        const value =
          what === 'day_of_month'
            ? dom
            : what === 'days_in_month'
              ? inMonth
              : what === 'days_left_in_month'
                ? inMonth - dom
                : what === 'weekday'
                  ? weekday(today) + 1
                  : what === 'month'
                    ? Number(today.slice(5, 7))
                    : what === 'day_of_year'
                      ? diffDays(today, jan1) + 1
                      : diffDays(addMonths(jan1, 12), today) - 1;
        return { type: 'number', value };
      }
      case 'balance': {
        const all = n.params?.scope === 'all';
        const r = await c.query(
          `SELECT coalesce(sum(balance), 0)::bigint AS v FROM account WHERE user_id = $1 AND status = 'active' AND (in_free_to_spend OR $2)`,
          [userId, all],
        );
        return money(r.rows[0].v);
      }
      case 'day_to_day': {
        const months = String(n.params?.months ?? '6'),
          measure = String(n.params?.measure ?? 'median'),
          spending = String(n.params?.spending ?? 'day_to_day');
        if (!(months in MONTHS_BACK)) throw new CalcError('Choose how many months back');
        if (!(measure in MEASURES)) throw new CalcError('Choose a typical month or the average');
        if (!(spending in SPENDING_KINDS)) throw new CalcError('Choose which spending');
        const all = await dayToDayMonths(c, userId, today, {
          months: Number(months),
          spending: spending as SpendingWindow['spending'],
        });
        const used = all.filter((m) => m.used);
        // Only part of a month of bank data so far is no full month yet, whatever the other accounts hold.
        if (!used.length)
          return none(
            'money',
            fullMonths(await dataStart(), today) && !all.some((m) => m.partial)
              ? `No spending of this kind in the last ${months} months`
              : await noFullMonth(),
          );
        return money(dayToDayFromMonths(used, measure as SpendingWindow['measure']));
      }
      case 'round_ups': {
        const step = String(n.params?.step ?? '100');
        if (!(step in ROUND_STEPS)) throw new CalcError('Choose what to round up to');
        const { from, to, divide } = await range(n);
        const args: unknown[] = [userId, from, to, Number(step)];
        const scope = categoryScope(n, args, 't');
        // Everyday payments only: transfers and recurring payments such as rent are not rounded.
        const v = Number(
          (
            await c.query(
              `SELECT coalesce(sum(($4 - ((-t.amount)::bigint % $4)) % $4), 0)::bigint AS v FROM transaction t JOIN category k ON k.id = t.category_id
          WHERE t.user_id = $1 AND t.status = 'booked' AND t.booking_date BETWEEN $2 AND $3 AND t.amount < 0 AND k.kind <> 'transfer' AND NOT t.is_internal_transfer AND t.recurring_series_id IS NULL ${scope}`,
              args,
            )
          ).rows[0].v,
        );
        return money(Math.round(v / divide));
      }
      case 'largest_payment': {
        const { from, to } = await range(n);
        const args: unknown[] = [userId, from, to];
        const scope = categoryScope(n, args, 't');
        return money(
          (
            await c.query(
              `SELECT coalesce(max(-t.amount), 0)::bigint AS v FROM transaction t JOIN category k ON k.id = t.category_id
          WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount < 0 AND k.kind <> 'transfer' ${scope}`,
              args,
            )
          ).rows[0].v,
        );
      }
      case 'latest_payment':
      case 'days_since_payment': {
        const args: unknown[] = [userId, today];
        const scope = categoryScope(n, args, 't');
        const r = (
          await c.query(
            `SELECT -t.amount AS amount, t.booking_date AS day FROM transaction t JOIN category k ON k.id = t.category_id
          WHERE t.user_id = $1 AND t.booking_date <= $2 AND t.amount < 0 AND k.kind <> 'transfer' ${scope} ORDER BY t.booking_date DESC, t.created_at DESC LIMIT 1`,
            args,
          )
        ).rows[0];
        if (!r) return none(n.type === 'latest_payment' ? 'money' : 'number', 'No payment found');
        if (n.type === 'latest_payment') return money(r.amount);
        return { type: 'number', value: diffDays(today, r.day) };
      }
      case 'no_spend_days': {
        const { from, to } = await range(n);
        const args: unknown[] = [userId, from, to];
        const scope = categoryScope(n, args, 's');
        const spent = Number(
          (
            await c.query(
              `SELECT count(DISTINCT s.day)::int AS v FROM spend_daily s JOIN category k ON k.id = s.category_id
          WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = 'out' AND k.kind <> 'transfer' AND s.amount_sum > 0 ${scope}`,
              args,
            )
          ).rows[0].v,
        );
        return { type: 'number', value: diffDays(to, from) + 1 - spent };
      }
      case 'income_pattern': {
        const what = String(n.params?.what ?? '');
        if (!(what in INCOME_FACTS)) throw new CalcError('Choose what to read from your income');
        const series = await loadIncomeSeries(c, userId);
        const p = incomePattern(series);
        const regular = series.filter((x) => x.cadence !== 'yearly' && x.cadence !== 'half_yearly');
        const main = p.main ?? regular[0] ?? null;
        const noIncome = 'No regular income found yet';
        switch (what) {
          case 'follows_month':
            return { type: 'boolean', value: p.determinable };
          case 'regular_incomes':
            return { type: 'number', value: regular.length };
          case 'main_income':
            return main ? money(Math.round(main.amount)) : none('money', noIncome);
          case 'main_income_day':
            if (!main) return none('number', noIncome);
            return main.dayOfMonth == null
              ? none('number', 'Your main income does not come on a day of the month')
              : { type: 'number', value: main.dayOfMonth };
          case 'second_income_share':
            if (!main) return none('percentage', noIncome);
            return {
              type: 'percentage',
              value: regular[1] && main.amount ? Math.round((regular[1].amount / main.amount) * 1000) / 10 : 0,
            };
          default: {
            const last =
              main &&
              (
                await c.query(
                  `SELECT max(booking_date) AS d FROM transaction WHERE user_id = $1 AND recurring_series_id = $2`,
                  [userId, main.id],
                )
              ).rows[0].d;
            return last ? { type: 'number', value: diffDays(today, last) } : none('number', noIncome);
          }
        }
      }
      case 'fixed_costs':
      case 'regular_income': {
        const args: unknown[] = [userId, n.type === 'fixed_costs' ? 'out' : 'in'];
        const scope = categoryScope(n, args, 't');
        const rows = (
          await c.query(
            `SELECT s.amount_expected::bigint AS a, s.cadence FROM recurring_series s JOIN account ac ON ac.id = s.account_id AND ac.in_free_to_spend
          LEFT JOIN category k ON k.id = s.category_id
          WHERE s.user_id = $1 AND s.status = 'active' AND s.direction = $2 ${scope}`,
            args,
          )
        ).rows;
        const perMonth: Record<string, number> = {
          weekly: 52 / 12,
          biweekly: 26 / 12,
          four_weekly: 13 / 12,
          monthly: 1,
          bimonthly: 1 / 2,
          quarterly: 1 / 3,
          half_yearly: 1 / 6,
          yearly: 1 / 12,
        };
        return money(Math.round(rows.reduce((t, r) => t + Math.abs(Number(r.a)) * (perMonth[r.cadence] ?? 1), 0)));
      }
      case 'projected_spending': {
        const m = monthStart(today);
        const gap = periodGap(m, today, await dataStart(), today);
        if (gap) return none('money', gap);
        const args: unknown[] = [userId, m, today];
        const scope = categoryScope(n, args, 's');
        const spent = Number(
          (
            await c.query(
              `SELECT coalesce(sum(s.amount_sum), 0)::bigint AS v FROM spend_daily s JOIN category k ON k.id = s.category_id
          WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = 'out' AND k.kind <> 'transfer' ${scope}`,
              args,
            )
          ).rows[0].v,
        );
        // How far into a month's spending you usually are on this day: rent on the 1st makes the first days heavy.
        const before: unknown[] = [userId, addMonths(m, -12), m, Number(today.slice(8))];
        const scope2 = categoryScope(n, before, 's');
        const shares = (
          await c.query(
            `SELECT sum(s.amount_sum) FILTER (WHERE extract(day FROM s.day) <= $4)::float8 / sum(s.amount_sum)::float8 AS share
          FROM spend_daily s JOIN category k ON k.id = s.category_id
          WHERE s.user_id = $1 AND s.day >= $2 AND s.day < $3 AND s.direction = 'out' AND k.kind <> 'transfer' ${scope2}
          GROUP BY date_trunc('month', s.day) HAVING sum(s.amount_sum) > 0`,
            before,
          )
        ).rows
          .map((r) => Number(r.share ?? 0))
          .sort((x, y) => x - y);
        const usual = shares.length >= 3 ? shares[Math.floor(shares.length / 2)] : 0;
        if (usual >= 0.02) return money(Math.round(spent / Math.min(1, usual)));
        return money(Math.round((spent / (diffDays(today, m) + 1)) * diffDays(addMonths(m, 1), m)));
      }
      case 'seasonal_expected':
      case 'seasonal_high':
      case 'seasonal_low': {
        const cats = chosenCategories(n);
        const { first, history } = await monthlyHistory(c, userId, today, 'out', cats.length ? cats : undefined);
        if (!history.length) return none('money', await noFullMonth());
        const f = seasonalForecast(history, first, 1).forecast[0];
        return money(n.type === 'seasonal_expected' ? f.expected : n.type === 'seasonal_high' ? f.high : f.low);
      }
      case 'bill_covers': {
        const outcome = String(n.params?.outcome ?? 'any');
        if (!(outcome in COVER_OUTCOMES)) throw new CalcError('Choose what happened to the bill');
        const { from, to } = await range(n);
        return {
          type: 'number',
          value: (
            await c.query(
              `SELECT count(*)::int AS n FROM bill_cover WHERE user_id = $1 AND created_at::date BETWEEN $2 AND $3 AND ($4 = 'any' OR outcome = $4)`,
              [userId, from, to, outcome],
            )
          ).rows[0].n,
        };
      }
      case 'average_balance':
      case 'balance_trend': {
        const scope = String(n.params?.scope ?? 'free_to_spend');
        if (scope !== 'free_to_spend' && scope !== 'all') throw new CalcError('Choose which accounts');
        const months = n.type === 'balance_trend' ? String(n.params?.months ?? '3') : '0';
        if (n.type === 'balance_trend' && !(months in MONTHS_BACK)) throw new CalcError('Choose how many months back');
        const history = await balanceHistory(c, userId, today, (Number(months) + 1) * TREND_WINDOW, scope === 'all');
        const avg = movingAverage(history.map((d) => d.balance));
        const now = avg[avg.length - 1] ?? null;
        if (n.type === 'average_balance')
          return now === null ? none('money', 'Needs 30 days of bank data') : { type: 'money', value: now };
        // As far back as there is a 30-day average, up to the months chosen, in whole months.
        for (let m = Number(months); m >= 1; m--) {
          const before = avg[avg.length - 1 - m * TREND_WINDOW];
          if (now != null && before != null) return { type: 'money', value: Math.round((now - before) / m) };
        }
        return none('money', 'Needs 60 days of bank data, to look a month back');
      }
      case 'projected_balance': {
        const p = await projection(n);
        return money(Math.round(p[p.length - 1]));
      }
      case 'lowest_balance':
        return money(Math.round(Math.min(...(await projection(n)))));
      case 'expected_payments':
        return expected(n, -1);
      case 'expected_income':
        return expected(n, 1);
      case 'days_left':
        return { type: 'number', value: Math.max(1, diffDays(await untilIncome(), today)) };
      case 'safety_buffer':
        return money(
          (
            await c.query(
              `SELECT coalesce((SELECT safety_buffer FROM budget_settings WHERE user_id = $1), 0)::bigint AS v`,
              [userId],
            )
          ).rows[0].v,
        );
      case 'goal_reservations': {
        // Once this payday's amounts are moved (or skipped) they are no longer in the account to keep apart.
        const last = await latestPayday(c, userId);
        if (last && last.status !== 'open') return money(0);
        return money(
          (
            await c.query(
              `SELECT coalesce(sum(monthly_reservation), 0)::bigint AS v FROM goal WHERE user_id = $1 AND status = 'active'`,
              [userId],
            )
          ).rows[0].v,
        );
      }
      case 'bill_reserve':
        return money(await billReserve(c, userId, today));
      case 'irregular_bills_monthly':
        return money((await loadBills(c, userId, today)).reduce((t, b) => t + b.monthly, 0));
      case 'payday_set_aside':
        return money((await paydayPlan(c, userId, today)).reduce((t, l) => t + l.amount, 0));
      case 'budget_amount':
      case 'budget_left':
      case 'budget_weekly':
      case 'budgets_fast': {
        const { budgets } = await loadBudgets(c, userId, today);
        if (n.type === 'budgets_fast')
          return { type: 'number', value: budgets.filter((b) => b.status !== 'on_track').length };
        const cats = chosenCategories(n);
        // A chosen category counts with the budgets set on anything below it.
        const under = (id: string) => {
          const path = categoryById(id)?.path ?? '';
          return cats.some((k) => path === k.path || path.startsWith(`${k.path}.`));
        };
        const mine = cats.length ? budgets.filter((b) => under(b.categoryId)) : budgets;
        return money(
          mine.reduce(
            (t, b) => t + (n.type === 'budget_amount' ? b.amount : n.type === 'budget_left' ? b.left : b.weekly),
            0,
          ),
        );
      }
      case 'goal_balance':
      case 'goal_target':
      case 'goal_remaining':
      case 'goal_progress':
      case 'goal_pace':
      case 'goal_expected':
      case 'goal_needed_per_month':
      case 'goal_days_left': {
        const chosen = n.params?.goal;
        if (chosen && !isUuid(chosen)) throw new CalcError('Choose a goal');
        const goals = await loadGoals(c, userId, (chosen as string | undefined) ?? ctx.goalId);
        if (chosen && !goals.length) throw new CalcError('That goal no longer exists');
        const st = goals.map((g) => ({ g, s: goalStatus(g, today) }));
        const sum = (f: (x: (typeof st)[number]) => number) => st.reduce((a, x) => a + f(x), 0);
        const pct = (a: number, b: number): Value =>
          b > 0
            ? { type: 'percentage', value: (a / b) * 100 }
            : none('percentage', goals.length ? 'Nothing is expected by now yet' : 'No goal yet');
        switch (n.type) {
          case 'goal_balance':
            return money(sum((x) => x.g.balance));
          case 'goal_target':
            return money(sum((x) => x.g.target));
          case 'goal_remaining':
            return money(sum((x) => x.s.remaining));
          case 'goal_expected':
            return money(sum((x) => x.s.expectedByNow));
          case 'goal_needed_per_month':
            return money(sum((x) => x.s.neededPerMonth));
          case 'goal_progress':
            return pct(
              sum((x) => x.g.balance),
              sum((x) => x.g.target),
            );
          case 'goal_pace':
            return pct(
              sum((x) => x.g.balance),
              sum((x) => x.s.expectedByNow),
            );
          default: {
            const open = st.filter((x) => x.s.remaining > 0);
            if (!open.length) return none('number', goals.length ? 'Every goal is reached' : 'No goal yet');
            return { type: 'number', value: Math.max(0, Math.min(...open.map((x) => x.s.daysLeft))) };
          }
        }
      }
      case 'calculation': {
        const id = n.params?.calculation;
        if (!isUuid(id)) throw new CalcError('Choose a calculation');
        if (stack.includes(id)) throw new CalcError('This calculation would use itself');
        if (stack.length > 8) throw new CalcError('Calculations are nested too deep');
        const g = await loadGraph(c, ctx.calculationsOf ?? userId, id);
        if (!g) throw new CalcError('That calculation no longer exists');
        const r = await evaluateGraph(g, dataResolver(c, userId, today, [...stack, id], ctx));
        // Without a field the calculation's result; with one, that named output.
        const field = n.params?.field;
        if (field && field !== 'result') {
          const f = r.fields[String(field)];
          if (!f) throw new CalcError(`That calculation has no output "${String(field)}"`);
          if (!f.value) throw new CalcError(`Its output "${String(field)}" has a problem`);
          return f.value;
        }
        if (!r.result.value) throw new CalcError('The calculation it uses has a problem');
        return r.result.value;
      }
    }
    throw new CalcError('Unknown block');
  };
}

export async function loadGraph(c: Client, userId: string, calculationId: string): Promise<Graph | null> {
  const r = await c.query(
    `SELECT v.graph FROM calculation k JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version
     WHERE k.id = $1 AND k.status = 'active' AND (k.owner_user_id IS NULL OR k.owner_user_id = $2)`,
    [calculationId, userId],
  );
  return r.rows[0]?.graph ?? null;
}

/** True when saving `graph` as calculation `selfId` would make a calculation depend on itself. */
export async function wouldCycle(c: Client, userId: string, selfId: string, graph: Graph): Promise<boolean> {
  const seen = new Set<string>();
  const walk = async (g: Graph): Promise<boolean> => {
    for (const ref of referencedCalculations(g)) {
      if (ref === selfId) return true;
      if (seen.has(ref)) continue;
      seen.add(ref);
      const next = await loadGraph(c, userId, ref);
      if (next && (await walk(next))) return true;
    }
    return false;
  };
  return walk(graph);
}
