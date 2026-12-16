/**
 * Trips: a name and its days. Payments made on those days get the trip's tag by themselves, so the
 * trip starts and ends without the user doing anything; fixed costs and money between own accounts
 * stay out. The tag is an ordinary tag: put it on a ticket booked months ahead and it counts, take
 * it off a payment on one of the days and it stays off. The summary is what carries the tag.
 */
import { addDays, diffDays, type Day } from './dates.js';
import type { Client } from './db.js';
import { cleanTags } from './plans.js';
import { t } from './i18n.js';
import { categoryIcon, categoryLabel } from './reference.js';

type Db = { query: Client['query'] };

/** The longest a trip can be: three months. Longer is living somewhere, not a trip. */
export const TRIP_MAX_DAYS = 92;
/** The days at home a trip is compared with, and how many of them there must at least be. */
const USUAL_DAYS = 84;
const USUAL_AT_LEAST = 28;
/** A payment can be booked days after it was made: a trip that ended is still looked at this long. */
const BOOKED_LATER_DAYS = 14;
const MAX_TAGS = 10;

export class TripError extends Error {
  constructor(
    message: string,
    public field: 'name' | 'startsOn' | 'endsOn',
    public status: 400 | 409 = 400,
  ) {
    super(message);
  }
}

export interface TripDays {
  name: string;
  tag: string;
  startsOn: Day;
  endsOn: Day;
}
export interface TripRow extends TripDays {
  id: string;
}

/** What is accepted as a trip. The tag is the name as a tag: lower case, one space between words. */
export function readTrip(b: { name: string; startsOn: Day; endsOn: Day }): TripDays {
  const name = b.name.trim().replace(/\s+/g, ' ');
  const tag = cleanTags([name])?.[0];
  if (!tag) throw new TripError(t('Give the trip a name of at most 30 letters, digits, spaces or dashes'), 'name');
  if (b.endsOn < b.startsOn) throw new TripError(t('The last day is before the first day'), 'endsOn');
  if (diffDays(b.endsOn, b.startsOn) + 1 > TRIP_MAX_DAYS)
    throw new TripError(t('A trip is at most {days} days', { days: TRIP_MAX_DAYS }), 'endsOn');
  return { name, tag, startsOn: b.startsOn, endsOn: b.endsOn };
}

export const tripState = (t: { startsOn: Day; endsOn: Day }, today: Day) =>
  today < t.startsOn ? ('upcoming' as const) : today > t.endsOn ? ('over' as const) : ('now' as const);

const COLUMNS = `id, name, tag, starts_on AS "startsOn", ends_on AS "endsOn"`;
/** A payment that belongs to a trip by its day: money going out, not a fixed cost, not between own accounts. */
const TRIP_PAYMENT = `amount < 0 AND NOT is_internal_transfer AND recurring_series_id IS NULL AND status <> 'reversed'`;
const WITH_TAG = `(SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM unnest(array_append(tags, $2::text)) x)`;

/** Puts the trip's tag on the payments of its days that do not have it, except those the user took out. */
async function tagTrip(c: Db, userId: string, t: TripRow) {
  await c.query(
    `UPDATE transaction SET tags = ${WITH_TAG}, updated_at = now()
      WHERE user_id = $1 AND booking_date BETWEEN $3 AND $4 AND ${TRIP_PAYMENT}
        AND NOT ($2::text = ANY(tags)) AND cardinality(tags) < ${MAX_TAGS}
        AND NOT EXISTS (SELECT 1 FROM trip_left_out o WHERE o.user_id = $1 AND o.trip_id = $5 AND o.transaction_id = transaction.id)`,
    [userId, t.tag, t.startsOn, t.endsOn, t.id],
  );
}

/** A step of bringing a user up to date: payments that came in for a trip that runs, or ended not long ago. */
export async function tagTrips(c: Db, userId: string, today: Day) {
  const { rows } = await c.query<TripRow>(
    `SELECT ${COLUMNS} FROM trip WHERE user_id = $1 AND starts_on <= $2 AND ends_on >= $3`,
    [userId, today, addDays(today, -BOOKED_LATER_DAYS)],
  );
  for (const t of rows) await tagTrip(c, userId, t);
}

const totals = async (c: Db, userId: string, today: Day, only?: string) => {
  const { rows } = await c.query<TripRow & { total: number; count: number }>(
    `SELECT ${COLUMNS},
            (SELECT coalesce(sum(-t.amount - t.shared_out), 0)::bigint FROM transaction t
              WHERE t.user_id = trip.user_id AND trip.tag = ANY(t.tags) AND t.amount < 0 AND NOT t.is_internal_transfer AND t.status <> 'reversed') AS total,
            (SELECT count(*)::int FROM transaction t
              WHERE t.user_id = trip.user_id AND trip.tag = ANY(t.tags) AND t.amount < 0 AND NOT t.is_internal_transfer AND t.status <> 'reversed') AS count
       FROM trip WHERE user_id = $1 AND ($2::uuid IS NULL OR id = $2) ORDER BY starts_on DESC, name`,
    [userId, only ?? null],
  );
  return rows.map((t) => ({ ...t, days: diffDays(t.endsOn, t.startsOn) + 1, state: tripState(t, today) }));
};

export const tripsOf = (c: Db, userId: string, today: Day) => totals(c, userId, today);
export const tripOf = async (c: Db, userId: string, today: Day, id: string) =>
  (await totals(c, userId, today, id))[0] ?? null;

const sameTag = async (c: Db, userId: string, tag: string, notId?: string) =>
  (
    await c.query(`SELECT 1 FROM trip WHERE user_id = $1 AND tag = $2 AND ($3::uuid IS NULL OR id <> $3)`, [
      userId,
      tag,
      notId ?? null,
    ])
  ).rowCount;

const sameName = () => t('You already have a trip with this name');

export async function addTrip(c: Db, userId: string, trip: TripDays) {
  const t = trip;
  if (await sameTag(c, userId, trip.tag)) throw new TripError(sameName(), 'name', 409);
  const { rows } = await c.query<{ id: string }>(
    `INSERT INTO trip (user_id, name, tag, starts_on, ends_on) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, t.name, t.tag, t.startsOn, t.endsOn],
  );
  await tagTrip(c, userId, { ...t, id: rows[0].id });
  return rows[0].id;
}

/**
 * Other days or another name. Payments of the days that are no longer part of the trip lose the
 * tag; a payment outside the old days that the user tagged by hand keeps it. Returns false when
 * the trip is not the user's.
 */
export async function changeTrip(c: Db, userId: string, id: string, t: TripDays) {
  const { rows } = await c.query<TripRow>(`SELECT ${COLUMNS} FROM trip WHERE user_id = $1 AND id = $2 FOR UPDATE`, [
    userId,
    id,
  ]);
  const was = rows[0];
  if (!was) return false;
  if (await sameTag(c, userId, t.tag, id)) throw new TripError(sameName(), 'name', 409);
  await c.query(
    `UPDATE transaction SET tags = array_remove(tags, $2), updated_at = now()
      WHERE user_id = $1 AND $2 = ANY(tags) AND booking_date BETWEEN $3 AND $4 AND NOT (booking_date BETWEEN $5 AND $6)`,
    [userId, was.tag, was.startsOn, was.endsOn, t.startsOn, t.endsOn],
  );
  if (was.tag !== t.tag)
    await c.query(
      `UPDATE transaction SET tags = (SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') FROM unnest(array_replace(tags, $2, $3)) x), updated_at = now()
        WHERE user_id = $1 AND $2 = ANY(tags)`,
      [userId, was.tag, t.tag],
    );
  await c.query(`UPDATE trip SET name = $3, tag = $4, starts_on = $5, ends_on = $6 WHERE user_id = $1 AND id = $2`, [
    userId,
    id,
    t.name,
    t.tag,
    t.startsOn,
    t.endsOn,
  ]);
  await tagTrip(c, userId, { ...t, id });
  return true;
}

/** The trip goes, and its tag with it: the payments stay as they are otherwise. */
export async function removeTrip(c: Db, userId: string, id: string) {
  const { rows } = await c.query<{ tag: string }>(`DELETE FROM trip WHERE user_id = $1 AND id = $2 RETURNING tag`, [
    userId,
    id,
  ]);
  if (!rows[0]) return false;
  await c.query(
    `UPDATE transaction SET tags = array_remove(tags, $2), updated_at = now() WHERE user_id = $1 AND $2 = ANY(tags)`,
    [userId, rows[0].tag],
  );
  return true;
}

/**
 * The user changed the tags of a payment by hand. Where it falls in the days of a trip and no longer
 * carries that trip's tag, it is remembered as taken out, so the tag does not come back; with the
 * tag (put back) that is forgotten.
 */
export async function tripTagsChanged(c: Db, userId: string, transactionId: string, tags: string[]) {
  const { rows } = await c.query<{ id: string; tag: string }>(
    `SELECT p.id, p.tag FROM trip p JOIN transaction t ON t.user_id = p.user_id AND t.booking_date BETWEEN p.starts_on AND p.ends_on
      WHERE p.user_id = $1 AND t.id = $2`,
    [userId, transactionId],
  );
  for (const p of rows)
    if (tags.includes(p.tag))
      await c.query(`DELETE FROM trip_left_out WHERE user_id = $1 AND trip_id = $2 AND transaction_id = $3`, [
        userId,
        p.id,
        transactionId,
      ]);
    else
      await c.query(
        `INSERT INTO trip_left_out (user_id, trip_id, transaction_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [userId, p.id, transactionId],
      );
}

export interface Slice {
  id: string;
  day: Day;
  categoryId: string;
  spent: number;
  name: string;
}

/** The summary of a trip from what was paid for it: pure, so it can be tested without a database. */
export function summarise(
  t: { startsOn: Day; endsOn: Day },
  today: Day,
  slices: Slice[],
  usualPerDay: number | null,
  label: (categoryId: string) => { category: string; icon: string },
) {
  const sum = (xs: Slice[]) => xs.reduce((a, s) => a + s.spent, 0);
  const during = slices.filter((s) => s.day >= t.startsOn && s.day <= t.endsOn);
  const last = today < t.endsOn ? today : t.endsOn;
  const passed = diffDays(last, t.startsOn) + 1;
  const perCategory = new Map<string, number>();
  for (const s of slices) perCategory.set(s.categoryId, (perCategory.get(s.categoryId) ?? 0) + s.spent);
  const perDay = new Map<Day, number>();
  for (const s of during) perDay.set(s.day, (perDay.get(s.day) ?? 0) + s.spent);
  const perPayment = new Map<string, { id: string; day: Day; name: string; amount: number }>();
  for (const s of slices) {
    const p = perPayment.get(s.id) ?? { id: s.id, day: s.day, name: s.name, amount: 0 };
    p.amount += s.spent;
    perPayment.set(s.id, p);
  }
  return {
    before: sum(slices.filter((s) => s.day < t.startsOn)),
    during: sum(during),
    after: sum(slices.filter((s) => s.day > t.endsOn)),
    perDay: passed > 0 ? Math.round(sum(during) / passed) : null,
    usualPerDay,
    categories: [...perCategory]
      .map(([categoryId, amount]) => ({ categoryId, ...label(categoryId), amount }))
      .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category)),
    byDay: Array.from({ length: Math.max(0, passed) }, (_, i) => addDays(t.startsOn, i)).map((day) => ({
      day,
      amount: perDay.get(day) ?? 0,
    })),
    payments: [...perPayment.values()].sort((a, b) => b.amount - a.amount || a.day.localeCompare(b.day)).slice(0, 5),
  };
}

/** The trip with its summary; null when it is not the user's. */
export async function tripSummary(c: Db, userId: string, today: Day, id: string) {
  const trip = await tripOf(c, userId, today, id);
  if (!trip) return null;
  const { rows: slices } = await c.query<Slice>(
    `SELECT s.transaction_id AS id, s.booking_date AS day, s.category_id AS "categoryId", s.spent::bigint AS spent,
            coalesce(nullif(s.counterparty_name, ''), s.description) AS name
       FROM spend_slice s JOIN transaction t ON t.user_id = s.user_id AND t.id = s.transaction_id AND t.booking_date = s.booking_date
      WHERE s.user_id = $1 AND $2 = ANY(t.tags) AND s.spent > 0 AND NOT s.is_internal_transfer AND s.status <> 'reversed'`,
    [userId, trip.tag],
  );
  // A day at home: the same kind of payments, over the twelve weeks before the trip, without what belongs to it.
  const from = addDays(trip.startsOn, -USUAL_DAYS);
  const { rows } = await c.query<{ spent: number; first: Day | null }>(
    `SELECT coalesce(sum(-amount - shared_out) FILTER (WHERE ${TRIP_PAYMENT} AND NOT ($2 = ANY(tags))), 0)::bigint AS spent,
            (SELECT min(booking_date) FROM transaction WHERE user_id = $1) AS first
       FROM transaction WHERE user_id = $1 AND booking_date >= $3 AND booking_date < $4`,
    [userId, trip.tag, from, trip.startsOn],
  );
  const first = rows[0].first;
  const days = first && first < trip.startsOn ? Math.min(USUAL_DAYS, diffDays(trip.startsOn, first)) : 0;
  const usual = days >= USUAL_AT_LEAST ? Math.round(rows[0].spent / days) : null;
  return {
    trip,
    ...summarise(trip, today, slices, usual, (k) => ({ category: categoryLabel(k), icon: categoryIcon(k) })),
  };
}
