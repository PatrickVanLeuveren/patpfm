import { LifeEvents, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { addDays, today, type Day } from '../dates.js';
import { pool } from '../db.js';
import { workOutPurchase } from '../homebuy.js';
import { lifeEvents, lifeKinds } from '../lifeevents.js';
import { LIFE_PLANS, type LifeEventKind } from '../lifeplans.js';
import { isUuid } from '../values.js';

const DAY_ERROR = { error: 'Fill in the day: at most five years ago, or up to ten years ahead', field: 'on' };
/** A life event may be five years past, or up to ten years ahead. */
const dayFits = (on: Day, t: Day) => on >= addDays(t, -5 * 366) && on <= addDays(t, 10 * 366);

/** Life events: what the user says happened or plans, each with a plan, and the app's questions. */
export function lifeEventRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/life-events', { schema: LifeEvents.list.schema }, async (req) => ({
    events: await lifeEvents(pool, req.userId, today()),
    kinds: lifeKinds(),
  }));

  api.post('/api/life-events', { schema: LifeEvents.create.schema }, async (req, reply) => {
    const { kind, on } = req.body;
    if (!dayFits(on, today())) return reply.code(400).send(DAY_ERROR);
    const id = (
      await pool.query(
        `INSERT INTO life_event (user_id, kind, happened_on, source, state) VALUES ($1, $2, $3, 'told', 'confirmed')
         ON CONFLICT (user_id, kind, happened_on) DO UPDATE SET state = 'confirmed', updated_at = now()
         RETURNING id`,
        [req.userId, kind, on],
      )
    ).rows[0].id as string;
    return reply.code(201).send({ id });
  });

  api.patch('/api/life-events/:id', { schema: LifeEvents.change.schema }, async (req, reply) => {
    const { id } = req.params;
    const { state, on, done, changes } = req.body;
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    if (on && !dayFits(on, today())) return reply.code(400).send(DAY_ERROR);
    const row = (await pool.query(`SELECT kind FROM life_event WHERE user_id = $1 AND id = $2`, [req.userId, id]))
      .rows[0];
    if (!row) return reply.code(404).send({ error: 'Not found' });
    const plan = LIFE_PLANS[row.kind as LifeEventKind];
    const keys = new Set(plan.checks.map((k) => k.key));
    if (done?.some((k) => !keys.has(k)))
      return reply.code(400).send({ error: 'Unknown point of the plan', field: 'done' });
    const changeKeys = new Set(plan.changes.map((ch) => ch.key));
    if (changes && Object.keys(changes).some((k) => !changeKeys.has(k)))
      return reply.code(400).send({ error: 'Unknown change of the plan', field: 'changes' });
    try {
      await pool.query(
        `UPDATE life_event SET state = coalesce($3, state), happened_on = coalesce($4::date, happened_on),
                done = coalesce($5::text[], done), changes = changes || coalesce($6::jsonb, '{}'), updated_at = now()
         WHERE user_id = $1 AND id = $2`,
        [
          req.userId,
          id,
          state ?? null,
          on ?? null,
          done ? [...new Set(done)] : null,
          changes ? JSON.stringify(changes) : null,
        ],
      );
    } catch (e) {
      if ((e as { code?: string }).code === '23505')
        return reply.code(400).send({ error: 'This life event is already there on that day', field: 'on' });
      throw e;
    }
    return { ok: true as const };
  });

  api.put('/api/life-events/:id/purchase', { schema: LifeEvents.purchase.schema }, async (req, reply) => {
    const { id } = req.params;
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    const b = req.body;
    const input = {
      price: b.price,
      income: b.income,
      partnerIncome: b.partnerIncome || null,
      ratePct: b.ratePct,
      fixedYears: b.fixedYears,
      label: b.label,
      starter: b.starter,
      premium: b.premium,
    };
    // What is worked out takes the place of own amounts set before for the mortgage and the insurance.
    const saved = await pool.query(
      `UPDATE life_event SET purchase = $3::jsonb, changes = changes - 'mortgage' - 'life_insurance', updated_at = now()
       WHERE user_id = $1 AND id = $2 AND kind = 'home_bought' RETURNING id`,
      [req.userId, id, JSON.stringify(input)],
    );
    if (saved.rowCount) return { ...input, result: workOutPurchase(input) };
    const found = await pool.query(`SELECT 1 FROM life_event WHERE user_id = $1 AND id = $2`, [req.userId, id]);
    return found.rowCount
      ? reply.code(400).send({ error: 'What you can borrow is worked out for buying a home only' })
      : reply.code(404).send({ error: 'Not found' });
  });

  api.delete('/api/life-events/:id/purchase', { schema: LifeEvents.clearPurchase.schema }, async (req, reply) => {
    const { id } = req.params;
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    const cleared = await pool.query(
      `UPDATE life_event SET purchase = NULL, updated_at = now() WHERE user_id = $1 AND id = $2`,
      [req.userId, id],
    );
    return cleared.rowCount ? { ok: true as const } : reply.code(404).send({ error: 'Not found' });
  });

  api.delete('/api/life-events/:id', { schema: LifeEvents.remove.schema }, async (req, reply) => {
    const { id } = req.params;
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    // What the user told is removed; a question the app asked is answered with no, so it is not asked again.
    const told = await pool.query(`DELETE FROM life_event WHERE user_id = $1 AND id = $2 AND source = 'told'`, [
      req.userId,
      id,
    ]);
    if (told.rowCount) return { ok: true as const };
    const asked = await pool.query(
      `UPDATE life_event SET state = 'dismissed', updated_at = now() WHERE user_id = $1 AND id = $2 AND source = 'detected'`,
      [req.userId, id],
    );
    return asked.rowCount ? { ok: true as const } : reply.code(404).send({ error: 'Not found' });
  });
}
