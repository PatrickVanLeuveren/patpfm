import type { Client } from './db.js';
import { addDays, addMonths, diffDays, median, nextBankingDay, previousBankingDay, toDate, type Day } from './dates.js';
import { msg, t } from './i18n.js';
import { UNKNOWN_MERCHANT } from './reference.js';
import { stat } from './runlog.js';

/** SQL for a pattern's name (patterns as s, their merchant as m): a transfer between own accounts, the name the user gave it, or the merchant. */
export const SERIES_NAME = `CASE WHEN s.type = 'transfer' THEN (CASE WHEN s.direction = 'in' THEN 'Transfer from own account' ELSE 'Transfer to own account' END) WHEN s.manual THEN s.label ELSE coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Unknown') END`;

/** The names the queries give to what has none of its own: texts of the app, so they follow the language. */
const GIVEN_NAMES = new Set([
  msg('Transfer from own account'),
  msg('Transfer to own account'),
  msg('Unknown'),
  msg('Planned'),
  msg('A payment'),
]);
/** A name as a query gave it (`SERIES_NAME`, 'Planned'), in the running language; a name of the user or a merchant stays as it is. */
export const givenName = <T extends string | null>(name: T): T => (name && GIVEN_NAMES.has(name) ? (t(name) as T) : name);

export type Cadence = 'weekly' | 'four_weekly' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';

/**
 * The categories of fixed costs: housing, phone, insurance, childcare, car insurance and road tax,
 * subscriptions, loans and taxes. A payment in one of them, or to a merchant marked as a subscription,
 * is a fixed cost even before it belongs to a pattern, so it never counts as everyday spending; and two
 * monthly payments of one make a pattern (see `detectSeries`), where other payments need three.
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
/** SQL: whether a payment is a fixed cost by its category (as `k`) or its merchant (as `m`). */
export const FIXED_COST_SQL = `(coalesce(k.path <@ ARRAY[${FIXED_COST_CATEGORIES.map((p) => `'${p}'`).join(', ')}]::ltree[], false) OR coalesce(m.is_subscription, false))`;
/** The income that, like a fixed cost, makes a pattern after two monthly payments: a salary and benefits. */
export const STEADY_INCOME_CATEGORIES = ['income.salary', 'income.benefits'];
/**
 * SQL: whether two monthly payments of this kind are enough for a pattern: a fixed cost going out or a
 * steady income coming in, and not money moving between your own accounts.
 */
const TWO_ARE_ENOUGH_SQL = `(((${FIXED_COST_SQL} AND t.amount < 0) OR (coalesce(k.path <@ ARRAY[${STEADY_INCOME_CATEGORIES.map((p) => `'${p}'`).join(', ')}]::ltree[], false) AND t.amount > 0)) AND NOT t.is_internal_transfer)`;
/**
 * SQL (patterns as `s`): a monthly fixed cost or income found after two payments, that no third payment and no
 * user confirmed yet. It is predicted like any pattern, but never reported as missed: when the third
 * payment does not come, the pattern stops without a word.
 */
export const SEEN_TWICE_SQL = `(s.cadence = 'monthly' AND s.occurrences < 3 AND NOT s.manual AND NOT s.confirmed_by_user)`;

const CADENCES: { cadence: Cadence; days: number; tolerance: number; min: number }[] = [
  { cadence: 'weekly', days: 7, tolerance: 1, min: 5 },
  { cadence: 'four_weekly', days: 28, tolerance: 1, min: 4 },
  { cadence: 'monthly', days: 30.4, tolerance: 4, min: 3 },
  { cadence: 'quarterly', days: 91.3, tolerance: 7, min: 3 },
  { cadence: 'half_yearly', days: 182.6, tolerance: 10, min: 2 },
  { cadence: 'yearly', days: 365.25, tolerance: 14, min: 2 },
];

/** What happens when the day a payment is meant for is not a banking day. */
export type DayRule = 'none' | 'before' | 'after';
export const applyDayRule = (d: Day, rule: DayRule): Day =>
  rule === 'before' ? previousBankingDay(d) : rule === 'after' ? nextBankingDay(d) : d;
const MONTHS: Partial<Record<Cadence, number>> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 };

/** The day of the month the date belongs to under a rule: the Friday the 23rd can stand for the 25th. */
export function nominalFor(date: Day, day: number, rule: DayRule): Day | null {
  for (const m of [0, 1, -1]) {
    const n = addMonths(date.slice(0, 8) + '01', m, day);
    if (applyDayRule(n, rule) === date) return n;
  }
  return null;
}

/**
 * Finds the fixed day of the month behind a series of dates, and whether it moves to the banking day
 * before (a salary) or after (a collection) when it falls in a weekend or on a bank holiday.
 * Without evidence either way (the day never fell on a non-banking day), income is assumed to come
 * earlier and a payment to go later. Dates that stayed on a weekend show that it does not move.
 */
export function dayPattern(dates: Day[], direction: 'in' | 'out'): { day: number; rule: DayRule; fit: number } | null {
  const recent = dates.slice(-12);
  if (recent.length < 3) return null;
  const order: DayRule[] = direction === 'in' ? ['before', 'after', 'none'] : ['after', 'before', 'none'];
  let best: { day: number; rule: DayRule; hits: number } | null = null;
  for (const rule of order) {
    for (let day = 1; day <= 31; day++) {
      const hits = recent.filter((d) => nominalFor(d, day, rule)).length;
      if (!best || hits > best.hits) best = { day, rule, hits };
    }
  }
  const fit = best!.hits / recent.length;
  return fit >= 0.6 ? { day: best!.day, rule: best!.rule, fit } : null;
}

export interface Occurrence {
  id: string;
  date: Day;
  amount: number; // signed minor units
}

export interface DetectedSeries {
  cadence: Cadence;
  direction: 'in' | 'out';
  amountExpected: number; // absolute
  amountMin: number;
  amountMax: number;
  lastSeen: Day;
  nextExpected: Day;
  /** The fixed day of the month and how it moves around non-banking days, when the dates show one. */
  dayOfMonth: number | null;
  dayRule: DayRule;
  /** The date the next payment is meant for, before it is moved to a banking day. */
  nextNominal: Day | null;
  occurrences: number;
  confidence: number;
  status: 'active' | 'candidate' | 'ended';
  /** A monthly fixed cost or steady income found after two payments: not confirmed by a third yet. */
  seenTwice: boolean;
  transactionIds: string[];
}

export function nextDate(from: Day, cadence: Cadence, dayOfMonth?: number): Day {
  switch (cadence) {
    case 'weekly':
      return addDays(from, 7);
    case 'four_weekly':
      return addDays(from, 28);
    case 'monthly':
      return addMonths(from, 1, dayOfMonth);
    case 'quarterly':
      return addMonths(from, 3, dayOfMonth);
    case 'half_yearly':
      return addMonths(from, 6, dayOfMonth);
    case 'yearly':
      return addMonths(from, 12, dayOfMonth);
  }
}

/**
 * Looks for a regular rhythm in the payments of one counterparty on one account.
 * A series needs evenly spaced occurrences; the amount may drift (energy, price increases).
 * With `twoAreEnough` (the payments are a fixed cost: rent, an insurance, a subscription; or a salary or
 * benefit), two monthly payments of nearly the same amount are enough; on the example data the third
 * came as predicted 97 times out of 100 for fixed costs, 100 for benefits and 80 for salaries (of the
 * others, most came on the day at another amount: holiday pay, a job with changing hours). Such a pattern stops as soon as its third payment is late, unless `confirmed`
 * (the user said it is a pattern).
 */
export function detectSeries(
  input: Occurrence[],
  today: Day,
  opts: { twoAreEnough?: boolean; confirmed?: boolean } = {},
): DetectedSeries | null {
  let occ = [...input].sort((a, b) => a.date.localeCompare(b.date));
  if (occ.length < 2) return null;
  let gaps = occ.slice(1).map((o, i) => diffDays(o.date, occ[i].date));
  const rhythm = () => {
    const typical = median(gaps);
    return CADENCES.find((x) => Math.abs(typical - x.days) <= x.tolerance);
  };
  let c = rhythm();
  if (!c) return null;
  // An extra bill from the same counterparty in between (a deductible bill from the health insurer, a yearly
  // settlement) is not part of the rhythm: of two payments going out closer than half a period, the one
  // nearer the usual amount stays.
  if (occ.every((o) => o.amount < 0)) {
    const usual = median(occ.map((o) => -o.amount)),
      kept: Occurrence[] = [];
    for (const o of occ) {
      const prev = kept[kept.length - 1];
      if (prev && diffDays(o.date, prev.date) < c.days / 2) {
        if (Math.abs(-o.amount - usual) < Math.abs(-prev.amount - usual)) kept[kept.length - 1] = o;
      } else kept.push(o);
    }
    if (kept.length < occ.length) {
      // The extra bill shortened the typical gap: find the rhythm again without it.
      occ = kept;
      gaps = occ.slice(1).map((o, i) => diffDays(o.date, occ[i].date));
      c = rhythm();
      if (!c) return null;
    }
  }
  // Two payments of a fixed cost or a salary a month apart: monthly, also when the month was February (28 days,
  // which on its own looks four-weekly).
  const monthly = CADENCES.find((x) => x.cadence === 'monthly')!;
  const seenTwice =
    !!opts.twoAreEnough &&
    occ.length === 2 &&
    (occ.every((o) => o.amount < 0) || occ.every((o) => o.amount > 0)) &&
    Math.abs(gaps[0] - monthly.days) <= monthly.tolerance;
  if (seenTwice) c = monthly;
  if (occ.length < c.min && !seenTwice) return null;
  const regular = gaps.filter((g) => Math.abs(g - c.days) <= c.tolerance + 1).length / gaps.length;
  if (regular < 0.75) return null;

  const recent = occ.slice(-6).map((o) => Math.abs(o.amount));
  const expected =
    c.cadence === 'monthly' || c.cadence === 'weekly' || c.cadence === 'four_weekly'
      ? median(recent.slice(-3))
      : recent[recent.length - 1];
  const spread = expected ? (Math.max(...recent) - Math.min(...recent)) / expected : 1;
  // Two payments only count when the amounts are within a tenth of each other.
  if (seenTwice && spread > 0.1) return null;
  const last = occ[occ.length - 1];
  // The day of the month: the middle one of the recent payments; of two, the last (the middle of the
  // 31st and the 1st would be the 16th).
  const dom =
    c.days > 28
      ? occ.length < 3
        ? toDate(last.date).getUTCDate()
        : median(occ.slice(-6).map((o) => toDate(o.date).getUTCDate()))
      : undefined;
  // A fixed day that moves around weekends and holidays: predict from the day it is meant for.
  const pattern = MONTHS[c.cadence]
    ? dayPattern(
        occ.map((o) => o.date),
        last.amount < 0 ? 'out' : 'in',
      )
    : null;
  const nominalLast = pattern && (nominalFor(last.date, pattern.day, pattern.rule) ?? null);
  const nextNominal = pattern && nominalLast ? addMonths(nominalLast, MONTHS[c.cadence]!, pattern.day) : null;
  const next = nextNominal ? applyDayRule(nextNominal, pattern!.rule) : nextDate(last.date, c.cadence, dom);
  const countScore = Math.min(1, occ.length / (c.min + 3));
  const confidence = Math.round((0.5 * regular + 0.3 * countScore + 0.2 * Math.max(0, 1 - spread)) * 100) / 100;
  // More than one and a half cycle without a payment: it has stopped. Seen twice (and not confirmed by
  // the user): as soon as the third is more than the tolerance late.
  const ended =
    seenTwice && !opts.confirmed
      ? diffDays(today, next) > c.tolerance + 1
      : diffDays(today, last.date) > c.days * 1.5 + c.tolerance;
  return {
    cadence: c.cadence,
    direction: last.amount < 0 ? 'out' : 'in',
    amountExpected: expected,
    amountMin: Math.min(...recent),
    amountMax: Math.max(...recent),
    lastSeen: last.date,
    nextExpected: next,
    dayOfMonth: nextNominal ? pattern!.day : null,
    dayRule: nextNominal ? pattern!.rule : 'none',
    nextNominal,
    occurrences: occ.length,
    confidence,
    // Two sightings of a yearly payment are only convincing when the amounts are close (a tax bill, not a holiday).
    status: ended ? 'ended' : confidence >= 0.7 && !(occ.length <= 2 && spread > 0.1) ? 'active' : 'candidate',
    seenTwice,
    transactionIds: occ.map((o) => o.id),
  };
}

const TYPE_BY_ROOT: Record<string, string> = {
  income: 'income',
  living: 'fixed cost',
  transport: 'fixed cost',
  finance: 'fixed cost',
  leisure: 'subscription',
  transfers: 'transfer',
  investing: 'investment',
};

/**
 * SQL (transactions as `t`): the name payments without a known merchant are told apart by, as the
 * grouping in `refreshRecurring` works it out (upper case, without numbers); '' with a known merchant.
 * It only narrows what is read. Where the database and the code disagree on a name (upper case of a
 * rare letter), a pattern may wait for the full look of the next day.
 */
const WHO_SQL = `CASE WHEN t.merchant_id = '${UNKNOWN_MERCHANT}' THEN btrim(regexp_replace(upper(coalesce(t.counterparty_name, t.description)), '[0-9]+', '', 'g'), E' \\t\\n\\r\\f\\v') ELSE '' END`;

/**
 * Notes that transactions came in or changed for these counterparties, so the next detection with
 * `onlyNew` looks at them. Called by whatever stores transactions, in the same database transaction.
 */
export async function markForDetection(c: Pick<Client, 'query'>, userId: string, transactionIds: string[]) {
  if (!transactionIds.length) return;
  await c.query(
    `INSERT INTO recurring_dirty (user_id, account_id, merchant_id, label)
     SELECT DISTINCT t.user_id, t.account_id, t.merchant_id, ${WHO_SQL} FROM transaction t WHERE t.user_id = $1 AND t.id = ANY($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [userId, transactionIds],
  );
}

/**
 * Runs detection and stores the outcome. Returns what changed.
 *
 * A pattern is found in the payments of one counterparty on one account, so new transactions can
 * only change the patterns of their own counterparties. With `onlyNew` only those are read and
 * looked at again (see `markForDetection`): the work no longer grows with the user's history.
 * Without it the whole ledger is looked at: when the day changed (a pattern can end because its
 * payment did not come) and after anything else that moves transactions between counterparties.
 */
export async function refreshRecurring(c: Client, userId: string, today: Day, opts: { onlyNew?: boolean } = {}) {
  const marked = (
    await c.query(`DELETE FROM recurring_dirty WHERE user_id = $1 RETURNING account_id, merchant_id, label`, [userId])
  ).rows;
  const only = !!opts.onlyNew;
  const { rows } = await c.query(
    `SELECT t.id, t.account_id, t.merchant_id, t.category_id, t.booking_date, t.amount, t.currency,
            t.counterparty_name, t.description, t.is_internal_transfer, split_part(k.path::text, '.', 1) AS root,
            ${TWO_ARE_ENOUGH_SQL} AS two_are_enough
     FROM transaction t JOIN category k ON k.id = t.category_id LEFT JOIN merchant m ON m.id = t.merchant_id
     WHERE t.user_id = $1 AND t.status = 'booked'
       AND ($2::uuid[] IS NULL OR (t.account_id, t.merchant_id, ${WHO_SQL}) IN (SELECT * FROM unnest($2::uuid[], $3::uuid[], $4::text[])))
     ORDER BY t.booking_date`,
    [
      userId,
      only ? marked.map((d) => d.account_id) : null,
      only ? marked.map((d) => d.merchant_id) : null,
      only ? marked.map((d) => d.label) : null,
    ],
  );
  stat('transactionsRead', rows.length);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const who =
      r.merchant_id !== UNKNOWN_MERCHANT
        ? r.merchant_id
        : `d:${(r.counterparty_name ?? r.description).toUpperCase().replace(/\d+/g, '').trim()}`;
    const key = `${r.account_id}|${who}|${r.amount < 0 ? 'out' : 'in'}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
  }
  const existing = await c.query(
    `SELECT id, account_id, merchant_id, direction, label, status, confirmed_by_user, ${SEEN_TWICE_SQL} AS seen_twice
     FROM recurring_series s WHERE user_id = $1 AND NOT manual`,
    [userId],
  );
  // Patterns the user added keep their rhythm: the next date moves on once it has passed.
  const manual = await c.query(
    `SELECT id, next_expected, cadence FROM recurring_series WHERE user_id = $1 AND manual AND status = 'active' AND next_expected < $2`,
    [userId, today],
  );
  for (const m of manual.rows) {
    let next: Day = m.next_expected;
    while (next < today) next = nextDate(next, m.cadence);
    await c.query(`UPDATE recurring_series SET next_expected = $2, last_seen = $3, updated_at = now() WHERE id = $1`, [
      m.id,
      next,
      m.next_expected,
    ]);
  }
  // With `onlyNew`, only the patterns of the counterparties that were read are looked at.
  const byKey = new Map(
    existing.rows
      .map(
        (r) =>
          [
            `${r.account_id}|${r.merchant_id !== UNKNOWN_MERCHANT ? r.merchant_id : `d:${r.label}`}|${r.direction}`,
            r,
          ] as [string, (typeof existing.rows)[number]],
      )
      .filter(([key]) => !only || groups.has(key)),
  );
  const changes = { detected: 0, ended: 0 };
  stat('groupsExamined', groups.size);
  const found = new Set<string>();

  for (const [key, g] of groups) {
    const s = detectSeries(
      g.map((r) => ({ id: r.id, date: r.booking_date, amount: r.amount })),
      today,
      { twoAreEnough: g[g.length - 1].two_are_enough, confirmed: byKey.get(key)?.confirmed_by_user },
    );
    const prev = byKey.get(key);
    if (!s) continue;
    found.add(key);
    // Two payments whose third never came were no pattern: nothing to keep of them.
    if (!prev && s.seenTwice && s.status === 'ended') continue;
    stat('patternsFound', 1);
    const lastRow = g[g.length - 1];
    const label = key.split('|')[1].startsWith('d:') ? key.split('|')[1].slice(2) : null;
    let status: string = s.status;
    if (prev && ['rejected', 'paused'].includes(prev.status)) status = prev.status;
    else if (prev?.confirmed_by_user && s.status === 'candidate') status = 'active';
    let id: string;
    if (prev) {
      id = prev.id;
      if (prev.status !== 'ended' && status === 'ended') changes.ended++;
      await c.query(
        `UPDATE recurring_series SET cadence=$2, amount_expected=$3, amount_min=$4, amount_max=$5, next_expected=$6, last_seen=$7,
                occurrences=$8, confidence=$9, status=$10, category_id=$11, day_of_month=$12, day_rule=$13, next_nominal=$14, updated_at=now() WHERE id=$1`,
        [
          id,
          s.cadence,
          s.amountExpected,
          s.amountMin,
          s.amountMax,
          s.nextExpected,
          s.lastSeen,
          s.occurrences,
          s.confidence,
          status,
          lastRow.category_id,
          s.dayOfMonth,
          s.dayRule,
          s.nextNominal,
        ],
      );
    } else {
      if (status !== 'ended') changes.detected++;
      const ins = await c.query(
        `INSERT INTO recurring_series (user_id, account_id, merchant_id, category_id, type, direction, cadence, amount_expected,
                amount_min, amount_max, currency, next_expected, last_seen, occurrences, confidence, status, label, day_of_month, day_rule, next_nominal)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
        [
          userId,
          lastRow.account_id,
          lastRow.merchant_id,
          lastRow.category_id,
          lastRow.is_internal_transfer ? 'transfer' : (TYPE_BY_ROOT[lastRow.root] ?? 'other'),
          s.direction,
          s.cadence,
          s.amountExpected,
          s.amountMin,
          s.amountMax,
          lastRow.currency,
          s.nextExpected,
          s.lastSeen,
          s.occurrences,
          s.confidence,
          status,
          label,
          s.dayOfMonth,
          s.dayRule,
          s.nextNominal,
        ],
      );
      id = ins.rows[0].id;
    }
    await c.query(
      `UPDATE transaction SET recurring_series_id = $3 WHERE user_id = $1 AND id = ANY($2::uuid[]) AND recurring_series_id IS DISTINCT FROM $3`,
      [userId, s.transactionIds, id],
    );
  }
  // A pattern seen twice whose payments no longer make a rhythm (the third came at another time) has
  // stopped: it is not kept predicting from two payments. Other patterns keep what was last found.
  for (const [key, prev] of byKey)
    if (!found.has(key) && prev.seen_twice && prev.status === 'active') {
      await c.query(`UPDATE recurring_series SET status = 'ended', updated_at = now() WHERE id = $1`, [prev.id]);
      changes.ended++;
    }
  return changes;
}
