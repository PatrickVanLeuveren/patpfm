/**
 * Savings goals: a target amount by a target date, built up from a start date.
 * Pace compares what is saved with a straight line from the start date (and what was there then) to the target on the target date.
 */
import type { FastifyInstance } from 'fastify';
import { recompute } from './budget.js';
import { addDays, diffDays, toDate, today as todayIs, type Day } from './dates.js';
import { pool, txAnswer, type Client } from './db.js';
import { ensureDefaultRules, evaluateRules, saveRule, type RuleInput, type Subject } from './nudges.js';
import { categoryById, categoryIcon, categoryLabel } from './reference.js';
import type { Graph } from './calc.js';

export const MILESTONES = [25, 50, 75, 100];
/** Within 10% of the straight line counts as on track. */
export const ON_TRACK_FROM = 90;
export const AHEAD_FROM = 110;

export interface Goal { id: string; name: string; categoryId: string | null; target: number; balance: number; /** What was already there on the start date. */ startBalance: number; startDate: Day; targetDate: Day; monthlyReservation: number; lastMilestone: number }
export type GoalState = 'reached' | 'overdue' | 'not_started' | 'ahead' | 'on_track' | 'behind';
export interface GoalStatus {
  /** Percent of the target that is saved. */
  progress: number;
  remaining: number;
  /** What a steady saver would have by today. */
  expectedByNow: number;
  /** Saved as a percentage of expectedByNow; null while nothing is expected yet. */
  pace: number | null;
  neededPerMonth: number;
  daysLeft: number;
  /** The highest milestone reached, 0 when none. */
  milestone: number;
  state: GoalState;
}

export function goalStatus(g: Pick<Goal, 'target' | 'balance' | 'startDate' | 'targetDate'> & { startBalance?: number }, today: Day): GoalStatus {
  const total = Math.max(1, diffDays(g.targetDate, g.startDate));
  const elapsed = Math.min(total, Math.max(0, diffDays(today, g.startDate)));
  const from = Math.min(g.startBalance ?? 0, g.target);
  const expectedByNow = Math.round(from + ((g.target - from) * elapsed) / total);
  const progress = g.target > 0 ? (g.balance / g.target) * 100 : 0;
  const pace = expectedByNow > 0 ? (g.balance / expectedByNow) * 100 : null;
  const remaining = Math.max(0, g.target - g.balance);
  const daysLeft = diffDays(g.targetDate, today);
  const neededPerMonth = remaining === 0 ? 0 : daysLeft <= 0 ? remaining : Math.ceil(remaining / Math.max(1, daysLeft / 30.44));
  const milestone = MILESTONES.filter((m) => progress >= m).pop() ?? 0;
  const state: GoalState = remaining === 0 ? 'reached' : daysLeft < 0 ? 'overdue' : today < g.startDate ? 'not_started' : pace === null ? 'on_track' : pace >= AHEAD_FROM ? 'ahead' : pace >= ON_TRACK_FROM ? 'on_track' : 'behind';
  return { progress, remaining, expectedByNow, pace, neededPerMonth, daysLeft, milestone, state };
}

const COLS = `id, name, category_id AS "categoryId", target_amount::float8 AS target, balance::float8 AS balance, start_balance::float8 AS "startBalance", start_date AS "startDate", target_date AS "targetDate",
              monthly_reservation::float8 AS "monthlyReservation", last_milestone AS "lastMilestone"`;

export async function loadGoals(c: Pick<Client, 'query'>, userId: string, id?: string): Promise<Goal[]> {
  return (await c.query(`SELECT ${COLS} FROM goal WHERE user_id = $1 AND status = 'active' ${id ? 'AND id = $2' : ''} ORDER BY target_date, name`, id ? [userId, id] : [userId])).rows;
}

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const money = (cents: number) => eur.format(cents / 100);
const longDay = (d: Day) => toDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** A goal as the subject of a nudge, with everything a message may want to mention. */
export function goalSubject(g: Goal, today: Day, milestone?: number): Subject {
  const s = goalStatus(g, today);
  return {
    id: g.id, name: g.name, amount: g.balance, date: today, key: milestone ? `m${milestone}` : undefined,
    vars: {
      goal: g.name, balance: money(g.balance), target: money(g.target), remaining: money(s.remaining), progress: `${Math.floor(s.progress)}%`,
      milestone: `${milestone ?? s.milestone}%`, pace: s.pace === null ? '—' : `${Math.round(s.pace)}%`, expected_by_now: money(s.expectedByNow),
      needed_per_month: money(s.neededPerMonth), target_date: longDay(g.targetDate), days_left: String(Math.max(0, s.daysLeft)),
    },
  };
}

/**
 * Fires "a goal reaches a milestone" for every goal that passed a new milestone since the last look.
 * Money taken out lowers the mark again, so the milestone counts once more when it is passed a second time.
 */
export async function checkMilestones(c: Client, userId: string, today: Day): Promise<number> {
  const reached: Subject[] = [];
  for (const g of await loadGoals(c, userId)) {
    const m = goalStatus(g, today).milestone;
    if (m === g.lastMilestone) continue;
    await c.query(`UPDATE goal SET last_milestone = $2 WHERE id = $1`, [g.id, m]);
    if (m > g.lastMilestone) reached.push(goalSubject(g, today, m));
  }
  return reached.length ? evaluateRules(c, userId, today, 'goal_milestone', reached) : 0;
}

/** The daily look at every goal; rules on this event see one goal at a time. */
export async function checkGoals(c: Client, userId: string, today: Day): Promise<number> {
  const goals = (await loadGoals(c, userId)).filter((g) => goalStatus(g, today).state !== 'reached');
  return goals.length ? evaluateRules(c, userId, today, 'goal_checked', goals.map((g) => goalSubject(g, today))) : 0;
}

/** The example configuration: one calculation and two rules, ready to edit under Calculations and Nudges. */
export const EXAMPLE_PACE_GRAPH: Graph = { output: 'pace', nodes: [{ id: 'pace', type: 'goal_pace', params: {}, x: 60, y: 60 }], edges: [] };
export const exampleRules = (paceCalculation: string): RuleInput[] => [
  { name: 'Savings milestone reached', trigger: { type: 'event', event: 'goal_milestone' }, condition: null, firingMode: 'level', cooldownDays: 0,
    message: { title: '{{goal}}: {{milestone}} saved 🎉', body: "That's {{balance}} of your {{target}} target. Keep it up!" } },
  { name: 'Savings pace too low', trigger: { type: 'event', event: 'goal_checked' }, condition: { match: 'all', checks: [{ calculation: paceCalculation, op: 'lt', value: ON_TRACK_FROM }] }, firingMode: 'edge', cooldownDays: 14,
    message: { title: '{{goal}} is falling behind 🐢', body: "You're at {{value}} of where you should be by now. Setting aside {{needed_per_month}} a month gets you to {{target}} by {{target_date}}." } },
];

/** Adds the example configuration once: when the household has no rule on a goal event yet and never had a goal. */
export async function ensureGoalExamples(c: Client, userId: string) {
  const has = (await c.query(
    `SELECT 1 FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id WHERE r.owner_user_id = $1 AND v.trigger_event IN ('goal_milestone', 'goal_checked') LIMIT 1`, [userId])).rowCount;
  if (has) return;
  await ensureDefaultRules(c, userId); // the starter set is only added to a household without rules
  const calc = (await c.query(
    `INSERT INTO calculation (owner_user_id, name, description, folder, status, active_version)
     VALUES ($1, 'Savings pace', 'What you saved as a percentage of where a steady saver would be by now. 100% is exactly on schedule.', 'Mine', 'active', 1) RETURNING id`, [userId])).rows[0].id as string;
  await c.query(`INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent) VALUES ($1, 1, $2, 'percentage', '', 'rollup', true)`, [calc, JSON.stringify(EXAMPLE_PACE_GRAPH)]);
  for (const r of exampleRules(calc)) await saveRule(c, userId, null, r);
}

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const isDay = (v: unknown): v is Day => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toDate(v).getTime());
const cents = (v: unknown, min: number): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= 1e12;

/** Checks the fields that are present. Returns a message for the user, or null when they are fine. */
export function validateGoal(b: Record<string, unknown>, whole: boolean): string | null {
  const has = (k: string) => whole || b[k] !== undefined;
  if (has('name') && !(typeof b.name === 'string' && b.name.trim() && b.name.length <= 80)) return 'Give the goal a name (80 characters at most)';
  if (b.categoryId !== undefined && b.categoryId !== null && !(isUuid(b.categoryId) && categoryById(b.categoryId))) return 'Unknown category';
  if (has('targetAmount') && !cents(b.targetAmount, 1)) return 'Fill in the amount you want to save';
  if (has('targetDate') && !isDay(b.targetDate)) return 'Choose the date you want to have it by';
  if (b.startDate !== undefined && !isDay(b.startDate)) return 'Choose the date you start saving';
  if (b.balance !== undefined && !cents(b.balance, 0)) return 'Fill in what you have saved so far (0 or more)';
  if (b.monthlyReservation !== undefined && !cents(b.monthlyReservation, 0)) return 'Fill in what to set aside each month (0 or more)';
  return null;
}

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

/** Two demo goals: one comfortably on schedule, one that fell behind. */
export async function seedDemoGoals(c: Client, userId: string, today: Day) {
  const cat = async (path: string) => (await c.query(`SELECT id FROM category WHERE path = $1`, [path])).rows[0]?.id ?? null;
  const goals: [string, string | null, number, number, Day, Day][] = [
    ['Summer trip to Lisbon', await cat('leisure.holidays'), 180_000, 104_000, addDays(today, -150), addDays(today, 120)],
    ['New laptop', await cat('shopping.electronics'), 140_000, 31_000, addDays(today, -120), addDays(today, 150)],
  ];
  for (const [name, category, target, balance, start, end] of goals) {
    await c.query(
      `INSERT INTO goal (user_id, name, category_id, target_amount, currency, target_date, start_date, balance, last_milestone) VALUES ($1,$2,$3,$4,'EUR',$5,$6,$7,$8)`,
      [userId, name, category, target, end, start, balance, goalStatus({ target, balance, startDate: start, targetDate: end }, today).milestone]);
  }
  await ensureGoalExamples(c, userId);
}
