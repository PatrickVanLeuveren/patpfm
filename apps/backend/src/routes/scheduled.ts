import type { FastifyInstance } from 'fastify';
import { tooManyAttempts } from '../auth.js';
import { recompute } from '../recompute.js';
import { CADENCES } from '../commitments.js';
import { today as todayIs, type Day, addDays } from '../dates.js';
import { pool, tx } from '../db.js';
import { MAX_AMOUNT, passwordOk } from '../payments.js';
import { nextDate } from '../recurring.js';
import { MAX_AHEAD_DAYS, dom, listScheduled, runScheduled, askBank } from '../scheduled.js';
import { isUuid, isDay } from '../values.js';
import { t } from '../i18n.js';

export async function scheduledRoutes(api: FastifyInstance) {
  /**
   * Changes a scheduled payment of yours: `paused`, `amount`, `description`, `nextDate`, `cadence`,
   * `endDate`. A new amount for someone else is confirmed with `password`.
   */
  api.patch('/api/scheduled/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as {
      paused?: unknown;
      amount?: unknown;
      description?: unknown;
      nextDate?: unknown;
      cadence?: unknown;
      endDate?: unknown;
      password?: unknown;
    };
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    const k = (
      await pool.query(
        `SELECT id, origin, to_account_id, (-amount)::float8 AS amount, due_date, cadence, end_date, paused_at FROM payment_commitment WHERE id = $1 AND user_id = $2 AND kind = 'payment_order' AND status = 'open'`,
        [id, req.userId],
      )
    ).rows[0];
    if (!k) return reply.code(404).send({ error: 'Not found' });
    if (k.origin !== 'app')
      return reply.code(409).send({ error: 'This payment order is at your bank: change it there' });
    const today = todayIs();
    const set: Record<string, unknown> = {};
    if (b.amount !== undefined && b.amount !== k.amount) {
      if (!Number.isInteger(b.amount) || (b.amount as number) <= 0 || (b.amount as number) > MAX_AMOUNT)
        return reply.code(400).send({ error: 'Fill in an amount above zero', field: 'amount' });
      if (!k.to_account_id) {
        if (tooManyAttempts(req.ip))
          return reply
            .code(429)
            .send({ error: 'Too many wrong passwords. Try again in 15 minutes.', field: 'password' });
        if (!(await passwordOk(req.userId, b.password, req.ip)))
          return reply
            .code(403)
            .send({ error: 'A new amount for someone else is confirmed with your password', field: 'password' });
      }
      set.amount = -(b.amount as number);
    }
    if (b.description !== undefined) {
      const d = typeof b.description === 'string' ? b.description.trim().replace(/\s+/g, ' ') : '';
      if (d.length > 140)
        return reply.code(400).send({ error: 'The description can be 140 characters at most', field: 'description' });
      set.description = d || null;
    }
    const cadence = b.cadence === undefined ? k.cadence : b.cadence === null || b.cadence === 'once' ? null : b.cadence;
    if (cadence !== null && !(CADENCES as unknown[]).includes(cadence))
      return reply
        .code(400)
        .send({ error: t('How often is one of: once, {list}', { list: CADENCES.join(', ') }), field: 'cadence' });
    if (b.cadence !== undefined) set.cadence = cadence;
    let next: Day = k.due_date;
    if (b.nextDate !== undefined) {
      if (!isDay(b.nextDate) || b.nextDate < today || b.nextDate > addDays(today, MAX_AHEAD_DAYS))
        return reply.code(400).send({ error: 'Choose a date from today until a year ahead', field: 'nextDate' });
      if (
        (await pool.query(`SELECT 1 FROM transfer_request WHERE commitment_id = $1 AND due_on = $2`, [id, b.nextDate]))
          .rowCount
      )
        return reply.code(409).send({ error: 'That date was carried out already', field: 'nextDate' });
      next = b.nextDate;
      set.due_date = next;
    }
    if (b.endDate !== undefined) {
      if (b.endDate !== null && b.endDate !== '' && (!isDay(b.endDate) || b.endDate < next))
        return reply.code(400).send({ error: 'The last date cannot be before the next one', field: 'endDate' });
      set.end_date = b.endDate || null;
    }
    if (b.paused === true && !k.paused_at) set.paused_at = new Date().toISOString();
    if (b.paused === false && k.paused_at) {
      set.paused_at = null;
      // Dates that passed while paused are skipped; a single payment simply goes today.
      if (next < today) {
        if (!cadence) next = today;
        else for (let i = 0; next < today && i < 500; i++) next = nextDate(next, cadence, dom(next, cadence));
        if (k.end_date && next > k.end_date)
          return reply.code(409).send({
            error: 'Its last date passed while it was paused. Cancel it, or set a later last date.',
            field: 'paused',
          });
        set.due_date = next;
      }
    }
    const cols = Object.keys(set);
    if (cols.length) {
      await pool.query(
        `UPDATE payment_commitment SET ${cols.map((col, i) => `${col} = $${i + 3}`).join(', ')}, updated_at = now() WHERE id = $1 AND user_id = $2`,
        [id, req.userId, ...cols.map((col) => set[col])],
      );
      await runScheduledNow(req.userId);
    }
    return (await listScheduled(pool, req.userId)).find((x) => x.id === id) ?? { id, done: true };
  });

  /** Cancels a scheduled payment of yours. Dates already carried out stay as they are. */
  api.delete('/api/scheduled/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    const k = (
      await pool.query(
        `SELECT origin FROM payment_commitment WHERE id = $1 AND user_id = $2 AND kind = 'payment_order' AND status = 'open'`,
        [id, req.userId],
      )
    ).rows[0];
    if (!k) return reply.code(404).send({ error: 'Not found' });
    if (k.origin !== 'app')
      return reply.code(409).send({ error: 'This payment order is at your bank: cancel it there' });
    await tx(async (c) => {
      await c.query(`UPDATE payment_commitment SET status = 'cancelled', updated_at = now() WHERE id = $1`, [id]);
      await recompute(c, req.userId, todayIs(), { type: 'settings', detail: { scheduledPaymentCancelled: id } });
    });
    return { ok: true };
  });
}
/** Runs the scheduled payments of one user now (a first date of today, a resumed order) and recomputes. */
export async function runScheduledNow(userId: string) {
  const today = todayIs();
  const ids = await tx(async (c) => {
    const ids = await runScheduled(c, userId, today);
    await recompute(c, userId, today, { type: 'settings', detail: { scheduledPayments: ids.length } });
    return ids;
  });
  askBank(userId, ids, recompute);
  return ids;
}
