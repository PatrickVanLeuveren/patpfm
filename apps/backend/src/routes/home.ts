import { Outlook, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { CONNECTION_COLUMNS, withConnection } from '../connections.js';
import { addDays, addMonths, diffDays, monthStart, today, whyNoBanking, type Day } from '../dates.js';
import { pool } from '../db.js';
import { loadFinancialMonths } from '../finmonth.js';
import { MOMENT_PATHS, pickMoments } from '../moments.js';
import { inbox } from '../nudges.js';
import { outlookEvents } from '../products.js';
import { moneyDays, projectBalance } from '../projection.js';
import { storedFreeToSpend } from '../recompute.js';
import { SEEN_TWICE_SQL, SERIES_NAME, givenName } from '../recurring.js';
import { allCategories, categoryById, categoryIcon, categoryLabel, categoryName } from '../reference.js';
import { dailyHistory, monthlyHistory, rhythm, seasonalForecast } from '../seasonal.js';
import { TREND_WINDOW, balanceHistory, buildTrend } from '../trend.js';
import { isUuid, isDay } from '../values.js';
import { yearAhead } from '../yearahead.js';

/** The home page, insights and the outlook: what the numbers say now and what is coming. */
export async function homeRoutes(api: FastifyInstance) {
  /** Expected items on the accounts that count in free to spend, or with all, on every account. */
  const forecastItems = async (userId: string, until: Day, all = false) =>
    (
      await pool.query(
        `SELECT f.id, f.expected_date AS date, f.amount_expected AS amount, f.amount_min AS min, f.amount_max AS max, f.certainty, f.status,
              coalesce(nullif(a.brand_name, ''), a.name) AS account, a.in_free_to_spend AS counts,
              (SELECT json_build_object('from', coalesce(nullif(fa.brand_name, ''), fa.name), 'to', coalesce(nullif(ta.brand_name, ''), ta.name))
                 FROM payment_commitment k JOIN account fa ON fa.id = k.account_id JOIN account ta ON ta.id = k.to_account_id WHERE k.id = f.commitment_id) AS between,
              CASE WHEN f.commitment_id IS NULL AND s.type = 'transfer' THEN
                (SELECT coalesce(nullif(o.brand_name, ''), o.name) FROM transaction t JOIN account o ON o.user_id = t.user_id AND o.id <> t.account_id
                   AND upper(replace(o.external_ref, ' ', '')) = upper(replace(t.counterparty_account, ' ', ''))
                 WHERE t.user_id = f.user_id AND t.recurring_series_id = s.id ORDER BY t.booking_date DESC LIMIT 1) END AS other,
              CASE WHEN s.id IS NULL OR f.commitment_id IS NOT NULL THEN coalesce(f.label, 'Planned') ELSE ${SERIES_NAME} END AS name, s.purpose, s.cadence, s.id AS "seriesId", f.category_id AS "categoryId", f.source, f.nominal_date AS nominal, f.note,
              coalesce(${SEEN_TWICE_SQL}, false) AS "seenTwice",
              (SELECT k.origin FROM payment_commitment k WHERE k.id = f.commitment_id) AS origin
       FROM forecast_item f LEFT JOIN recurring_series s ON s.id = f.recurring_series_id
       JOIN account a ON a.id = f.account_id AND a.status = 'active' AND (a.in_free_to_spend OR $3)
       LEFT JOIN merchant m ON m.id = s.merchant_id
       WHERE f.user_id = $1 AND f.expected_date <= $2 ORDER BY f.expected_date, f.amount_expected`,
        [userId, until, all],
      )
    ).rows.map(({ other, ...r }) => ({
      ...r,
      name: givenName(r.name),
      // A transfer between your own accounts: where it leaves and where it arrives.
      between:
        r.between ?? (other ? (r.amount < 0 ? { from: r.account, to: other } : { from: other, to: r.account }) : null),
      why: r.nominal ? whyNoBanking(r.nominal) : null,
      category: categoryLabel(r.categoryId),
      icon: categoryIcon(r.categoryId),
    }));

  api.get('/api/home', async (req) => {
    const t = today();
    const fts = await storedFreeToSpend(pool, req.userId);
    const accounts = (
      await pool.query(
        `SELECT id, external_ref AS ref, name, type, balance, in_free_to_spend AS "inFreeToSpend", source, brand_name AS "brandName", logo_url AS "logoUrl", ${CONNECTION_COLUMNS} FROM account WHERE user_id = $1 AND status = 'active' ORDER BY type, created_at`,
        [req.userId],
      )
    ).rows.map((a) => withConnection(a));
    const upcoming = (await forecastItems(req.userId, addDays(t, 30)))
      .filter((i) => i.status === 'expected')
      // Everything of the next 30 days, incomes as well as payments: Home shows it as a list, as in and out, and per day.
      .slice(0, 60);
    const missed = (await forecastItems(req.userId, t)).filter((i) => i.status === 'missed');
    // The days until the next income on which money goes out or comes in, marked in the per-day strip.
    const ahead = fts?.periodEnd ? await forecastItems(req.userId, fts.periodEnd) : [];
    const billDays = fts?.periodEnd ? moneyDays(ahead, t, fts.periodEnd, 'out') : [];
    const incomeDays = fts?.periodEnd ? moneyDays(ahead, t, fts.periodEnd, 'in') : [];
    const months = (
      await pool.query(
        `SELECT s.month, sum(s.amount_sum) FILTER (WHERE s.direction = 'out')::bigint AS spent,
              sum(s.amount_sum) FILTER (WHERE s.direction = 'in')::bigint AS income
       FROM spend_monthly s JOIN category k ON k.id = s.category_id
       WHERE s.user_id = $1 AND s.month >= $2 AND k.kind <> 'transfer' GROUP BY 1 ORDER BY 1`,
        [req.userId, addMonths(monthStart(t), -11)],
      )
    ).rows;
    // Like for like: this month up to today against last month up to the same day.
    const cmp = (
      await pool.query(
        `SELECT coalesce(sum(amount_sum) FILTER (WHERE day >= $2), 0)::bigint AS now,
              coalesce(sum(amount_sum) FILTER (WHERE day >= $3 AND day <= $4), 0)::bigint AS before
       FROM spend_daily WHERE user_id = $1 AND direction = 'out' AND day >= $3`,
        [req.userId, monthStart(t), addMonths(monthStart(t), -1), addMonths(t, -1)],
      )
    ).rows[0];
    const history = (
      await pool.query(
        `SELECT h.at, h.previous_value AS previous, h.value, h.cause_type AS cause, h.cause_detail AS detail
       FROM calculation_history h JOIN calculation c ON c.id = h.calculation_id
       WHERE h.user_id = $1 AND c.ref = 'sys.free_to_spend' ORDER BY h.at DESC LIMIT 10`,
        [req.userId],
      )
    ).rows;
    const nudges = (await inbox(pool, req.userId, 50)).filter((n) => n.state === 'delivered').slice(0, 3);
    return {
      today: t,
      freeToSpend: fts,
      nudges,
      accounts,
      upcoming,
      missed,
      billDays,
      incomeDays,
      months,
      monthToDate: cmp,
      history,
    };
  });

  api.get('/api/insights', async (req, reply) => {
    const q = req.query as Record<string, string>;
    const t = today();
    const from = isDay(q.from) ? q.from : monthStart(t);
    const to = isDay(q.to) ? q.to : t;
    const direction = q.direction === 'in' ? 'in' : 'out';
    const parent = q.parent ? categoryById(q.parent) : undefined;
    if (q.parent && !parent) return reply.code(400).send({ error: 'Unknown category' });
    // The months of the trend end here; given when the period itself is one month picked from that trend.
    const trendTo = isDay(q.trendTo) && q.trendTo >= to ? q.trendTo : to;
    const level = Math.min(4, (parent?.level ?? 0) + 1);
    const span = diffDays(to, from) + 1;
    const given = isDay(q.prevFrom) && isDay(q.prevTo) && q.prevFrom <= q.prevTo;
    const prevFrom = given ? q.prevFrom! : from === monthStart(from) ? addMonths(from, -1) : addDays(from, -span);
    const prevTo = given ? q.prevTo! : from === monthStart(from) ? addMonths(to, -1) : addDays(from, -1);
    // Optional: only some of your accounts. Without it, all accounts together; money moved between them never counts.
    const accounts = String(q.accounts ?? '')
      .split(',')
      .filter(isUuid);
    let scope = '';
    const extra: unknown[] = [];
    if (parent) {
      extra.push(parent.id);
      scope += ` AND s.cat_l${parent.level} = $${4 + extra.length}`;
    }
    if (accounts.length) {
      extra.push(accounts);
      scope += ` AND s.account_id = ANY($${4 + extra.length}::uuid[])`;
    }
    const args = (a: Day, b: Day) => [req.userId, a, b, direction, ...extra];
    // The rollup carries one column per level, so any level groups without walking the tree.
    const byCat = async (a: Day, b: Day) =>
      (
        await pool.query(
          `SELECT coalesce(s.cat_l${level}, s.category_id) AS id, sum(s.amount_sum)::bigint AS amount, sum(s.txn_count)::int AS count
         FROM spend_daily s JOIN category k ON k.id = s.category_id
         WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope}
         GROUP BY 1 ORDER BY 2 DESC`,
          args(a, b),
        )
      ).rows;
    const [cur, prev] = await Promise.all([byCat(from, to), byCat(prevFrom, prevTo)]);
    const prevMap = new Map(prev.map((r) => [r.id, r.amount]));
    const categories = cur.map((r) => {
      const c = categoryById(r.id)!;
      const hasChildren = allCategories().some((x) => x.parentId === c.id);
      return {
        id: r.id,
        name: categoryName(c),
        icon: categoryIcon(c.id),
        amount: r.amount,
        count: r.count,
        previous: prevMap.get(r.id) ?? 0,
        drill: hasChildren && c.id !== parent?.id,
      };
    });
    const merchants = (
      await pool.query(
        `SELECT m.id, m.display_name AS name, sum(s.amount_sum)::bigint AS amount, sum(s.txn_count)::int AS count
       FROM spend_daily s JOIN merchant m ON m.id = s.merchant_id JOIN category k ON k.id = s.category_id
       WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope}
       GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10`,
        args(from, to),
      )
    ).rows;
    // By financial month when asked: the days are summed and put in the month they fall in.
    const fin = q.financial === '1' ? await loadFinancialMonths(pool, req.userId, t, 12) : null;
    const finTrend =
      fin &&
      (await (async () => {
        const days = (
          await pool.query(
            `SELECT s.day, sum(s.amount_sum)::bigint AS amount FROM spend_daily s JOIN category k ON k.id = s.category_id
         WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope} GROUP BY 1`,
            args(fin.months[0].start, t),
          )
        ).rows;
        return fin.months.slice(-12).map((m) => ({
          month: m.start,
          label: m.label,
          from: m.start,
          to: m.end,
          amount: days.filter((d) => d.day >= m.start && d.day <= m.end).reduce((x, d) => x + Number(d.amount), 0),
        }));
      })());
    const trend =
      finTrend ||
      (
        await pool.query(
          `SELECT g::date AS month, coalesce(sum(s.amount_sum), 0)::bigint AS amount
       FROM generate_series($2::date, $3::date, interval '1 month') g
       LEFT JOIN (spend_monthly s JOIN category k ON k.id = s.category_id AND k.kind <> 'transfer')
         ON s.user_id = $1 AND s.month = g AND s.direction = $4 ${scope}
       GROUP BY 1 ORDER BY 1`,
          args(addMonths(monthStart(trendTo), -11), monthStart(trendTo)),
        )
      ).rows;
    const tagArgs: unknown[] = [req.userId, from, to];
    let tagScope = '';
    if (parent) {
      tagArgs.push(parent.id);
      tagScope += ` AND k.path <@ (SELECT path FROM category WHERE id = $${tagArgs.length})`;
    }
    if (accounts.length) {
      tagArgs.push(accounts);
      tagScope += ` AND t.account_id = ANY($${tagArgs.length}::uuid[])`;
    }
    const tags = (
      await pool.query(
        `SELECT tag, sum(abs(t.amount) - t.shared_out)::bigint AS amount, count(*)::int AS count FROM transaction t JOIN category k ON k.id = t.category_id, unnest(t.tags) AS tag
       WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount ${direction === 'in' ? '>' : '<'} 0 AND k.kind <> 'transfer'
         ${tagScope} GROUP BY 1 ORDER BY 2 DESC LIMIT 20`,
        tagArgs,
      )
    ).rows;
    // Your month in moments: only for spending on the top level; the accounts chosen still count.
    const moments =
      direction === 'out' && !parent
        ? pickMoments(
            allCategories()
              .filter((c) => MOMENT_PATHS.includes(c.path))
              .map((c) => ({ ...c, name: categoryName(c) })),
            (
              await pool.query(
                `SELECT s.cat_l2 AS l2, s.cat_l3 AS l3, sum(s.amount_sum)::bigint AS amount, sum(s.txn_count)::int AS count
       FROM spend_daily s JOIN category k ON k.id = s.category_id
       WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope} GROUP BY 1, 2`,
                args(from, to),
              )
            ).rows,
          )
        : [];
    const trail = [];
    for (let c = parent; c; c = c.parentId ? categoryById(c.parentId) : undefined)
      trail.unshift({ id: c.id, name: categoryName(c) });
    return {
      from,
      to,
      previousFrom: prevFrom,
      previousTo: prevTo,
      direction,
      trail,
      categories,
      merchants,
      tags,
      trend,
      moments,
      total: cur.reduce((s, r) => s + r.amount, 0),
      previousTotal: prev.reduce((s, r) => s + r.amount, 0),
    };
  });

  api.get('/api/outlook', async (req) => {
    const t = today();
    const days = Math.min(92, Math.max(14, Number((req.query as { days?: string }).days) || 60));
    const fts = await storedFreeToSpend(pool, req.userId);
    const items = await forecastItems(req.userId, addDays(t, days));
    const balance = (
      await pool.query(
        `SELECT coalesce(sum(balance), 0)::bigint AS b FROM account WHERE user_id = $1 AND in_free_to_spend AND status = 'active'`,
        [req.userId],
      )
    ).rows[0].b;
    const perDay = fts?.breakdown.dayToDayPerDay ?? 0;
    const projection = projectBalance(t, balance, items, perDay, days);
    const low = projection.reduce((a, b) => (b.balance < a.balance ? b : a));
    // Six months back and the days ahead, with the average over a month that takes the salary spike out.
    // Always three months ahead, whatever is asked for the list: a trend read over a shorter stretch moves with where payday falls in it.
    const ahead =
      days >= 90 ? projection : projectBalance(t, balance, await forecastItems(req.userId, addDays(t, 90)), perDay, 90);
    const trend = buildTrend(await balanceHistory(pool, req.userId, t, 180 + 4 * TREND_WINDOW), ahead);
    const open = items.filter((i) => i.status === 'expected');
    return {
      today: t,
      days,
      balance,
      buffer: fts?.breakdown.buffer ?? 0,
      dayToDayPerDay: perDay,
      periodEnd: fts?.periodEnd,
      items: open,
      missed: items.filter((i) => i.status === 'missed'),
      projection,
      lowPoint: low,
      trend,
      events: await outlookEvents(pool, req.userId, t, addDays(t, days)),
      // What is expected on the accounts outside free to spend, such as the arriving side of a transfer to savings. Not in the totals.
      elsewhere: (await forecastItems(req.userId, addDays(t, days), true)).filter(
        (i) => !i.counts && i.status === 'expected',
      ),
      totals: {
        income: open.filter((i) => i.amount > 0).reduce((s, i) => s + i.amount, 0),
        payments: -open.filter((i) => i.amount < 0).reduce((s, i) => s + i.amount, 0),
      },
    };
  });

  /** The year ahead per month, with the monthly changes of the user's life events from their day on. */
  const web = api.withTypeProvider<ContractTypes>();
  web.get('/api/outlook/year', { schema: Outlook.year.schema }, async (req) => yearAhead(pool, req.userId, today()));

  /** Seasonal forecast per month with a band; the band is as wide as your history is irregular. */
  api.get('/api/seasonal', async (req, reply) => {
    const q = req.query as { category?: string; direction?: string; months?: string };
    const category = q.category ? (isUuid(q.category) ? categoryById(q.category) : undefined) : null;
    if (category === undefined) return reply.code(400).send({ error: 'Unknown category' });
    const direction = q.direction === 'in' ? 'in' : 'out';
    const horizon = Math.min(12, Math.max(1, Number(q.months) || 6));
    const t = today();
    const { first, history, current } = await monthlyHistory(pool, req.userId, t, direction, category ?? undefined);
    const model = seasonalForecast(history, first, horizon);
    const daysInMonth = diffDays(addMonths(monthStart(t), 1), monthStart(t));
    return {
      direction,
      category: category ? { id: category.id, name: categoryName(category) } : null,
      history: history.map((amount, i) => ({ month: addMonths(first, i), amount })),
      current: { month: monthStart(t), amount: current, dayOfMonth: diffDays(t, monthStart(t)) + 1, daysInMonth },
      forecast: model.forecast,
      months: model.months,
      level: model.level,
      trendPerMonth: model.trendPerMonth,
      factors: model.factors,
      seasonalStrength: model.seasonalStrength,
      spread: model.spread,
      certainty: model.certainty,
      shape: model.shape,
    };
  });

  /** The rhythm inside the months: per week, per day of the month and per weekday, and how spiky it is. */
  api.get('/api/rhythm', async (req, reply) => {
    const q = req.query as { category?: string; direction?: string };
    const category = q.category ? (isUuid(q.category) ? categoryById(q.category) : undefined) : null;
    if (category === undefined) return reply.code(400).send({ error: 'Unknown category' });
    const direction = q.direction === 'in' ? 'in' : 'out';
    const { first, daily } = await dailyHistory(pool, req.userId, today(), direction, category ?? undefined);
    return { direction, from: first, ...rhythm(daily, first) };
  });
}
