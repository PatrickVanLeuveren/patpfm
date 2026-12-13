import { DetailsError, readDetails, saveDetails, warnEndingPatterns, type PatternDetails } from './patterns.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { accountExtras, adminRoutes, SLOTS } from './admin.js';
import { planRoutes } from './plans.js';
import { merchantRoutes } from './merchants.js';
import { goalRoutes, goalSubject, loadGoals } from './goals.js';
import { setAsideRoutes } from './setaside.js';
import { transferRoutes } from './transfers.js';
import { paymentRoutes } from './payments.js';
import { scheduledRoutes } from './scheduled.js';
import { insuranceChanges, looksLikeMortgage, mortgageChangesFor, outlookEvents, productFor, productRoutes } from './products.js';
import { looksLikeInsurance } from './insurance.js';
import { loanChanges, loansOf, looksLikeLoan } from './loans.js';
import { applyChange } from './forecast.js';
import { shareRoutes } from './shares.js';
import { requestLinkRoutes, requestPageRoutes } from './requestlinks.js';
import { mortgageBookRoutes } from './mortgagebook.js';
import { rateBreakRoutes } from './ratebreak.js';
import { portfolioRoutes } from './portfolio.js';
import { measureRoutes } from './measures.js';
import { customWidgetRoutes } from './customwidgets.js';
import { adminAccess, isAdminPath, reportingRoutes } from './reporting.js';
import { budgetRoutes } from './budgets.js';
import { subscriptionRoutes } from './subscriptions.js';
import { prototypeRoutes } from './prototypes.js';
import { balanceHistory, buildTrend, TREND_WINDOW } from './trend.js';
import { careRoutes } from './care.js';
import { coverRoutes } from './cover.js';
import { camundaRoutes } from './camunda/index.js';
import { pictureRoutes } from './picture.js';
import { CONNECTION_COLUMNS, connectionRoutes, withConnection } from './connections.js';
import { explainRoutes } from './explain.js';
import { PREFERENCE_BLOCKS, preferenceRoutes } from './preferences.js';
import { financialMonthRoutes, loadFinancialMonths } from './finmonth.js';
import { dailyHistory, monthlyHistory, rhythm, seasonalForecast } from './seasonal.js';
import { checkPassword, checkToken, issueSession, verifyPassword, readSession, recordFailure, tooManyAttempts } from './auth.js';
import { moneyDays, projectBalance, recompute } from './budget.js';
import { config } from './config.js';
import { addDays, addMonths, diffDays, monthStart, toDate, today, type Day } from './dates.js';
import { dueDates } from './commitments.js';
import { projectSeries } from './forecast.js';
import { nominalFor, type DayRule } from './recurring.js';
import { CALENDAR, CATALOG, COVER_OUTCOMES, INCOME_FACTS, CalcError, NECESSITY, ROUND_STEPS, OPS, PERIODS, UNITS, WINDOWS, evaluateGraph, referencedCalculations, validateGraph, type Graph, type Value } from './calc.js';
import { dataResolver, loadGraph, wouldCycle } from './calcdata.js';
import { EVENTS, GOAL_EVENTS, conditionGraph, evaluateCondition, formatValue, render, saveRule, validateRule, normaliseCondition, valueVars, type RuleInput } from './nudges.js';
import { pool, tx, txAnswer, type Client } from './db.js';
import { ingest, recategorise, type IncomingTransaction } from './ledger.js';
import { UNKNOWN_MERCHANT, allCategories, categoryById, categoryIcon, categoryLabel } from './reference.js';
import { MOMENT_PATHS, pickMoments } from './moments.js';

const COOKIE = 'pfm_session';
const isDay = (v: unknown): v is Day => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

declare module 'fastify' {
  interface FastifyRequest { userId: string; role: string; adminParts: boolean }
}

async function demoUserId() {
  const r = await pool.query(`SELECT id FROM app_user ORDER BY created_at LIMIT 1`);
  return r.rows[0]?.id as string | undefined;
}

/** Why a date is not a banking day, in words. */
const whyNoBanking = (d: Day) => { const w = toDate(d).getUTCDay(); return w === 6 ? 'a Saturday' : w === 0 ? 'a Sunday' : 'a bank holiday'; };
const SERIES_NAME = `CASE WHEN s.type = 'transfer' THEN (CASE WHEN s.direction = 'in' THEN 'Transfer from own account' ELSE 'Transfer to own account' END) WHEN s.manual THEN s.label ELSE coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Unknown') END`;

/** The colour themes the web app knows; the colours themselves are in its style sheet. */
export const COLOR_THEMES = ['violet', 'ocean', 'forest', 'sunset', 'rose', 'slate'];
const COLOR_MODES = ['system', 'light', 'dark'];

export async function routes(app: FastifyInstance) {
  app.get('/healthz', async () => {
    await pool.query('SELECT 1');
    return { ok: true };
  });

  app.post('/api/login', async (req, reply) => {
    if (tooManyAttempts(req.ip)) return reply.code(429).send({ error: 'Too many attempts. Try again in 15 minutes.' });
    const b = (req.body ?? {}) as { name?: unknown; password?: unknown };
    const name = typeof b.name === 'string' ? b.name.trim().toLowerCase() : '';
    // With a name: an added user with their own password. Without: the first user, with the password set on the server.
    let userId: string | undefined;
    if (name) {
      const u = (await pool.query(`SELECT id, password_hash FROM app_user WHERE lower(login) = $1 AND status = 'active'`, [name])).rows[0];
      if (u && verifyPassword(b.password, u.password_hash)) userId = u.id;
    } else if (checkPassword(b.password)) userId = await demoUserId();
    if (!userId) {
      recordFailure(req.ip);
      return reply.code(401).send({ error: name ? 'Wrong name or password' : 'Wrong password' });
    }
    const s = issueSession(userId);
    reply.setCookie(COOKIE, s.value, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.secureCookie, maxAge: s.maxAge });
    return { ok: true };
  });
  // A payment request link opens without signing in.
  requestPageRoutes(app);
  app.post('/api/logout', async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    let userId = readSession(req.cookies[COOKIE]);
    if (!userId && checkToken(req.headers.authorization?.replace(/^Bearer /, ''))) userId = (await demoUserId()) ?? null;
    const u = userId && (await pool.query(`SELECT role FROM app_user WHERE id = $1 AND status = 'active'`, [userId])).rows[0];
    if (!u) return reply.code(401).send({ error: 'Not signed in' });
    req.userId = userId!;
    req.role = u.role;
    // The admin parts are open to everyone unless the installation says administrators only.
    req.adminParts = u.role === 'administrator' || (await adminAccess()) === 'everyone';
    if (!req.adminParts && isAdminPath(req.url)) return reply.code(403).send({ error: 'This part of the app is for administrators' });
  };

  app.register(async (api) => {
    api.addHook('preHandler', guard);
    await adminRoutes(api);
    await planRoutes(api);
    await merchantRoutes(api);
    await goalRoutes(api);
    await setAsideRoutes(api);
    await transferRoutes(api);
    await paymentRoutes(api);
    await scheduledRoutes(api);
    productRoutes(api);
    shareRoutes(api);
    requestLinkRoutes(api);
    mortgageBookRoutes(api);
    rateBreakRoutes(api);
    portfolioRoutes(api);
    await measureRoutes(api);
    await customWidgetRoutes(api);
    await explainRoutes(api);
    await reportingRoutes(api);
    await budgetRoutes(api);
    await subscriptionRoutes(api);
    await prototypeRoutes(api);
    await pictureRoutes(api);
    await careRoutes(api);
    await coverRoutes(api);
    await camundaRoutes(api);
    await connectionRoutes(api);
    await preferenceRoutes(api);
    await financialMonthRoutes(api);

    api.get('/api/me', async (req) => {
      const u = (await pool.query(`SELECT display_name, base_currency, role, login, color_theme, color_mode FROM app_user WHERE id = $1`, [req.userId])).rows[0];
      return { name: u.display_name, login: u.login, role: u.role, currency: u.base_currency, today: today(), timeZone: config.timeZone, adminParts: req.adminParts, adminAccess: await adminAccess(), look: { theme: u.color_theme, mode: u.color_mode } };
    });
    /** How the app looks for this user: a colour theme, and light, dark or as the device has it. */
    api.put('/api/look', async (req, reply) => {
      const b = (req.body ?? {}) as { theme?: unknown; mode?: unknown };
      if (typeof b.theme !== 'string' || !COLOR_THEMES.includes(b.theme)) return reply.code(400).send({ error: `Choose one of the themes: ${COLOR_THEMES.join(', ')}` });
      if (typeof b.mode !== 'string' || !COLOR_MODES.includes(b.mode)) return reply.code(400).send({ error: 'Choose light, dark or the same as your device' });
      await pool.query(`UPDATE app_user SET color_theme = $2, color_mode = $3 WHERE id = $1`, [req.userId, b.theme, b.mode]);
      return { theme: b.theme, mode: b.mode };
    });

    api.get('/api/categories', async () =>
      allCategories().map((c) => ({ id: c.id, path: c.path, level: c.level, name: c.name, label: categoryLabel(c.id), icon: categoryIcon(c.id), kind: c.kind, parentId: c.parentId })));

    const freeToSpend = async (userId: string) => {
      const r = await pool.query(
        `SELECT r.value, r.computed_at FROM calculation_result r JOIN calculation c ON c.id = r.calculation_id
         WHERE r.user_id = $1 AND c.ref = 'sys.free_to_spend'`, [userId]);
      return r.rows[0] ? { ...r.rows[0].value, computedAt: r.rows[0].computed_at } : null;
    };

    /** Expected items on the accounts that count in free to spend, or with all, on every account. */
    const forecastItems = async (userId: string, until: Day, all = false) =>
      (await pool.query(
        `SELECT f.id, f.expected_date AS date, f.amount_expected AS amount, f.amount_min AS min, f.amount_max AS max, f.certainty, f.status,
                coalesce(nullif(a.brand_name, ''), a.name) AS account, a.in_free_to_spend AS counts,
                (SELECT json_build_object('from', coalesce(nullif(fa.brand_name, ''), fa.name), 'to', coalesce(nullif(ta.brand_name, ''), ta.name))
                   FROM payment_commitment k JOIN account fa ON fa.id = k.account_id JOIN account ta ON ta.id = k.to_account_id WHERE k.id = f.commitment_id) AS between,
                CASE WHEN f.commitment_id IS NULL AND s.type = 'transfer' THEN
                  (SELECT coalesce(nullif(o.brand_name, ''), o.name) FROM transaction t JOIN account o ON o.user_id = t.user_id AND o.id <> t.account_id
                     AND upper(replace(o.external_ref, ' ', '')) = upper(replace(t.counterparty_account, ' ', ''))
                   WHERE t.user_id = f.user_id AND t.recurring_series_id = s.id ORDER BY t.booking_date DESC LIMIT 1) END AS other,
                CASE WHEN s.id IS NULL OR f.commitment_id IS NOT NULL THEN coalesce(f.label, 'Planned') ELSE ${SERIES_NAME} END AS name, s.purpose, s.cadence, s.id AS "seriesId", f.category_id AS "categoryId", f.source, f.nominal_date AS nominal, f.note,
                (SELECT k.origin FROM payment_commitment k WHERE k.id = f.commitment_id) AS origin
         FROM forecast_item f LEFT JOIN recurring_series s ON s.id = f.recurring_series_id
         JOIN account a ON a.id = f.account_id AND a.status = 'active' AND (a.in_free_to_spend OR $3)
         LEFT JOIN merchant m ON m.id = s.merchant_id
         WHERE f.user_id = $1 AND f.expected_date <= $2 ORDER BY f.expected_date, f.amount_expected`, [userId, until, all])
      ).rows.map(({ other, ...r }) => ({ ...r,
        // A transfer between your own accounts: where it leaves and where it arrives.
        between: r.between ?? (other ? (r.amount < 0 ? { from: r.account, to: other } : { from: other, to: r.account }) : null),
        why: r.nominal ? whyNoBanking(r.nominal) : null, category: categoryLabel(r.categoryId), icon: categoryIcon(r.categoryId) }));

    api.get('/api/home', async (req) => {
      const t = today();
      const fts = await freeToSpend(req.userId);
      const accounts = (await pool.query(`SELECT id, external_ref AS ref, name, type, balance, in_free_to_spend AS "inFreeToSpend", source, brand_name AS "brandName", logo_url AS "logoUrl", ${CONNECTION_COLUMNS} FROM account WHERE user_id = $1 AND status = 'active' ORDER BY type, created_at`, [req.userId])).rows.map((a) => withConnection(a));
      const upcoming = (await forecastItems(req.userId, addDays(t, 30))).filter((i) => i.status === 'expected').slice(0, 6);
      const missed = (await forecastItems(req.userId, t)).filter((i) => i.status === 'missed');
      // The days until the next income on which money goes out or comes in, marked in the per-day strip.
      const ahead = fts?.periodEnd ? await forecastItems(req.userId, fts.periodEnd) : [];
      const billDays = fts?.periodEnd ? moneyDays(ahead, t, fts.periodEnd, 'out') : [];
      const incomeDays = fts?.periodEnd ? moneyDays(ahead, t, fts.periodEnd, 'in') : [];
      const months = (await pool.query(
        `SELECT s.month, sum(s.amount_sum) FILTER (WHERE s.direction = 'out')::bigint AS spent,
                sum(s.amount_sum) FILTER (WHERE s.direction = 'in')::bigint AS income
         FROM spend_monthly s JOIN category k ON k.id = s.category_id
         WHERE s.user_id = $1 AND s.month >= $2 AND k.kind <> 'transfer' GROUP BY 1 ORDER BY 1`, [req.userId, addMonths(monthStart(t), -11)])).rows;
      // Like for like: this month up to today against last month up to the same day.
      const cmp = (await pool.query(
        `SELECT coalesce(sum(amount_sum) FILTER (WHERE day >= $2), 0)::bigint AS now,
                coalesce(sum(amount_sum) FILTER (WHERE day >= $3 AND day <= $4), 0)::bigint AS before
         FROM spend_daily WHERE user_id = $1 AND direction = 'out' AND day >= $3`,
        [req.userId, monthStart(t), addMonths(monthStart(t), -1), addMonths(t, -1)])).rows[0];
      const history = (await pool.query(
        `SELECT h.at, h.previous_value AS previous, h.value, h.cause_type AS cause, h.cause_detail AS detail
         FROM calculation_history h JOIN calculation c ON c.id = h.calculation_id
         WHERE h.user_id = $1 AND c.ref = 'sys.free_to_spend' ORDER BY h.at DESC LIMIT 10`, [req.userId])).rows;
      const nudges = (await inbox(req.userId, 50)).filter((n) => n.state === 'delivered').slice(0, 3);
      return { today: t, freeToSpend: fts, nudges, accounts, upcoming, missed, billDays, incomeDays, months, monthToDate: cmp, history };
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
      const accounts = String(q.accounts ?? '').split(',').filter(isUuid);
      let scope = '';
      const extra: unknown[] = [];
      if (parent) { extra.push(parent.id); scope += ` AND s.cat_l${parent.level} = $${4 + extra.length}`; }
      if (accounts.length) { extra.push(accounts); scope += ` AND s.account_id = ANY($${4 + extra.length}::uuid[])`; }
      const args = (a: Day, b: Day) => [req.userId, a, b, direction, ...extra];
      // The rollup carries one column per level, so any level groups without walking the tree.
      const byCat = async (a: Day, b: Day) =>
        (await pool.query(
          `SELECT coalesce(s.cat_l${level}, s.category_id) AS id, sum(s.amount_sum)::bigint AS amount, sum(s.txn_count)::int AS count
           FROM spend_daily s JOIN category k ON k.id = s.category_id
           WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope}
           GROUP BY 1 ORDER BY 2 DESC`, args(a, b))).rows;
      const [cur, prev] = await Promise.all([byCat(from, to), byCat(prevFrom, prevTo)]);
      const prevMap = new Map(prev.map((r) => [r.id, r.amount]));
      const categories = cur.map((r) => {
        const c = categoryById(r.id)!;
        const hasChildren = allCategories().some((x) => x.parentId === c.id);
        return { id: r.id, name: c.name, icon: categoryIcon(c.id), amount: r.amount, count: r.count, previous: prevMap.get(r.id) ?? 0, drill: hasChildren && c.id !== parent?.id };
      });
      const merchants = (await pool.query(
        `SELECT m.id, m.display_name AS name, sum(s.amount_sum)::bigint AS amount, sum(s.txn_count)::int AS count
         FROM spend_daily s JOIN merchant m ON m.id = s.merchant_id JOIN category k ON k.id = s.category_id
         WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope}
         GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10`, args(from, to))).rows;
      // By financial month when asked: the days are summed and put in the month they fall in.
      const fin = q.financial === '1' ? await loadFinancialMonths(pool, req.userId, t, 12) : null;
      const finTrend = fin && await (async () => {
        const days = (await pool.query(
          `SELECT s.day, sum(s.amount_sum)::bigint AS amount FROM spend_daily s JOIN category k ON k.id = s.category_id
           WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope} GROUP BY 1`, args(fin.months[0].start, t))).rows;
        return fin.months.slice(-12).map((m) => ({ month: m.start, label: m.label, from: m.start, to: m.end,
          amount: days.filter((d) => d.day >= m.start && d.day <= m.end).reduce((x, d) => x + Number(d.amount), 0) }));
      })();
      const trend = finTrend || (await pool.query(
        `SELECT g::date AS month, coalesce(sum(s.amount_sum), 0)::bigint AS amount
         FROM generate_series($2::date, $3::date, interval '1 month') g
         LEFT JOIN (spend_monthly s JOIN category k ON k.id = s.category_id AND k.kind <> 'transfer')
           ON s.user_id = $1 AND s.month = g AND s.direction = $4 ${scope}
         GROUP BY 1 ORDER BY 1`, args(addMonths(monthStart(trendTo), -11), monthStart(trendTo)))).rows;
      const tagArgs: unknown[] = [req.userId, from, to];
      let tagScope = '';
      if (parent) { tagArgs.push(parent.id); tagScope += ` AND k.path <@ (SELECT path FROM category WHERE id = $${tagArgs.length})`; }
      if (accounts.length) { tagArgs.push(accounts); tagScope += ` AND t.account_id = ANY($${tagArgs.length}::uuid[])`; }
      const tags = (await pool.query(
        `SELECT tag, sum(abs(t.amount) - t.shared_out)::bigint AS amount, count(*)::int AS count FROM transaction t JOIN category k ON k.id = t.category_id, unnest(t.tags) AS tag
         WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount ${direction === 'in' ? '>' : '<'} 0 AND k.kind <> 'transfer'
           ${tagScope} GROUP BY 1 ORDER BY 2 DESC LIMIT 20`, tagArgs)).rows;
      // Your month in moments: only for spending on the top level; the accounts chosen still count.
      const moments = direction === 'out' && !parent ? pickMoments(allCategories().filter((c) => MOMENT_PATHS.includes(c.path)), (await pool.query(
        `SELECT s.cat_l2 AS l2, s.cat_l3 AS l3, sum(s.amount_sum)::bigint AS amount, sum(s.txn_count)::int AS count
         FROM spend_daily s JOIN category k ON k.id = s.category_id
         WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope} GROUP BY 1, 2`, args(from, to))).rows) : [];
      const trail = [];
      for (let c = parent; c; c = c.parentId ? categoryById(c.parentId) : undefined) trail.unshift({ id: c.id, name: c.name });
      return {
        from, to, previousFrom: prevFrom, previousTo: prevTo, direction, trail, categories, merchants, tags, trend, moments,
        total: cur.reduce((s, r) => s + r.amount, 0), previousTotal: prev.reduce((s, r) => s + r.amount, 0),
      };
    });

    api.get('/api/outlook', async (req) => {
      const t = today();
      const days = Math.min(92, Math.max(14, Number((req.query as { days?: string }).days) || 60));
      const fts = await freeToSpend(req.userId);
      const items = await forecastItems(req.userId, addDays(t, days));
      const balance = (await pool.query(`SELECT coalesce(sum(balance), 0)::bigint AS b FROM account WHERE user_id = $1 AND in_free_to_spend AND status = 'active'`, [req.userId])).rows[0].b;
      const perDay = fts?.breakdown.dayToDayPerDay ?? 0;
      const projection = projectBalance(t, balance, items, perDay, days);
      const low = projection.reduce((a, b) => (b.balance < a.balance ? b : a));
      // Six months back and the days ahead, with the average over a month that takes the salary spike out.
      // Always three months ahead, whatever is asked for the list: a trend read over a shorter stretch moves with where payday falls in it.
      const ahead = days >= 90 ? projection : projectBalance(t, balance, await forecastItems(req.userId, addDays(t, 90)), perDay, 90);
      const trend = buildTrend(await balanceHistory(pool, req.userId, t, 180 + 4 * TREND_WINDOW), ahead);
      const open = items.filter((i) => i.status === 'expected');
      return {
        today: t, days, balance, buffer: fts?.breakdown.buffer ?? 0, dayToDayPerDay: perDay, periodEnd: fts?.periodEnd, items: open, missed: items.filter((i) => i.status === 'missed'),
        projection, lowPoint: low, trend, events: await outlookEvents(pool, req.userId, t, addDays(t, days)),
        // What is expected on the accounts outside free to spend, such as the arriving side of a transfer to savings. Not in the totals.
        elsewhere: (await forecastItems(req.userId, addDays(t, days), true)).filter((i) => !i.counts && i.status === 'expected'),
        totals: { income: open.filter((i) => i.amount > 0).reduce((s, i) => s + i.amount, 0), payments: -open.filter((i) => i.amount < 0).reduce((s, i) => s + i.amount, 0) },
      };
    });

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
        direction, category: category ? { id: category.id, name: category.name } : null,
        history: history.map((amount, i) => ({ month: addMonths(first, i), amount })),
        current: { month: monthStart(t), amount: current, dayOfMonth: diffDays(t, monthStart(t)) + 1, daysInMonth },
        forecast: model.forecast, months: model.months, level: model.level, trendPerMonth: model.trendPerMonth, factors: model.factors,
        seasonalStrength: model.seasonalStrength, spread: model.spread, certainty: model.certainty, shape: model.shape,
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

    api.get('/api/transactions', async (req) => {
      const q = req.query as Record<string, string>;
      const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
      const offset = Math.max(0, Number(q.offset) || 0);
      const where = ['t.user_id = $1'];
      const args: unknown[] = [req.userId];
      if (q.q) { args.push(`%${q.q.replace(/[%_\\]/g, '\\$&')}%`); where.push(`(t.description ILIKE $${args.length} OR m.display_name ILIKE $${args.length} OR t.counterparty_name ILIKE $${args.length})`); }
      if (isUuid(q.category)) { args.push(q.category); where.push(`k.path <@ (SELECT path FROM category WHERE id = $${args.length})`); }
      if (isUuid(q.merchant)) { args.push(q.merchant); where.push(`t.merchant_id = $${args.length}`); }
      if (isUuid(q.account)) { args.push(q.account); where.push(`t.account_id = $${args.length}`); }
      if (q.accounts) { args.push(String(q.accounts).split(',').filter(isUuid)); where.push(`t.account_id = ANY($${args.length}::uuid[])`); }
      if (q.tag) { args.push(q.tag.toLowerCase()); where.push(`$${args.length} = ANY(t.tags)`); }
      if (q.direction === 'in' || q.direction === 'out') where.push(`t.amount ${q.direction === 'in' ? '>' : '<'} 0 AND k.kind <> 'transfer'`);
      if (isUuid(q.series)) { args.push(q.series); where.push(`t.recurring_series_id = $${args.length}`); }
      if (isDay(q.from)) { args.push(q.from); where.push(`t.booking_date >= $${args.length}`); }
      if (isDay(q.to)) { args.push(q.to); where.push(`t.booking_date <= $${args.length}`); }
      const sql = `FROM transaction t JOIN merchant m ON m.id = t.merchant_id JOIN category k ON k.id = t.category_id
                   JOIN account a ON a.id = t.account_id WHERE ${where.join(' AND ')}`;
      const total = (await pool.query(`SELECT count(*)::int AS n ${sql}`, args)).rows[0].n;
      const rows = (await pool.query(
        `SELECT t.id, t.booking_date AS date, t.amount, t.description, t.counterparty_name AS counterparty, m.display_name AS merchant,
                t.category_id AS "categoryId", t.category_source AS "categorySource", a.name AS account, t.tags, t.merchant_id AS "merchantId", m.logo_url AS logo,
                t.recurring_series_id IS NOT NULL AS recurring, t.is_internal_transfer AS internal, t.shared_out AS "sharedOut",
                (SELECT p.kind FROM financial_product p WHERE p.series_id = t.recurring_series_id AND p.status = 'active') AS product,
                (SELECT s.purpose FROM recurring_series s WHERE s.id = t.recurring_series_id) AS purpose
         ${sql} ORDER BY t.booking_date DESC, t.created_at DESC, t.id LIMIT ${limit} OFFSET ${offset}`, args)).rows;
      return { total, items: rows.map((r) => ({ ...r, category: categoryLabel(r.categoryId), icon: categoryIcon(r.categoryId) })) };
    });

    api.get('/api/recurring', async (req) =>
      (await pool.query(
        `SELECT s.id, ${SERIES_NAME} AS name, s.type, s.direction, s.cadence, s.amount_expected AS amount, s.amount_min AS min, s.amount_max AS max,
                s.next_expected AS "nextExpected", s.last_seen AS "lastSeen", s.occurrences, s.confidence, s.status,
                s.confirmed_by_user AS confirmed, s.manual, s.category_id AS "categoryId", a.name AS account, s.purpose, s.end_date AS "endDate", s.end_source AS "endSource",
                (SELECT json_build_object('kind', k.kind, 'origin', k.origin, 'status', CASE WHEN k.paused_at IS NOT NULL AND k.status = 'open' THEN 'paused' ELSE k.status END, 'amount', abs(k.amount), 'nextDate', k.due_date, 'endDate', k.end_date, 'cadence', k.cadence, 'counterparty', k.counterparty_name,
                  'fromAccount', (SELECT coalesce(nullif(fa.brand_name, ''), fa.name) FROM account fa WHERE fa.id = k.account_id),
                  'toAccount', (SELECT coalesce(nullif(ta.brand_name, ''), ta.name) FROM account ta WHERE ta.id = k.to_account_id)) FROM payment_commitment k WHERE k.id = s.commitment_id) AS "bankOrder",
                (SELECT p.kind FROM financial_product p WHERE p.series_id = s.id AND p.status = 'active') AS product,
                (SELECT p.kind FROM financial_product p WHERE p.series_id = s.id AND p.status = 'dismissed') AS "dismissedKind"
         FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id
         WHERE s.user_id = $1 AND a.in_free_to_spend ORDER BY (s.status = 'active') DESC, s.direction, s.amount_expected DESC`, [req.userId])
      ).rows.map(({ dismissedKind, ...r }) => ({ ...r, category: categoryLabel(r.categoryId), icon: categoryIcon(r.categoryId),
        // An insurance premium: the user said so, or it looks like one and they did not say it is not.
        insurance: r.product === 'insurance' || (!r.product && !dismissedKind && looksLikeInsurance(r)),
        // A debt paid off from outside, the same way; not when it is an insurance premium or a mortgage.
        loan: r.product === 'loan' || (!r.product && !dismissedKind && looksLikeLoan(r) && !looksLikeInsurance(r) && !looksLikeMortgage(r)) })));

    /** The debts paid off from outside, together: what is still to repay, the repayments a month and when the last one is paid. */
    api.get('/api/loans', async (req) => {
      const t = today(), items = await loansOf(pool, req.userId, t);
      const monthly = (v: { payment: number; cadence: string }) => Math.round(v.payment * ({ weekly: 52, four_weekly: 13, monthly: 12, quarterly: 4, half_yearly: 2, yearly: 1 }[v.cadence] ?? 12) / 12);
      const last = items.map((l) => l.view.lastPayment).filter((d): d is Day => !!d).sort();
      return {
        items: items.map((l) => ({ seriesId: l.id, name: l.name, purpose: l.purpose, kind: l.view.kind, balance: l.view.balance, payment: l.view.payment, perMonth: monthly(l.view),
          ratePct: l.view.ratePct, lastPayment: l.view.lastPayment, lastSource: l.view.lastSource, paymentsLeft: l.view.paymentsLeft, limit: l.view.limit })),
        balance: items.reduce((x, l) => x + l.view.balance, 0), perMonth: items.reduce((x, l) => x + monthly(l.view), 0),
        interestLeft: items.reduce((x, l) => x + (l.view.interestLeft ?? 0), 0),
        // Debt-free on the last of the last payments, if every loan has one.
        debtFree: items.length && last.length === items.length ? last[last.length - 1] : null,
      };
    });

    /** One pattern with how its next payment is predicted and the transactions that led to it. */
    api.get('/api/recurring/:id/prediction', async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
      const s = (await pool.query(
        `SELECT s.id, ${SERIES_NAME} AS name, s.type, s.direction, s.cadence, s.amount_expected AS amount, s.amount_min AS min, s.amount_max AS max,
                s.next_expected AS "nextExpected", s.next_nominal AS "nextNominal", s.day_of_month AS "dayOfMonth", s.day_rule AS "dayRule",
                s.last_seen AS "lastSeen", s.occurrences, s.confidence, s.status, s.confirmed_by_user AS confirmed, s.manual, s.category_id AS "categoryId", a.name AS account, s.purpose, s.end_date AS "endDate", s.end_source AS "endSource",
                (SELECT json_build_object('kind', k.kind, 'origin', k.origin, 'status', CASE WHEN k.paused_at IS NOT NULL AND k.status = 'open' THEN 'paused' ELSE k.status END, 'amount', abs(k.amount), 'nextDate', k.due_date, 'endDate', k.end_date, 'cadence', k.cadence, 'counterparty', k.counterparty_name,
                  'fromAccount', (SELECT coalesce(nullif(fa.brand_name, ''), fa.name) FROM account fa WHERE fa.id = k.account_id),
                  'toAccount', (SELECT coalesce(nullif(ta.brand_name, ''), ta.name) FROM account ta WHERE ta.id = k.to_account_id)) FROM payment_commitment k WHERE k.id = s.commitment_id) AS "bankOrder"
         FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id WHERE s.user_id = $1 AND s.id = $2`, [req.userId, id])).rows[0];
      if (!s) return reply.code(404).send({ error: 'Not found' });
      const t = today();
      const rule = s.dayRule as DayRule;
      const rows = (await pool.query(
        `SELECT id, booking_date AS date, amount, description FROM transaction WHERE user_id = $1 AND recurring_series_id = $2 AND status = 'booked' ORDER BY booking_date DESC, created_at DESC LIMIT 24`, [req.userId, id])).rows;
      // The amount comes from the last three for short rhythms, from the last one for long ones.
      const forAmount = ['weekly', 'four_weekly', 'monthly'].includes(s.cadence) ? 3 : 1;
      const transactions = rows.map((r, i) => {
        const nominal = s.dayOfMonth ? nominalFor(r.date, s.dayOfMonth, rule) : null;
        return { ...r, nominal, moved: !!nominal && nominal !== r.date, why: nominal && nominal !== r.date ? whyNoBanking(nominal) : null,
          offDay: !!s.dayOfMonth && !nominal, usedForAmount: !s.manual && i < forAmount };
      });
      const product = await productFor(pool, req.userId, s, t);
      const change = product.product?.kind === 'mortgage' && s.nextExpected ? await mortgageChangesFor(pool, req.userId, s.id, product.product.facts, s.amount, s.nextExpected, t, product.product.simulation)
        : product.product?.kind === 'insurance' ? insuranceChanges(product.product.facts)
        : product.product?.kind === 'loan' ? (await loanChanges(pool, req.userId, t)).get(s.id) : undefined;
      // A payment order at the bank comes before the detection: its own dates and amount.
      const order = s.bankOrder?.kind === 'payment_order' ? s.bankOrder : null;
      const upcoming = order ? (order.status === 'open' && order.cadence
          ? dueDates(order.nextDate, order.cadence, order.endDate, addDays(t, 400)).slice(0, 4)
              .map((d) => ({ date: d, nominal: null, why: null, amount: s.direction === 'in' ? order.amount : -order.amount, overdue: d < t, note: null }))
          : [])
        : s.status === 'active' && s.nextExpected
        ? applyChange(projectSeries({ id: s.id, accountId: '', cadence: s.cadence, direction: s.direction, amountExpected: s.amount, amountMin: s.min, amountMax: s.max,
            nextExpected: s.nextExpected, confidence: s.confidence, dayRule: rule, nextNominal: s.nextNominal }, t, 9999, 400).slice(0, 4), change).filter((i) => !s.endDate || i.date <= s.endDate)
            .map((i) => ({ date: i.date, nominal: i.nominal ?? null, why: i.nominal ? whyNoBanking(i.nominal) : null, amount: i.amount, overdue: i.date < t, note: i.note ?? null }))
        : [];
      // The days the payment changes further ahead (a fixed rate ending, savings paying off the loan), with the amount before and after.
      // The small monthly steps of a linear mortgage are not listed, but the next change starts from them.
      let before = s.amount;
      const changes: { from: string; kind: string; before: number; amount: number; note: string }[] = [];
      for (const c of change ?? []) { if (c.kind !== 'step') changes.push({ from: c.from, kind: c.kind, before, amount: c.amount, note: c.note }); before = c.amount; }
      // A transfer between your own accounts: the pattern of the same money on the other account.
      const otherSide = (await pool.query(
        `SELECT o.id, coalesce(nullif(a.brand_name, ''), a.name) AS account, o.direction FROM recurring_series me
           JOIN recurring_series o ON o.user_id = me.user_id AND o.id <> me.id AND o.account_id <> me.account_id AND o.direction <> me.direction AND o.status = 'active'
           JOIN account a ON a.id = o.account_id
         WHERE me.user_id = $1 AND me.id = $2
           AND ((me.commitment_id IS NOT NULL AND o.commitment_id = me.commitment_id)
                OR (me.type = 'transfer' AND o.type = 'transfer' AND o.cadence = me.cadence AND abs(o.amount_expected) = abs(me.amount_expected)))
         ORDER BY (o.commitment_id IS NOT DISTINCT FROM me.commitment_id) DESC LIMIT 1`, [req.userId, id])).rows[0] ?? null;
      return { ...s, category: categoryLabel(s.categoryId), categoryPath: categoryById(s.categoryId)?.path ?? null, icon: categoryIcon(s.categoryId), today: t, amountFrom: forAmount, transactions, upcoming, changes, otherSide, ...product };
    });

    api.patch('/api/recurring/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const b = (req.body ?? {}) as Record<string, unknown>;
      const status = b.status as string | undefined;
      if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
      if (status === undefined && b.purpose === undefined && b.endDate === undefined) return reply.code(400).send({ error: 'Send status, purpose and/or endDate' });
      if (status !== undefined && !['active', 'rejected', 'paused'].includes(status)) return reply.code(400).send({ error: 'status must be active, paused or rejected', field: 'status' });
      if (b.endDate !== undefined && isUuid(id)) {
        // The last payment of a payment order is the order's: it is changed where the order is.
        const o = (await pool.query(`SELECT k.origin FROM recurring_series s JOIN payment_commitment k ON k.id = s.commitment_id AND k.kind = 'payment_order' WHERE s.user_id = $1 AND s.id = $2`, [req.userId, id])).rows[0];
        if (o) return reply.code(409).send({ error: o.origin === 'app' ? 'The last payment comes from your scheduled payment: change it under Pay, Scheduled' : 'The last payment comes from the payment order at your bank: change it there', field: 'endDate' });
      }
      let details: PatternDetails;
      try { details = readDetails(b, today()); } catch (e) { if (e instanceof DetailsError) return reply.code(400).send({ error: e.message, field: e.field }); throw e; }
      const n = await tx(async (c) => {
        const r = await c.query(`SELECT 1 FROM recurring_series WHERE user_id = $1 AND id = $2`, [req.userId, id]);
        if (!r.rowCount) return 0;
        if (status) await c.query(`UPDATE recurring_series SET status = $3, confirmed_by_user = ($3 = 'active'), updated_at = now() WHERE user_id = $1 AND id = $2`, [req.userId, id, status]);
        await saveDetails(c, req.userId, id, details);
        await recompute(c, req.userId, today(), { type: 'settings', detail: { series: id, ...(status ? { status } : {}), ...details } });
        if (details.endDate !== undefined) await warnEndingPatterns(c, req.userId, today());
        return 1;
      });
      return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
    });

    /** Batch entry point for your own data until the Kafka consumers exist. Safe to repeat: duplicates are skipped. */
    api.post('/api/transactions/batch', async (req, reply) => {
      const body = req.body as { source?: string; historical?: boolean; transactions?: IncomingTransaction[] } | null;
      const items = body?.transactions;
      if (!Array.isArray(items) || items.length > 50_000) return reply.code(400).send({ error: 'transactions must be an array of at most 50000 items' });
      const bad = items.findIndex((i) => !i || typeof i.externalId !== 'string' || typeof i.accountRef !== 'string' || !isDay(i.bookingDate) || !Number.isInteger(i.amount) || typeof i.description !== 'string');
      if (bad >= 0) return reply.code(400).send({ error: `transactions[${bad}] needs externalId, accountRef, bookingDate (YYYY-MM-DD), amount (integer cents) and description` });
      return tx(async (c) => {
        const result = await ingest(c, req.userId, items, { source: body?.source ?? 'api', historical: !!body?.historical, createAccounts: true });
        const fts = await recompute(c, req.userId, today(), { type: 'transaction', detail: { batch: result.inserted, historical: !!body?.historical } });
        return { ...result, freeToSpend: fts.amount };
      });
    });

    api.patch('/api/accounts/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const b = (req.body ?? {}) as { name?: string; balance?: number; inFreeToSpend?: boolean; type?: string; status?: string; source?: string; brandName?: string; logoUrl?: string };
      const extra = accountExtras(b);
      if ('error' in extra) return reply.code(400).send(extra);
      if (!isUuid(id) || (b.name !== undefined && (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 80)) ||
          (b.balance !== undefined && !Number.isInteger(b.balance)) || (b.inFreeToSpend !== undefined && typeof b.inFreeToSpend !== 'boolean') ||
          (b.type !== undefined && !['current', 'savings', 'credit_card', 'cash', 'other'].includes(b.type)) || (b.status !== undefined && !['active', 'archived'].includes(b.status)))
        return reply.code(400).send({ error: 'name (text), balance (integer cents), inFreeToSpend (true/false), type and status (active/archived) are accepted' });
      const n = await tx(async (c) => {
        const r = await c.query(
          `UPDATE account SET name = coalesce($3, name), balance = coalesce($4, balance), in_free_to_spend = coalesce($5, in_free_to_spend), type = coalesce($6, type), status = coalesce($7, status),
                  source = coalesce($8, source), brand_name = CASE WHEN $9 THEN $10 ELSE brand_name END, logo_url = CASE WHEN $11 THEN $12 ELSE logo_url END,
                  consent_expires_at = CASE WHEN $8 = 'psd2' AND consent_expires_at IS NULL THEN now() + interval '180 days' ELSE consent_expires_at END,
                  refreshed_at = CASE WHEN $8 = 'psd2' AND refreshed_at IS NULL THEN now() ELSE refreshed_at END,
                  balance_at = CASE WHEN $4::bigint IS NULL THEN balance_at ELSE now() END, updated_at = now() WHERE user_id = $1 AND id = $2`,
          [req.userId, id, b.name?.trim() ?? null, b.balance ?? null, b.inFreeToSpend ?? null, b.type ?? null, b.status ?? null,
           extra.source ?? null, extra.brandName !== undefined, extra.brandName ?? null, extra.logoUrl !== undefined, extra.logoUrl ?? null]);
        if (r.rowCount) await recompute(c, req.userId, today(), { type: 'settings', detail: { account: id } });
        return r.rowCount;
      });
      return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
    });

    // ---- Calculations -------------------------------------------------------------------------
    const parseCalc = (body: unknown) => {
      const b = (body ?? {}) as { name?: unknown; description?: unknown; graph?: Graph };
      const name = typeof b.name === 'string' ? b.name.trim() : '';
      if (!name || name.length > 80) return { error: 'Give the calculation a name (80 characters at most)' };
      if (b.description !== undefined && b.description !== null && (typeof b.description !== 'string' || b.description.length > 500)) return { error: 'Description is too long' };
      if (!b.graph || JSON.stringify(b.graph).length > 200_000) return { error: 'graph is missing or too large' };
      const problems = validateGraph(b.graph);
      if (Object.keys(problems).length) return { error: problems[''] ?? 'Some blocks are not connected yet', problems };
      return { name, description: (b.description as string | undefined) ?? null, graph: b.graph };
    };
    const calcSummary = `k.id, k.ref, k.name, k.description, k.owner_user_id IS NULL AS system, k.active_version AS version, k.updated_at AS "updatedAt"`;
    const visible = `k.status = 'active' AND (k.owner_user_id IS NULL OR k.owner_user_id = $1)`;

    /** What the editor's palette offers: the block types, the option lists, and existing calculations as blocks. */
    api.get('/api/calculations/catalog', async (req) => ({
      blocks: CATALOG,
      slots: SLOTS, periods: PERIODS, windows: WINDOWS, operators: OPS, units: UNITS,
      scopes: { free_to_spend: 'Accounts in free to spend', all: 'All accounts' },
      calculations: (await pool.query(
        `SELECT k.id, k.name, k.owner_user_id IS NULL AS system, v.output_type AS type, coalesce(v.display->'fields', '[]'::jsonb) AS fields FROM calculation k
         JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version WHERE ${visible} ORDER BY system DESC, k.name`, [req.userId])).rows,
      goals: (await loadGoals(pool, req.userId)).map((g) => ({ id: g.id, name: g.name })),
      necessities: NECESSITY, coverOutcomes: COVER_OUTCOMES, roundSteps: ROUND_STEPS, calendar: CALENDAR, incomeFacts: INCOME_FACTS, preferences: PREFERENCE_BLOCKS(),
      accounts: (await pool.query(`SELECT id, name FROM account WHERE user_id = $1 AND status = 'active' ORDER BY type, name`, [req.userId])).rows,
      tags: (await pool.query(`SELECT tag FROM transaction t, unnest(t.tags) AS tag WHERE t.user_id = $1 GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 200`, [req.userId])).rows.map((r) => r.tag),
      // The merchants you paid, most often first.
      merchants: (await pool.query(
        `SELECT m.id, m.display_name AS name FROM merchant m JOIN (SELECT merchant_id, count(*) AS n FROM transaction WHERE user_id = $1 AND amount < 0 GROUP BY 1) u ON u.merchant_id = m.id
         WHERE m.id <> $2 ORDER BY u.n DESC, m.display_name LIMIT 300`, [req.userId, UNKNOWN_MERCHANT])).rows,
    }));

    /** All calculations with their current value. */
    api.get('/api/calculations', async (req) =>
      tx(async (c) => {
        const rows = (await c.query(
          `SELECT ${calcSummary}, v.graph FROM calculation k JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version
           WHERE ${visible} ORDER BY system DESC, k.name`, [req.userId])).rows;
        const pins = (await c.query(`SELECT calculation_id, slot FROM screen_placement WHERE owner_user_id = $1`, [req.userId])).rows;
        const out = [];
        for (const { graph, ...r } of rows) {
          const run = await evaluateGraph(graph, dataResolver(c, req.userId, today(), [r.id]));
          out.push({ ...r, blocks: graph.nodes.length, result: run.result, fields: run.fields, slots: pins.filter((p) => p.calculation_id === r.id).map((p) => p.slot) });
        }
        return out;
      }));

    api.get('/api/calculations/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
      return txAnswer(reply, async (c, reply) => {
        const r = (await c.query(
          `SELECT ${calcSummary}, v.graph FROM calculation k JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version
           WHERE ${visible} AND k.id = $2`, [req.userId, id])).rows[0];
        if (!r) return reply.code(404).send({ error: 'Not found' });
        const run = await evaluateGraph(r.graph, dataResolver(c, req.userId, today(), [id]));
        const usedBy = (await c.query(
          `SELECT k.id, k.name FROM calculation k JOIN calculation_dependency d ON d.calculation_id = k.id AND d.version = k.active_version
           WHERE ${visible} AND d.kind = 'calculation' AND d.ref_id = $2`, [req.userId, id])).rows;
        return { ...r, result: run.result, nodes: run.nodes, fields: run.fields, usedBy };
      });
    });

    /** Evaluates a graph without saving it. Returns the value of every block, so the editor can show them live. */
    api.post('/api/calculations/preview', async (req, reply) => {
      const b = (req.body ?? {}) as { graph?: Graph; id?: string };
      if (!b.graph || !Array.isArray(b.graph.nodes) || !Array.isArray(b.graph.edges) || JSON.stringify(b.graph).length > 200_000) return reply.code(400).send({ error: 'graph is missing or too large' });
      return tx(async (c) => {
        const run = await evaluateGraph(b.graph!, dataResolver(c, req.userId, today(), isUuid(b.id) ? [b.id] : []));
        return { result: run.result, nodes: run.nodes, fields: run.fields };
      });
    });

    const saveVersion = async (c: Client, userId: string, id: string, version: number, graph: Graph) => {
      const run = await evaluateGraph(graph, dataResolver(c, userId, today(), [id]));
      if (!run.result.value) return run.result.error ?? 'The calculation has a problem';
      // Named outputs are kept with their kind, so other calculations and widgets can offer them.
      const fields = [];
      for (const [name, f] of Object.entries(run.fields)) {
        if (!f.value) return `Output "${name}": ${f.error ?? 'has a problem'}`;
        fields.push({ name, type: f.value.type });
      }
      await c.query(
        `INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent, display) VALUES ($1,$2,$3,$4,'','mixed',true,$5)`,
        [id, version, JSON.stringify(graph), run.result.value.type, JSON.stringify({ fields })]);
      for (const ref of new Set(referencedCalculations(graph)))
        await c.query(`INSERT INTO calculation_dependency (calculation_id, version, kind, ref_id) VALUES ($1,$2,'calculation',$3)`, [id, version, ref]);
      await c.query(`UPDATE calculation SET active_version = $2, status = 'active', updated_at = now() WHERE id = $1`, [id, version]);
      return null;
    };

    api.post('/api/calculations', async (req, reply) => {
      const p = parseCalc(req.body);
      if ('error' in p) return reply.code(400).send(p);
      const out = await tx(async (c) => {
        const id = (await c.query(`INSERT INTO calculation (owner_user_id, name, description, folder) VALUES ($1,$2,$3,'Mine') RETURNING id`, [req.userId, p.name, p.description])).rows[0].id as string;
        const problem = await saveVersion(c, req.userId, id, 1, p.graph);
        if (problem) throw new CalcError(problem);
        return { id };
      }).catch((e) => (e instanceof CalcError ? { error: e.message } : Promise.reject(e)));
      return 'error' in out ? reply.code(400).send(out) : reply.code(201).send(out);
    });

    /** Saving creates a new immutable version and makes it the active one. System calculations cannot be changed. */
    api.put('/api/calculations/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const p = parseCalc(req.body);
      if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
      if ('error' in p) return reply.code(400).send(p);
      const out = await tx(async (c) => {
        const k = (await c.query(`SELECT active_version FROM calculation WHERE id = $1 AND owner_user_id = $2 AND status = 'active' FOR UPDATE`, [id, req.userId])).rows[0];
        if (!k) return { status: 404, error: 'Not found, or a system calculation (duplicate it to make your own)' };
        if (await wouldCycle(c, req.userId, id, p.graph)) return { status: 400, error: 'This calculation would end up using itself' };
        await c.query(`UPDATE calculation SET name = $2, description = $3 WHERE id = $1`, [id, p.name, p.description]);
        const problem = await saveVersion(c, req.userId, id, k.active_version + 1, p.graph);
        if (problem) throw new CalcError(problem);
        return { id, version: k.active_version + 1 };
      }).catch((e) => (e instanceof CalcError ? { status: 400, error: e.message } : Promise.reject(e)));
      return 'error' in out ? reply.code((out as { status: number }).status).send({ error: out.error }) : out;
    });

    api.delete('/api/calculations/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
      const used = (await pool.query(
        `SELECT k.name FROM calculation k JOIN calculation_dependency d ON d.calculation_id = k.id AND d.version = k.active_version
         WHERE ${visible} AND d.kind = 'calculation' AND d.ref_id = $2`, [req.userId, id])).rows;
      const rules = (await pool.query(
        `SELECT r.name FROM nudge_rule r JOIN nudge_rule_calculation x ON x.rule_id = r.id AND x.version = r.active_version
         WHERE r.owner_user_id = $1 AND r.status <> 'archived' AND x.calculation_id = $2`, [req.userId, id])).rows;
      used.push(...rules.map((r) => ({ name: `nudge rule "${r.name}"` })));
      if (used.length) return reply.code(409).send({ error: `Still used by: ${used.map((u) => u.name).join(', ')}` });
      const r = await pool.query(`UPDATE calculation SET status = 'archived', updated_at = now() WHERE id = $1 AND owner_user_id = $2 AND status = 'active'`, [id, req.userId]);
      return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found, or a system calculation' });
    });

    // ---- Nudges ---------------------------------------------------------------------------------
    const inbox = async (userId: string, limit: number) =>
      (await pool.query(
        `SELECT n.id, n.title, n.body, n.state, n.created_at AS "createdAt", n.reason, n.rule_id AS "ruleId", n.channel
         FROM nudge n WHERE n.user_id = $1 AND n.state <> 'dismissed' ORDER BY n.created_at DESC LIMIT $2`, [userId, limit])).rows;

    api.get('/api/nudges', async (req) => {
      const items = await inbox(req.userId, 50);
      return { unread: items.filter((n) => n.state === 'delivered').length, items };
    });
    api.post('/api/nudges/seen', async (req) => {
      await pool.query(`UPDATE nudge SET state = 'seen', responded_at = now() WHERE user_id = $1 AND state = 'delivered'`, [req.userId]);
      return { ok: true };
    });
    api.delete('/api/nudges/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const r = isUuid(id) ? await pool.query(`UPDATE nudge SET state = 'dismissed', responded_at = now() WHERE user_id = $1 AND id = $2`, [req.userId, id]) : { rowCount: 0 };
      return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found' });
    });

    const ruleOut = (r: any) => ({
      id: r.id, name: r.name, enabled: r.status === 'active', version: r.version,
      trigger: r.trigger_type === 'event' ? { type: 'event', event: r.trigger_event } : { type: 'schedule', ...r.trigger_schedule },
      condition: normaliseCondition(r.condition_graph.spec), message: r.message.en, firingMode: r.firing_mode, cooldownDays: r.cooldown_days,
      fired: r.fired, lastFiredAt: r.last_fired,
    });
    const ruleSql = `SELECT r.id, r.name, r.status, v.version, v.trigger_type, v.trigger_event, v.trigger_schedule, v.condition_graph, v.message, v.firing_mode,
                            coalesce(extract(day FROM v.cooldown), 0)::int AS cooldown_days,
                            (SELECT count(*)::int FROM nudge n WHERE n.rule_id = r.id) AS fired, (SELECT max(created_at) FROM nudge n WHERE n.rule_id = r.id) AS last_fired
                     FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version
                     WHERE r.owner_user_id = $1 AND r.status <> 'archived'`;

    api.get('/api/nudge-rules', async (req) => (await pool.query(`${ruleSql} ORDER BY r.created_at`, [req.userId])).rows.map(ruleOut));
    /** Option lists for the rule form. */
    api.get('/api/nudge-rules/options', async () => ({
      events: EVENTS, operators: OPS,
      placeholders: { value: 'the value of the first condition', value2: 'the value of the second condition', free_to_spend: 'your free-to-spend amount', per_day: 'free to spend per day', name: 'who the payment is to (missed payments)', amount: 'the expected amount (missed payments)', date: 'the expected date (missed payments)',
        income: 'the income that arrived (payday)', set_aside: 'what to move to your goals (payday)', goals: 'the goals it is for (payday)', left_after: 'income minus what you set aside (payday)', bills_per_month: 'your yearly bills per month (payday)',
        reason: 'why it did not go through (failed transfer)',
        short: 'what is missing for the payment (bill cover)', account: 'the account the payment is taken from (bill cover)', from_account: 'the account the cover comes from (bill cover)', why: 'why it could not be covered (bill cover)',
        setting: 'the preference that changed (preference change)', from: 'its value before (preference change)', to: 'its new value (preference change)',
        what_changed: 'your income pattern before and now (income pattern)', advice: 'what it means for your financial month (income pattern)',
        goal: 'the name of the goal (goal events)', milestone: 'the milestone that was reached (goal events)', balance: 'what is saved (goal events)', target: 'the target amount (goal events)',
        remaining: 'what is still to save (goal events)', progress: 'saved as % of the target (goal events)', pace: 'saved as % of where you should be by now (goal events)',
        needed_per_month: 'what to set aside each month to make it (goal events)', target_date: 'the target date (goal events)', days_left: 'days to the target date (goal events)' },
      goalEvents: [...GOAL_EVENTS],
    }));
    api.get('/api/nudge-rules/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const r = isUuid(id) ? (await pool.query(`${ruleSql} AND r.id = $2`, [req.userId, id])).rows[0] : null;
      return r ? ruleOut(r) : reply.code(404).send({ error: 'Not found' });
    });

    /** Evaluates an unsaved rule against today's numbers and shows the message it would send. Nothing is stored. */
    api.post('/api/nudge-rules/test', async (req, reply) => {
      const rule = req.body as RuleInput;
      if (rule && typeof rule === 'object') rule.condition = normaliseCondition(rule.condition);
      const problem = validateRule(rule);
      if (problem) return reply.code(400).send({ error: problem });
      return tx(async (c) => {
        const types: (Value['type'] | null)[] = [];
        for (const k of rule.condition?.checks ?? []) {
          const g = await loadGraph(c, req.userId, k.calculation);
          const run = g && (await evaluateGraph(g, dataResolver(c, req.userId, today(), [k.calculation])));
          types.push(run?.result.value?.type ?? null);
        }
        // A goal rule is tried on one goal: the first that meets the condition, else the first.
        const goalRule = rule.trigger.type === 'event' && GOAL_EVENTS.has(rule.trigger.event);
        const graph = conditionGraph(rule.condition, types);
        let cond = await evaluateCondition(c, req.userId, today(), graph);
        let sample: Record<string, string> = {};
        if (goalRule) {
          const goals = await loadGoals(c, req.userId);
          if (!goals.length) return { outcome: false, error: 'Add a savings goal first: this rule runs for each goal', values: [], title: '', body: '' };
          let pick = goals[0];
          for (const g of goals) { const r = await evaluateCondition(c, req.userId, today(), graph, g.id); if (g === goals[0] || r.outcome) { cond = r; pick = g; } if (r.outcome) break; }
          sample = goalSubject(pick, today()).vars!;
          if (rule.trigger.type === 'event' && rule.trigger.event === 'goal_milestone' && sample.milestone === '0%') sample.milestone = '25%';
        }
        const fts = await freeToSpend(req.userId);
        const vars = { ...valueVars(cond.values), threshold: String(rule.condition?.checks[0]?.value ?? ''), free_to_spend: fts ? formatValue({ type: 'money', value: fts.amount }) : '',
          per_day: fts ? formatValue({ type: 'money', value: fts.perDay }) : '', name: 'FitPoint', amount: '€29.95', date: '5 Dec', reason: 'There was not enough money in the account.', income: '€2,850.00', set_aside: '€350.00', goals: 'Summer trip, New laptop', left_after: '€2,500.00', bills_per_month: '€95.00', ...sample };
        return { outcome: cond.outcome, error: cond.error ?? null, values: (cond.values ?? []).map((v) => formatValue(v)), title: render(rule.message.title, vars).trim(), body: render(rule.message.body, vars).trim() };
      });
    });

    const writeRule = async (req: FastifyRequest, reply: FastifyReply, id: string | null) => {
      const rule = req.body as RuleInput;
      if (rule && typeof rule === 'object') rule.condition = normaliseCondition(rule.condition);
      const problem = validateRule(rule);
      if (problem) return reply.code(400).send({ error: problem });
      const out = await tx((c) => saveRule(c, req.userId, id, rule)).catch((e) => (e instanceof CalcError ? { error: e.message } : Promise.reject(e)));
      return 'error' in out ? reply.code(400).send(out) : reply.code(id ? 200 : 201).send(out);
    };
    api.post('/api/nudge-rules', (req, reply) => writeRule(req, reply, null));
    api.put('/api/nudge-rules/:id', (req, reply) => {
      const { id } = req.params as { id: string };
      return isUuid(id) ? writeRule(req, reply, id) : reply.code(404).send({ error: 'Not found' });
    });
    /** Switch a rule on or off without changing it. */
    api.patch('/api/nudge-rules/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const enabled = (req.body as { enabled?: unknown } | null)?.enabled;
      if (!isUuid(id) || typeof enabled !== 'boolean') return reply.code(400).send({ error: 'enabled must be true or false' });
      const r = await pool.query(`UPDATE nudge_rule SET status = $3, updated_at = now() WHERE id = $1 AND owner_user_id = $2 AND status <> 'archived'`, [id, req.userId, enabled ? 'active' : 'paused']);
      return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found' });
    });
    api.delete('/api/nudge-rules/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const r = isUuid(id) ? await pool.query(`UPDATE nudge_rule SET status = 'archived', updated_at = now() WHERE id = $1 AND owner_user_id = $2`, [id, req.userId]) : { rowCount: 0 };
      return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found' });
    });

    api.get('/api/accounts', async (req) =>
      (await pool.query(`SELECT id, external_ref AS ref, name, type, currency, balance, in_free_to_spend AS "inFreeToSpend", status, source, brand_name AS "brandName", logo_url AS "logoUrl", ${CONNECTION_COLUMNS},
                                (SELECT count(*)::int FROM transaction t WHERE t.account_id = account.id) AS transactions FROM account WHERE user_id = $1 ORDER BY status, array_position(ARRAY['current','savings','credit_card','cash','other'], type), created_at`, [req.userId])).rows.map((a) => withConnection(a)));
  });
}
