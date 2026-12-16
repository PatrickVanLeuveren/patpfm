/**
 * The review of a month or a year: what came in and went out, where it went, what stood out, and
 * the same in a few lines without amounts, to show to others. Calendar months and years, because
 * that is what "November" and "2026" mean to the people it is shown to.
 */
import { addDays, addMonths, diffDays, toDate, type Day } from './dates.js';
import type { Client } from './db.js';
import { plural, t } from './i18n.js';
import { locale } from './language.js';
import { categoryById, categoryIcon, categoryName } from './reference.js';
import { money0 } from './values.js';

type Db = Pick<Client, 'query'>;

export interface Period {
  id: string;
  kind: 'month' | 'year';
  label: string;
  from: Day;
  /** The last day counted: the end of the period, or today while it runs. */
  to: Day;
  complete: boolean;
}

const monthLabel = (m: Day) =>
  toDate(m).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (d: Day) =>
  toDate(d).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** The period of an id (2026-11 or 2026), cut off at today; null when it is no month or year, or lies ahead. */
export function periodOf(id: string, today: Day): Period | null {
  const m = /^(\d{4})(?:-(\d{2}))?$/.exec(id);
  if (!m || (m[2] && (m[2] < '01' || m[2] > '12'))) return null;
  const kind = m[2] ? ('month' as const) : ('year' as const);
  const from = (m[2] ? `${m[1]}-${m[2]}-01` : `${m[1]}-01-01`) as Day;
  if (from > today) return null;
  const end = addDays(addMonths(from, kind === 'month' ? 1 : 12), -1);
  return {
    id,
    kind,
    label: kind === 'month' ? monthLabel(from) : m[1],
    from,
    to: end > today ? today : end,
    complete: end <= today,
  };
}

/** The period before, of the same kind. */
export const before = (p: Period): { label: string; from: Day; to: Day } => {
  const from = addMonths(p.from, p.kind === 'month' ? -1 : -12);
  // A running period is compared with the same stretch of the one before.
  const to = p.complete ? addDays(p.from, -1) : addDays(from, diffDays(p.to, p.from));
  return { label: p.kind === 'month' ? monthLabel(from) : from.slice(0, 4), from, to };
};

/** The review a user opens first: the last month that is complete. */
export const lastMonth = (today: Day) => addMonths((today.slice(0, 8) + '01') as Day, -1).slice(0, 7);

export interface Figures {
  income: number;
  spent: number;
  previous: { label: string; spent: number } | null;
  payments: number;
  noSpendDays: number;
  fixed: number;
  categories: { name: string; icon: string; amount: number }[];
  merchants: { name: string; amount: number; count: number }[];
  biggest: { id: string; name: string; day: Day; amount: number } | null;
  busiestDay: { day: Day; amount: number } | null;
  months: { month: Day; income: number; spent: number }[];
  trips: { id: string; name: string; total: number }[];
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/**
 * What stands out, twice: with amounts for the user, and without for others. Pure, so it can be
 * tested without a database.
 */
export function tell(p: Period, f: Figures) {
  const kept = f.income - f.spent;
  const keptPct = f.income > 0 ? Math.round((kept / f.income) * 100) : null;
  const changePct =
    f.previous && f.previous.spent > 0 ? Math.round(((f.spent - f.previous.spent) / f.previous.spent) * 100) : null;
  const fixedPct = pct(f.fixed, f.spent);
  const categories = f.categories.slice(0, 5).map((c) => ({ ...c, sharePct: pct(c.amount, f.spent) ?? 0 }));
  const highlights: string[] = [];
  const share: string[] = [];
  // The month without its year ("November"), or the year.
  const period = p.kind === 'month' ? p.label.split(' ')[0] : p.label;
  if (f.income > 0 && keptPct !== null) {
    if (kept >= 0) {
      highlights.push(
        t('In {period} you kept {kept} of the {income} that came in: {pct}%.', {
          period,
          kept: money0(kept),
          income: money0(f.income),
          pct: keptPct,
        }),
      );
      share.push(t('I kept {pct}% of what came in', { pct: keptPct }));
    } else highlights.push(t('In {period} {amount} more went out than came in.', { period, amount: money0(-kept) }));
  }
  if (changePct !== null && f.previous && Math.abs(changePct) >= 3) {
    const vars = { amount: money0(f.spent), pct: Math.abs(changePct), previous: f.previous.label };
    highlights.push(
      changePct > 0
        ? t('You spent {amount}, {pct}% more than in {previous}.', vars)
        : t('You spent {amount}, {pct}% less than in {previous}.', vars),
    );
    if (changePct < 0) share.push(t('Spent {pct}% less than in {previous}', vars));
  } else if (f.spent > 0) highlights.push(t('You spent {amount}.', { amount: money0(f.spent) }));
  const top = categories[0];
  if (top) {
    highlights.push(
      t('Most went to {category}: {amount}, {pct}% of your spending.', {
        category: top.name,
        amount: money0(top.amount),
        pct: top.sharePct,
      }),
    );
    share.push(t('Most went to {icon} {category}: {pct}%', { icon: top.icon, category: top.name, pct: top.sharePct }));
  }
  const shop = f.merchants[0];
  if (shop && shop.count > 1) {
    highlights.push(
      t('You paid {name} {count} times, {amount} together.', {
        name: shop.name,
        count: shop.count,
        amount: money0(shop.amount),
      }),
    );
    share.push(`${shop.count}× ${shop.name}`);
  }
  // A period without a payment has nothing to say about days without one.
  if (f.noSpendDays > 0 && f.payments > 0) {
    highlights.push(
      plural(
        f.noSpendDays,
        'On {n} day you spent nothing apart from fixed costs.',
        'On {n} days you spent nothing apart from fixed costs.',
      ),
    );
    share.push(plural(f.noSpendDays, '{n} day without spending', '{n} days without spending'));
  }
  if (f.busiestDay)
    highlights.push(
      t('Your most expensive day was {day}: {amount}.', {
        day: dayLabel(f.busiestDay.day),
        amount: money0(f.busiestDay.amount),
      }),
    );
  if (f.biggest)
    highlights.push(
      t('Your largest payment: {amount} to {name}.', { amount: money0(f.biggest.amount), name: f.biggest.name }),
    );
  if (p.kind === 'year' && f.months.some((m) => m.spent > 0)) {
    // The month that is still running is not compared: it is not a whole month yet.
    const running = p.complete ? null : ((p.to.slice(0, 8) + '01') as Day);
    const spending = f.months.filter((m) => m.spent > 0 && m.month !== running);
    const high = spending.reduce((a, b) => (b.spent > a.spent ? b : a));
    const low = spending.reduce((a, b) => (b.spent < a.spent ? b : a));
    if (spending.length > 1 && high.month !== low.month) {
      const name = (m: Day) => monthLabel(m).split(' ')[0];
      highlights.push(
        t('{high} was your most expensive month ({highAmount}), {low} the lightest ({lowAmount}).', {
          high: name(high.month),
          highAmount: money0(high.spent),
          low: name(low.month),
          lowAmount: money0(low.spent),
        }),
      );
      share.push(t('Most expensive month: {month}', { month: name(high.month) }));
    }
  }
  for (const trip of f.trips) {
    highlights.push(t('Your trip {name} cost {amount}.', { name: trip.name, amount: money0(trip.total) }));
    share.push(`✈️ ${trip.name}`);
  }
  if (fixedPct !== null && fixedPct > 0)
    highlights.push(t('{pct}% of your spending was fixed costs.', { pct: fixedPct }));
  return {
    kept,
    keptPct,
    previous: f.previous ? { ...f.previous, changePct } : null,
    fixedPct,
    categories,
    highlights,
    share,
  };
}

/** Money going out that counts as spending: without what moves between own accounts and what was reversed. */
const SPENT = `s.spent > 0 AND NOT s.is_internal_transfer AND s.status <> 'reversed'`;
const top = (id: string) => {
  let k = categoryById(id);
  while (k?.parentId && categoryById(k.parentId)) k = categoryById(k.parentId);
  return k;
};

/** The months and years with transactions in them, the latest first. */
export async function periods(c: Db, userId: string, today: Day) {
  const { rows } = await c.query<{ month: string }>(
    `SELECT DISTINCT to_char(booking_date, 'YYYY-MM') AS month FROM transaction WHERE user_id = $1 AND booking_date <= $2 ORDER BY 1 DESC`,
    [userId, today],
  );
  const months = rows.slice(0, 24).map((r) => periodOf(r.month, today)!);
  const years = [...new Set(rows.map((r) => r.month.slice(0, 4)))].map((y) => periodOf(y, today)!);
  return [...years, ...months].map(({ id, kind, label }) => ({ id, kind, label }));
}

export async function review(c: Db, userId: string, today: Day, p: Period) {
  const spentIn = async (from: Day, to: Day) =>
    (
      await c.query<{ spent: number; n: number }>(
        `SELECT coalesce(sum(s.spent), 0)::bigint AS spent, count(DISTINCT s.transaction_id)::int AS n
           FROM spend_slice s WHERE s.user_id = $1 AND s.booking_date BETWEEN $2 AND $3 AND ${SPENT}`,
        [userId, from, to],
      )
    ).rows[0];
  const now = await spentIn(p.from, p.to);
  const b = before(p);
  const then = await spentIn(b.from, b.to);
  const income = (
    await c.query<{ income: number }>(
      `SELECT coalesce(sum(amount), 0)::bigint AS income FROM transaction
        WHERE user_id = $1 AND booking_date BETWEEN $2 AND $3 AND amount > 0 AND NOT is_internal_transfer AND status <> 'reversed'`,
      [userId, p.from, p.to],
    )
  ).rows[0].income;
  const perCategory = await c.query<{ id: string; amount: number }>(
    `SELECT s.category_id AS id, sum(s.spent)::bigint AS amount FROM spend_slice s
      WHERE s.user_id = $1 AND s.booking_date BETWEEN $2 AND $3 AND ${SPENT} GROUP BY 1`,
    [userId, p.from, p.to],
  );
  const groups = new Map<string, { name: string; icon: string; amount: number }>();
  for (const r of perCategory.rows) {
    const k = top(r.id);
    const key = k?.id ?? r.id;
    const g = groups.get(key) ?? { name: k ? categoryName(k) : t('Other'), icon: categoryIcon(key), amount: 0 };
    g.amount += r.amount;
    groups.set(key, g);
  }
  // What someone chose to spend: payments that are not part of a recurring pattern.
  const free = `FROM transaction t LEFT JOIN merchant m ON m.id = t.merchant_id
     WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount < 0 AND NOT t.is_internal_transfer
       AND t.status <> 'reversed' AND t.recurring_series_id IS NULL AND -t.amount - t.shared_out > 0`;
  const who = `coalesce(nullif(m.display_name, 'Unknown'), nullif(t.counterparty_name, ''), t.description)`;
  const args = [userId, p.from, p.to];
  const merchants = await c.query<{ name: string; amount: number; count: number }>(
    `SELECT ${who} AS name, sum(-t.amount - t.shared_out)::bigint AS amount, count(*)::int AS count ${free} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5`,
    args,
  );
  const biggest = await c.query<{ id: string; name: string; day: Day; amount: number }>(
    `SELECT t.id, ${who} AS name, t.booking_date AS day, (-t.amount - t.shared_out)::bigint AS amount ${free} ORDER BY 4 DESC, t.booking_date, t.id LIMIT 1`,
    args,
  );
  const days = await c.query<{ day: Day; amount: number }>(
    `SELECT t.booking_date AS day, sum(-t.amount - t.shared_out)::bigint AS amount ${free} GROUP BY 1 ORDER BY 2 DESC, 1`,
    args,
  );
  const fixed = (
    await c.query<{ fixed: number }>(
      `SELECT coalesce(sum(-amount - shared_out), 0)::bigint AS fixed FROM transaction
        WHERE user_id = $1 AND booking_date BETWEEN $2 AND $3 AND amount < 0 AND NOT is_internal_transfer AND status <> 'reversed' AND recurring_series_id IS NOT NULL`,
      args,
    )
  ).rows[0].fixed;
  const months =
    p.kind === 'year'
      ? (
          await c.query<{ month: Day; income: number; spent: number }>(
            `SELECT date_trunc('month', booking_date)::date AS month,
                    coalesce(sum(amount) FILTER (WHERE amount > 0), 0)::bigint AS income,
                    coalesce(sum(-amount - shared_out) FILTER (WHERE amount < 0), 0)::bigint AS spent
               FROM transaction WHERE user_id = $1 AND booking_date BETWEEN $2 AND $3 AND NOT is_internal_transfer AND status <> 'reversed'
              GROUP BY 1 ORDER BY 1`,
            args,
          )
        ).rows
      : [];
  const trips = await c.query<{ id: string; name: string; total: number }>(
    `SELECT p.id, p.name, (SELECT coalesce(sum(-t.amount - t.shared_out), 0)::bigint FROM transaction t
              WHERE t.user_id = p.user_id AND p.tag = ANY(t.tags) AND t.amount < 0 AND NOT t.is_internal_transfer AND t.status <> 'reversed') AS total
       FROM trip p WHERE p.user_id = $1 AND p.starts_on BETWEEN $2 AND $3 ORDER BY p.starts_on`,
    args,
  );
  const figures: Figures = {
    income,
    spent: now.spent,
    previous: then.n > 0 ? { label: b.label, spent: then.spent } : null,
    payments: now.n,
    noSpendDays: diffDays(p.to, p.from) + 1 - days.rows.length,
    fixed,
    categories: [...groups.values()].sort((x, y) => y.amount - x.amount || x.name.localeCompare(y.name)),
    merchants: merchants.rows,
    biggest: biggest.rows[0] ?? null,
    busiestDay: days.rows[0] ?? null,
    months,
    trips: trips.rows.filter((t) => t.total > 0),
  };
  return {
    period: p,
    periods: await periods(c, userId, today),
    income: figures.income,
    spent: figures.spent,
    payments: figures.payments,
    noSpendDays: figures.noSpendDays,
    merchants: figures.merchants,
    biggest: figures.biggest,
    busiestDay: figures.busiestDay,
    months: figures.months,
    trips: figures.trips,
    ...tell(p, figures),
  };
}
