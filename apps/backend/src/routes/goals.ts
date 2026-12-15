import { Goals, type ContractTypes, type GoalView } from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { type Day, today as todayIs } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import {
  laterDate,
  checkMilestones,
  COLS,
  ensureGoalExamples,
  goalStatus,
  loadGoals,
  MILESTONES,
  ON_TRACK_FROM,
  type Goal,
} from '../goals.js';
import { t } from '../i18n.js';
import { categoryById, categoryLabel, categoryIcon } from '../reference.js';
import { isUuid, money } from '../values.js';

/** The schema checks the fields; a category must also exist. */
const unknownCategory = (categoryId: string | null | undefined) =>
  categoryId && !categoryById(categoryId) ? { error: 'Unknown category', field: 'categoryId' } : null;

export async function goalRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  const out = (g: Goal, today: Day): GoalView => {
    const s = goalStatus(g, today);
    const { lastMilestone, ...rest } = g;
    return {
      ...rest,
      category: g.categoryId ? categoryLabel(g.categoryId) : null,
      icon: g.categoryId ? categoryIcon(g.categoryId) : '🎯',
      ...s,
      progress: Math.round(s.progress * 10) / 10,
      pace: s.pace === null ? null : Math.round(s.pace),
      nextMilestone: MILESTONES.find((m) => m > s.progress) ?? null,
      laterDate: laterDate(g, today),
    };
  };

  api.get('/api/goals', { schema: Goals.list.schema }, async (req) => {
    const today = todayIs();
    return {
      goals: (await loadGoals(pool, req.userId)).map((g) => out(g, today)),
      milestones: MILESTONES,
      onTrackFrom: ON_TRACK_FROM,
    };
  });

  api.post('/api/goals', { schema: Goals.create.schema }, async (req, reply) => {
    const b = req.body;
    const today = todayIs();
    const problem = unknownCategory(b.categoryId);
    if (problem) return reply.code(400).send(problem);
    const start = b.startDate ?? today;
    if (b.targetDate <= start)
      return reply.code(400).send({ error: 'The target date must be after the start date', field: 'targetDate' });
    if (b.planKey && !b.lifeEventId)
      return reply.code(400).send({ error: 'A point of a plan needs its life event', field: 'lifeEventId' });
    return txAnswer(reply, async (c, reply) => {
      // A life event of this user only.
      if (
        b.lifeEventId &&
        !(
          await c.query(`SELECT 1 FROM life_event WHERE user_id = $1 AND id = $2 AND state = 'confirmed'`, [
            req.userId,
            b.lifeEventId,
          ])
        ).rowCount
      )
        return reply.code(400).send({ error: 'Unknown life event', field: 'lifeEventId' });
      const first = !(await c.query(`SELECT 1 FROM goal WHERE user_id = $1 LIMIT 1`, [req.userId])).rowCount;
      const balance = b.balance ?? 0;
      // A goal that starts now starts from what is already there; for a start in the past that amount is not known, so the line starts at zero.
      const g = {
        target: b.targetAmount,
        balance,
        startBalance: start >= today ? balance : 0,
        startDate: start,
        targetDate: b.targetDate,
      };
      // What is already saved counts as reached: no confetti for milestones passed before the goal existed here.
      const id = (
        await c.query(
          `INSERT INTO goal (user_id, name, category_id, target_amount, currency, target_date, start_date, balance, monthly_reservation, last_milestone, start_balance, life_event_id, plan_key)
         VALUES ($1,$2,$3,$4,(SELECT base_currency FROM app_user WHERE id = $1),$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [
            req.userId,
            b.name.trim(),
            b.categoryId ?? null,
            g.target,
            g.targetDate,
            g.startDate,
            g.balance,
            b.monthlyReservation ?? 0,
            goalStatus(g, today).milestone,
            g.startBalance,
            b.lifeEventId ?? null,
            b.planKey ?? null,
          ],
        )
      ).rows[0].id as string;
      if (first) await ensureGoalExamples(c, req.userId);
      if (b.monthlyReservation)
        await recompute(c, req.userId, today, { type: 'settings', detail: { goal: id, added: true } });
      return reply.code(201).send({ id });
    });
  });

  /** Changes any field; `balance` sets what is saved, `deposit` adds to it (or takes out, when negative). */
  api.patch('/api/goals/:id', { schema: Goals.change.schema }, async (req, reply) => {
    const { id } = req.params;
    const b = req.body;
    const today = todayIs();
    const problem = unknownCategory(b.categoryId);
    if (problem) return reply.code(400).send(problem);
    if (b.deposit !== undefined && b.balance !== undefined)
      return reply
        .code(400)
        .send({ error: 'Send either a new balance or an amount to add, not both', field: 'deposit' });
    return txAnswer(reply, async (c, reply) => {
      const g = isUuid(id)
        ? ((
            await c.query(`SELECT ${COLS} FROM goal WHERE user_id = $1 AND id = $2 AND status = 'active' FOR UPDATE`, [
              req.userId,
              id,
            ])
          ).rows[0] as Goal | undefined)
        : undefined;
      if (!g) return reply.code(404).send({ error: 'Not found' });
      const next = {
        startBalance: g.startBalance,
        name: b.name?.trim() ?? g.name,
        categoryId: b.categoryId !== undefined ? b.categoryId : g.categoryId,
        target: b.targetAmount ?? g.target,
        startDate: b.startDate ?? g.startDate,
        targetDate: b.targetDate ?? g.targetDate,
        balance: b.deposit !== undefined ? g.balance + b.deposit : (b.balance ?? g.balance),
        monthlyReservation: b.monthlyReservation ?? g.monthlyReservation,
      };
      if (next.balance < 0)
        return reply
          .code(400)
          .send({ error: t('You can take out {amount} at most', { amount: money(g.balance) }), field: 'deposit' });
      if (next.targetDate <= next.startDate)
        return reply.code(400).send({ error: 'The target date must be after the start date', field: 'targetDate' });
      await c.query(
        `UPDATE goal SET name = $2, category_id = $3, target_amount = $4, start_date = $5, target_date = $6, balance = $7, monthly_reservation = $8 WHERE id = $1`,
        [
          id,
          next.name,
          next.categoryId,
          next.target,
          next.startDate,
          next.targetDate,
          next.balance,
          next.monthlyReservation,
        ],
      );
      if (next.monthlyReservation !== g.monthlyReservation)
        await recompute(c, req.userId, today, { type: 'settings', detail: { goal: id } });
      const nudges = await checkMilestones(c, req.userId, today);
      return { ok: true as const, nudges };
    });
  });

  api.delete('/api/goals/:id', { schema: Goals.remove.schema }, async (req, reply) => {
    const { id } = req.params;
    return txAnswer(reply, async (c, reply) => {
      const r = isUuid(id)
        ? (
            await c.query(
              `DELETE FROM goal WHERE user_id = $1 AND id = $2 RETURNING monthly_reservation::float8 AS m`,
              [req.userId, id],
            )
          ).rows[0]
        : null;
      if (!r) return reply.code(404).send({ error: 'Not found' });
      await c.query(`DELETE FROM nudge_rule_user_state WHERE user_id = $1 AND subject_ref = $2`, [req.userId, id]);
      if (r.m) await recompute(c, req.userId, todayIs(), { type: 'settings', detail: { goal: id, removed: true } });
      return { ok: true as const };
    });
  });
}
