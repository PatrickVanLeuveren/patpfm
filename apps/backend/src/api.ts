import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { checkPassword, checkToken, issueSession, readSession, recordFailure, tooManyAttempts } from './auth.js';
import { projectBalance, recompute } from './budget.js';
import { config } from './config.js';
import { addDays, addMonths, diffDays, monthStart, today, type Day } from './dates.js';
import { pool, tx } from './db.js';
import { ingest, recategorise, type IncomingTransaction } from './ledger.js';
import { allCategories, categoryById, categoryLabel } from './reference.js';

const COOKIE = 'pfm_session';
const isDay = (v: unknown): v is Day => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

declare module 'fastify' {
  interface FastifyRequest { userId: string }
}

async function demoUserId() {
  const r = await pool.query(`SELECT id FROM app_user ORDER BY created_at LIMIT 1`);
  return r.rows[0]?.id as string | undefined;
}

const SERIES_NAME = `CASE WHEN s.type = 'transfer' THEN 'Transfer to own account' ELSE coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Unknown') END`;

export async function routes(app: FastifyInstance) {
  app.get('/healthz', async () => {
    await pool.query('SELECT 1');
    return { ok: true };
  });

  app.post('/api/login', async (req, reply) => {
    if (tooManyAttempts(req.ip)) return reply.code(429).send({ error: 'Too many attempts. Try again in 15 minutes.' });
    const userId = await demoUserId();
    if (!userId || !checkPassword((req.body as { password?: string } | null)?.password)) {
      recordFailure(req.ip);
      return reply.code(401).send({ error: 'Wrong password' });
    }
    const s = issueSession(userId);
    reply.setCookie(COOKIE, s.value, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.secureCookie, maxAge: s.maxAge });
    return { ok: true };
  });
  app.post('/api/logout', async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    let userId = readSession(req.cookies[COOKIE]);
    if (!userId && checkToken(req.headers.authorization?.replace(/^Bearer /, ''))) userId = (await demoUserId()) ?? null;
    if (!userId) return reply.code(401).send({ error: 'Not signed in' });
    req.userId = userId;
  };

  app.register(async (api) => {
    api.addHook('preHandler', guard);

    api.get('/api/me', async (req) => {
      const u = (await pool.query(`SELECT display_name, base_currency FROM app_user WHERE id = $1`, [req.userId])).rows[0];
      return { name: u.display_name, currency: u.base_currency, today: today() };
    });

    api.get('/api/categories', async () =>
      allCategories().map((c) => ({ id: c.id, path: c.path, level: c.level, name: c.name, label: categoryLabel(c.id), kind: c.kind, parentId: c.parentId })));

    const freeToSpend = async (userId: string) => {
      const r = await pool.query(
        `SELECT r.value, r.computed_at FROM calculation_result r JOIN calculation c ON c.id = r.calculation_id
         WHERE r.user_id = $1 AND c.ref = 'sys.free_to_spend'`, [userId]);
      return r.rows[0] ? { ...r.rows[0].value, computedAt: r.rows[0].computed_at } : null;
    };

    const forecastItems = async (userId: string, until: Day) =>
      (await pool.query(
        `SELECT f.id, f.expected_date AS date, f.amount_expected AS amount, f.amount_min AS min, f.amount_max AS max, f.certainty, f.status,
                ${SERIES_NAME} AS name, s.cadence, s.id AS "seriesId", f.category_id AS "categoryId"
         FROM forecast_item f JOIN recurring_series s ON s.id = f.recurring_series_id
         JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
         LEFT JOIN merchant m ON m.id = s.merchant_id
         WHERE f.user_id = $1 AND f.expected_date <= $2 ORDER BY f.expected_date, f.amount_expected`, [userId, until])
      ).rows.map((r) => ({ ...r, category: categoryLabel(r.categoryId) }));

    api.get('/api/home', async (req) => {
      const t = today();
      const fts = await freeToSpend(req.userId);
      const accounts = (await pool.query(`SELECT id, name, type, balance, in_free_to_spend AS "inFreeToSpend" FROM account WHERE user_id = $1 AND status = 'active' ORDER BY type`, [req.userId])).rows;
      const upcoming = (await forecastItems(req.userId, addDays(t, 30))).filter((i) => i.status === 'expected').slice(0, 6);
      const missed = (await forecastItems(req.userId, t)).filter((i) => i.status === 'missed');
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
      return { today: t, freeToSpend: fts, accounts, upcoming, missed, months, monthToDate: cmp, history };
    });

    api.get('/api/insights', async (req, reply) => {
      const q = req.query as Record<string, string>;
      const t = today();
      const from = isDay(q.from) ? q.from : monthStart(t);
      const to = isDay(q.to) ? q.to : t;
      const direction = q.direction === 'in' ? 'in' : 'out';
      const parent = q.parent ? categoryById(q.parent) : undefined;
      if (q.parent && !parent) return reply.code(400).send({ error: 'Unknown category' });
      const level = Math.min(4, (parent?.level ?? 0) + 1);
      const span = diffDays(to, from) + 1;
      const prevFrom = from === monthStart(from) ? addMonths(from, -1) : addDays(from, -span);
      const prevTo = from === monthStart(from) ? addMonths(to, -1) : addDays(from, -1);
      const scope = parent ? `AND s.cat_l${parent.level} = $5` : '';
      const args = (a: Day, b: Day) => (parent ? [req.userId, a, b, direction, parent.id] : [req.userId, a, b, direction]);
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
        return { id: r.id, name: c.name, amount: r.amount, count: r.count, previous: prevMap.get(r.id) ?? 0, drill: hasChildren && c.id !== parent?.id };
      });
      const merchants = (await pool.query(
        `SELECT m.id, m.display_name AS name, sum(s.amount_sum)::bigint AS amount, sum(s.txn_count)::int AS count
         FROM spend_daily s JOIN merchant m ON m.id = s.merchant_id JOIN category k ON k.id = s.category_id
         WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope}
         GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10`, args(from, to))).rows;
      const trend = (await pool.query(
        `SELECT g::date AS month, coalesce(sum(s.amount_sum), 0)::bigint AS amount
         FROM generate_series($2::date, $3::date, interval '1 month') g
         LEFT JOIN (spend_monthly s JOIN category k ON k.id = s.category_id AND k.kind <> 'transfer')
           ON s.user_id = $1 AND s.month = g AND s.direction = $4 ${scope}
         GROUP BY 1 ORDER BY 1`, args(addMonths(monthStart(to), -11), monthStart(to)))).rows;
      const trail = [];
      for (let c = parent; c; c = c.parentId ? categoryById(c.parentId) : undefined) trail.unshift({ id: c.id, name: c.name });
      return {
        from, to, previousFrom: prevFrom, previousTo: prevTo, direction, trail, categories, merchants, trend,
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
      const open = items.filter((i) => i.status === 'expected');
      return {
        today: t, days, balance, dayToDayPerDay: perDay, periodEnd: fts?.periodEnd, items: open, missed: items.filter((i) => i.status === 'missed'),
        projection, lowPoint: low,
        totals: { income: open.filter((i) => i.amount > 0).reduce((s, i) => s + i.amount, 0), payments: -open.filter((i) => i.amount < 0).reduce((s, i) => s + i.amount, 0) },
      };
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
      if (isUuid(q.series)) { args.push(q.series); where.push(`t.recurring_series_id = $${args.length}`); }
      if (isDay(q.from)) { args.push(q.from); where.push(`t.booking_date >= $${args.length}`); }
      if (isDay(q.to)) { args.push(q.to); where.push(`t.booking_date <= $${args.length}`); }
      const sql = `FROM transaction t JOIN merchant m ON m.id = t.merchant_id JOIN category k ON k.id = t.category_id
                   JOIN account a ON a.id = t.account_id WHERE ${where.join(' AND ')}`;
      const total = (await pool.query(`SELECT count(*)::int AS n ${sql}`, args)).rows[0].n;
      const rows = (await pool.query(
        `SELECT t.id, t.booking_date AS date, t.amount, t.description, t.counterparty_name AS counterparty, m.display_name AS merchant,
                t.category_id AS "categoryId", t.category_source AS "categorySource", a.name AS account,
                t.recurring_series_id IS NOT NULL AS recurring, t.is_internal_transfer AS internal
         ${sql} ORDER BY t.booking_date DESC, t.created_at DESC, t.id LIMIT ${limit} OFFSET ${offset}`, args)).rows;
      return { total, items: rows.map((r) => ({ ...r, category: categoryLabel(r.categoryId) })) };
    });

    api.patch('/api/transactions/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const categoryId = (req.body as { categoryId?: string } | null)?.categoryId;
      if (!isUuid(id) || !isUuid(categoryId) || !categoryById(categoryId)) return reply.code(400).send({ error: 'Unknown transaction or category' });
      const ok = await tx(async (c) => {
        if (!(await recategorise(c, req.userId, id, categoryId))) return false;
        await recompute(c, req.userId, today(), { type: 'transaction', detail: { recategorised: id } });
        return true;
      });
      return ok ? { ok: true } : reply.code(404).send({ error: 'Not found' });
    });

    api.get('/api/recurring', async (req) =>
      (await pool.query(
        `SELECT s.id, ${SERIES_NAME} AS name, s.type, s.direction, s.cadence, s.amount_expected AS amount, s.amount_min AS min, s.amount_max AS max,
                s.next_expected AS "nextExpected", s.last_seen AS "lastSeen", s.occurrences, s.confidence, s.status,
                s.confirmed_by_user AS confirmed, s.category_id AS "categoryId", a.name AS account
         FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id
         WHERE s.user_id = $1 AND a.in_free_to_spend ORDER BY (s.status = 'active') DESC, s.direction, s.amount_expected DESC`, [req.userId])
      ).rows.map((r) => ({ ...r, category: categoryLabel(r.categoryId) })));

    api.patch('/api/recurring/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const status = (req.body as { status?: string } | null)?.status;
      if (!isUuid(id) || !['active', 'rejected', 'paused'].includes(status ?? '')) return reply.code(400).send({ error: 'status must be active, paused or rejected' });
      const n = await tx(async (c) => {
        const r = await c.query(`UPDATE recurring_series SET status = $3, confirmed_by_user = ($3 = 'active'), updated_at = now() WHERE user_id = $1 AND id = $2`, [req.userId, id, status]);
        if (r.rowCount) await recompute(c, req.userId, today(), { type: 'settings', detail: { series: id, status } });
        return r.rowCount;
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
        const fts = await recompute(c, req.userId, today(), { type: 'transaction', detail: { batch: result.inserted } });
        return { ...result, freeToSpend: fts.amount };
      });
    });

    api.patch('/api/accounts/:id', async (req, reply) => {
      const { id } = req.params as { id: string };
      const b = (req.body ?? {}) as { name?: string; balance?: number; inFreeToSpend?: boolean };
      if (!isUuid(id) || (b.name !== undefined && (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 80)) ||
          (b.balance !== undefined && !Number.isInteger(b.balance)) || (b.inFreeToSpend !== undefined && typeof b.inFreeToSpend !== 'boolean'))
        return reply.code(400).send({ error: 'name (text), balance (integer cents) and inFreeToSpend (true/false) are accepted' });
      const n = await tx(async (c) => {
        const r = await c.query(
          `UPDATE account SET name = coalesce($3, name), balance = coalesce($4, balance), in_free_to_spend = coalesce($5, in_free_to_spend),
                  balance_at = now(), updated_at = now() WHERE user_id = $1 AND id = $2`,
          [req.userId, id, b.name?.trim() ?? null, b.balance ?? null, b.inFreeToSpend ?? null]);
        if (r.rowCount) await recompute(c, req.userId, today(), { type: 'settings', detail: { account: id } });
        return r.rowCount;
      });
      return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
    });

    api.get('/api/accounts', async (req) =>
      (await pool.query(`SELECT id, external_ref AS ref, name, type, currency, balance, in_free_to_spend AS "inFreeToSpend" FROM account WHERE user_id = $1 ORDER BY type`, [req.userId])).rows);
  });
}
