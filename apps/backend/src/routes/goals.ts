import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { type Day, today as todayIs } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { checkMilestones, COLS, ensureGoalExamples, goalStatus, isUuid, loadGoals, MILESTONES, money, ON_TRACK_FROM, validateGoal, type Goal } from '../goals.js';
import { categoryLabel, categoryIcon } from '../reference.js';

export async function goalRoutes(api: FastifyInstance) {
  const out = (g: Goal, today: Day) => {
    const s = goalStatus(g, today);
    const { lastMilestone, ...rest } = g;
    return { ...rest, category: g.categoryId ? categoryLabel(g.categoryId) : null, icon: g.categoryId ? categoryIcon(g.categoryId) : '🎯',
      ...s, progress: Math.round(s.progress * 10) / 10, pace: s.pace === null ? null : Math.round(s.pace), nextMilestone: MILESTONES.find((m) => m > s.progress) ?? null };
  };

  api.get('/api/goals', async (req) => {
    const today = todayIs();
    return { goals: (await loadGoals(pool, req.userId)).map((g) => out(g, today)), milestones: MILESTONES, onTrackFrom: ON_TRACK_FROM };
  });

  api.post('/api/goals', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const today = todayIs();
    const problem = validateGoal(b, true);
    if (problem) return reply.code(400).send({ error: problem });
    const start = (b.startDate as Day | undefined) ?? today;
    if ((b.targetDate as Day) <= start) return reply.code(400).send({ error: 'The target date must be after the start date' });
    return txAnswer(reply, async (c, reply) => {
      const first = !(await c.query(`SELECT 1 FROM goal WHERE user_id = $1 LIMIT 1`, [req.userId])).rowCount;
      const balance = (b.balance as number | undefined) ?? 0;
      // A goal that starts now starts from what is already there; for a start in the past that amount is not known, so the line starts at zero.
      const g = { target: b.targetAmount as number, balance, startBalance: start >= today ? balance : 0, startDate: start, targetDate: b.targetDate as Day };
      // What is already saved counts as reached: no confetti for milestones passed before the goal existed here.
      const id = (await c.query(
        `INSERT INTO goal (user_id, name, category_id, target_amount, currency, target_date, start_date, balance, monthly_reservation, last_milestone, start_balance)
         VALUES ($1,$2,$3,$4,(SELECT base_currency FROM app_user WHERE id = $1),$5,$6,$7,$8,$9,$10) RETURNING id`,
        [req.userId, (b.name as string).trim(), b.categoryId ?? null, g.target, g.targetDate, g.startDate, g.balance, b.monthlyReservation ?? 0, goalStatus(g, today).milestone, g.startBalance])).rows[0].id as string;
      if (first) await ensureGoalExamples(c, req.userId);
      if (b.monthlyReservation) await recompute(c, req.userId, today, { type: 'settings', detail: { goal: id, added: true } });
      return reply.code(201).send({ id });
    });
  });

  /** Changes any field; `balance` sets what is saved, `deposit` adds to it (or takes out, when negative). */
  api.patch('/api/goals/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as Record<string, unknown>;
    const today = todayIs();
    const problem = validateGoal(b, false);
    if (problem) return reply.code(400).send({ error: problem });
    if (b.deposit !== undefined && !(Number.isSafeInteger(b.deposit) && b.deposit !== 0 && Math.abs(b.deposit as number) <= 1e12)) return reply.code(400).send({ error: 'Fill in an amount to add or take out' });
    if (b.deposit !== undefined && b.balance !== undefined) return reply.code(400).send({ error: 'Send either a new balance or an amount to add, not both' });
    return txAnswer(reply, async (c, reply) => {
      const g = isUuid(id) ? (await c.query(`SELECT ${COLS} FROM goal WHERE user_id = $1 AND id = $2 AND status = 'active' FOR UPDATE`, [req.userId, id])).rows[0] as Goal | undefined : undefined;
      if (!g) return reply.code(404).send({ error: 'Not found' });
      const next = {
        startBalance: g.startBalance,
        name: b.name !== undefined ? (b.name as string).trim() : g.name, categoryId: b.categoryId !== undefined ? (b.categoryId as string | null) : g.categoryId,
        target: (b.targetAmount as number | undefined) ?? g.target, startDate: (b.startDate as Day | undefined) ?? g.startDate, targetDate: (b.targetDate as Day | undefined) ?? g.targetDate,
        balance: b.deposit !== undefined ? g.balance + (b.deposit as number) : (b.balance as number | undefined) ?? g.balance, monthlyReservation: (b.monthlyReservation as number | undefined) ?? g.monthlyReservation,
      };
      if (next.balance < 0) return reply.code(400).send({ error: `You can take out ${money(g.balance)} at most` });
      if (next.targetDate <= next.startDate) return reply.code(400).send({ error: 'The target date must be after the start date' });
      await c.query(`UPDATE goal SET name = $2, category_id = $3, target_amount = $4, start_date = $5, target_date = $6, balance = $7, monthly_reservation = $8 WHERE id = $1`,
        [id, next.name, next.categoryId, next.target, next.startDate, next.targetDate, next.balance, next.monthlyReservation]);
      if (next.monthlyReservation !== g.monthlyReservation) await recompute(c, req.userId, today, { type: 'settings', detail: { goal: id } });
      const nudges = await checkMilestones(c, req.userId, today);
      return { ok: true, nudges };
    });
  });

  api.delete('/api/goals/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    return txAnswer(reply, async (c, reply) => {
      const r = isUuid(id) ? (await c.query(`DELETE FROM goal WHERE user_id = $1 AND id = $2 RETURNING monthly_reservation::float8 AS m`, [req.userId, id])).rows[0] : null;
      if (!r) return reply.code(404).send({ error: 'Not found' });
      await c.query(`DELETE FROM nudge_rule_user_state WHERE user_id = $1 AND subject_ref = $2`, [req.userId, id]);
      if (r.m) await recompute(c, req.userId, todayIs(), { type: 'settings', detail: { goal: id, removed: true } });
      return { ok: true };
    });
  });
}
