import { queueState } from '../queue.js';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { today } from '../dates.js';
import { pool } from '../db.js';
import { adminAccess } from '../reporting.js';

export async function reportingRoutes(api: FastifyInstance) {
  api.get('/api/admin-access', async (req) => ({
    access: await adminAccess(),
    canChange: req.role === 'administrator',
  }));
  api.put('/api/admin-access', async (req, reply) => {
    if (req.role !== 'administrator')
      return reply.code(403).send({ error: 'Only an administrator can change who sees the admin parts' });
    const access = (req.body as { access?: unknown } | null)?.access;
    if (access !== 'everyone' && access !== 'administrators')
      return reply.code(400).send({ error: 'Choose everyone or administrators' });
    await pool.query(
      `INSERT INTO app_setting (key, value) VALUES ('admin_access', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [JSON.stringify(access)],
    );
    return { access };
  });

  api.get('/api/reporting', async (req) => {
    const all = req.role === 'administrator';
    // $1 is the user to narrow to, or null for everyone.
    const who = [all ? null : req.userId];
    const q = (sql: string) => pool.query(sql, who).then((r) => r.rows);
    const [runs, rounds, changes, results, nudges, messages, totals] = await Promise.all([
      q(`SELECT r.id, u.display_name AS "user", r.batch_id AS round, r.cause_type AS cause, r.cause_detail AS detail, r.started_at AS "startedAt",
                r.duration_ms::float AS ms, r.steps, r.stats, r.rules, r.value_before AS before, r.value_after AS after
         FROM recompute_run r JOIN app_user u ON u.id = r.user_id WHERE $1::uuid IS NULL OR r.user_id = $1 ORDER BY r.id DESC LIMIT 60`),
      q(`SELECT b.id, b.cause, b.started_at AS "startedAt", b.duration_ms::float AS ms, b.users, b.concurrency, b.failed,
                (SELECT coalesce(sum(r.duration_ms), 0)::float FROM recompute_run r WHERE r.batch_id = b.id) AS "workMs"
         FROM refresh_batch b WHERE $1::uuid IS NULL OR EXISTS (SELECT 1 FROM recompute_run r WHERE r.batch_id = b.id AND r.user_id = $1) ORDER BY b.id DESC LIMIT 10`),
      q(`SELECT h.id, u.display_name AS "user", k.name, k.ref, h.previous_value AS previous, h.value, h.cause_type AS cause, h.cause_detail AS detail, h.at
         FROM calculation_history h JOIN calculation k ON k.id = h.calculation_id JOIN app_user u ON u.id = h.user_id
         WHERE $1::uuid IS NULL OR h.user_id = $1 ORDER BY h.at DESC LIMIT 40`),
      q(`SELECT u.display_name AS "user", k.name, k.ref, r.value, r.computed_at AS at, r.is_stale AS stale
         FROM calculation_result r JOIN calculation k ON k.id = r.calculation_id JOIN app_user u ON u.id = r.user_id
         WHERE $1::uuid IS NULL OR r.user_id = $1 ORDER BY r.computed_at DESC LIMIT 40`),
      q(`SELECT n.id, u.display_name AS "user", n.title, n.body, n.reason, n.state, n.channel, n.created_at AS at
         FROM nudge n JOIN app_user u ON u.id = n.user_id WHERE $1::uuid IS NULL OR n.user_id = $1 ORDER BY n.created_at DESC LIMIT 40`),
      q(`SELECT o.id, o.topic, o.user_id AS key, u.display_name AS "user", o.event_type AS type, o.payload, o.historical, o.created_at AS at, o.published_at AS "publishedAt"
         FROM outbox o LEFT JOIN app_user u ON u.id = o.user_id WHERE o.topic IS NOT NULL AND ($1::uuid IS NULL OR o.user_id = $1) ORDER BY o.id DESC LIMIT 100`),
      q(`SELECT (SELECT count(*)::int FROM recompute_run r WHERE ($1::uuid IS NULL OR r.user_id = $1) AND r.started_at > now() - interval '24 hours') AS runs,
                (SELECT count(*)::int FROM nudge n WHERE ($1::uuid IS NULL OR n.user_id = $1) AND n.created_at > now() - interval '24 hours') AS nudges,
                (SELECT count(*)::int FROM outbox o WHERE o.topic IS NOT NULL AND ($1::uuid IS NULL OR o.user_id = $1) AND o.published_at IS NULL) AS waiting,
                (SELECT count(*)::int FROM outbox o WHERE o.topic IS NOT NULL AND ($1::uuid IS NULL OR o.user_id = $1)) AS messages`),
    ]);
    return {
      scope: all ? 'all users' : 'you',
      today: today(),
      totals: totals[0],
      runs,
      rounds,
      changes,
      results,
      nudges,
      messages,
      // The users waiting to be brought up to date right now.
      queue: await queueState(),
      // How the predictions are made, as the code does it today. Nothing here is a setting.
      method: {
        refreshConcurrency: config.refreshConcurrency,
        window: 'after a feed: the counterparties with new transactions; otherwise all booked transactions',
        preparedData: false,
        recomputeDelayMs: config.recomputeDelayMs,
        dayRollSpreadMinutes: config.dayRollSpreadMinutes,
        canRelay: all,
      },
    };
  });
}
