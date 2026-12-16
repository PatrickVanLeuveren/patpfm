/**
 * Savings goals: a target amount by a target date, built up from a start date.
 * Pace compares what is saved with a straight line from the start date (and what was there then) to the target on the target date.
 */
import { addDays, diffDays, toDate, type Day } from './dates.js';
import { type Client } from './db.js';
import { ensureDefaultRules, evaluateRules, saveRule, type RuleInput, type Subject } from './nudges.js';
import type { Graph } from './calc.js';
import { msg } from './i18n.js';
import { locale } from './language.js';
import { money } from './values.js';

export const MILESTONES = [25, 50, 75, 100];
/** Within 10% of the straight line counts as on track. */
export const ON_TRACK_FROM = 90;
export const AHEAD_FROM = 110;

export interface Goal {
  id: string;
  name: string;
  categoryId: string | null;
  target: number;
  balance: number;
  /** What was already there on the start date. */ startBalance: number;
  startDate: Day;
  targetDate: Day;
  monthlyReservation: number;
  lastMilestone: number;
  lifeEventId: string | null;
}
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

export function goalStatus(
  g: Pick<Goal, 'target' | 'balance' | 'startDate' | 'targetDate'> & { startBalance?: number },
  today: Day,
): GoalStatus {
  const total = Math.max(1, diffDays(g.targetDate, g.startDate));
  const elapsed = Math.min(total, Math.max(0, diffDays(today, g.startDate)));
  const from = Math.min(g.startBalance ?? 0, g.target);
  const expectedByNow = Math.round(from + ((g.target - from) * elapsed) / total);
  const progress = g.target > 0 ? (g.balance / g.target) * 100 : 0;
  const pace = expectedByNow > 0 ? (g.balance / expectedByNow) * 100 : null;
  const remaining = Math.max(0, g.target - g.balance);
  const daysLeft = diffDays(g.targetDate, today);
  const neededPerMonth =
    remaining === 0 ? 0 : daysLeft <= 0 ? remaining : Math.ceil(remaining / Math.max(1, daysLeft / 30.44));
  const milestone = MILESTONES.filter((m) => progress >= m).pop() ?? 0;
  const state: GoalState =
    remaining === 0
      ? 'reached'
      : daysLeft < 0
        ? 'overdue'
        : today < g.startDate
          ? 'not_started'
          : pace === null
            ? 'on_track'
            : pace >= AHEAD_FROM
              ? 'ahead'
              : pace >= ON_TRACK_FROM
                ? 'on_track'
                : 'behind';
  return { progress, remaining, expectedByNow, pace, neededPerMonth, daysLeft, milestone, state };
}

/**
 * For a goal that is behind: the day the target is reached when saving goes on as it did so far
 * (what was added since the start, per day), or else with what is set aside each month. Null when
 * the goal is not behind, or when nothing was saved and nothing is set aside: then there is no pace
 * to go by.
 */
export function laterDate(
  g: Pick<Goal, 'target' | 'balance' | 'startDate' | 'targetDate'> & {
    startBalance?: number;
    monthlyReservation?: number;
  },
  today: Day,
): Day | null {
  const s = goalStatus(g, today);
  if (s.state !== 'behind') return null;
  const saved = g.balance - Math.min(g.startBalance ?? 0, g.target),
    elapsed = diffDays(today, g.startDate);
  const perDay = saved > 0 && elapsed > 0 ? saved / elapsed : (g.monthlyReservation ?? 0) / 30.44;
  if (perDay <= 0) return null;
  const days = Math.ceil(s.remaining / perDay);
  // Later than the date it has, and not further than thirty years: beyond that it is no plan.
  return days > 30 * 365 || days <= s.daysLeft ? null : addDays(today, days);
}

export const COLS = `id, name, category_id AS "categoryId", target_amount::float8 AS target, balance::float8 AS balance, start_balance::float8 AS "startBalance", start_date AS "startDate", target_date AS "targetDate",
              monthly_reservation::float8 AS "monthlyReservation", last_milestone AS "lastMilestone", life_event_id AS "lifeEventId"`;

export async function loadGoals(c: Pick<Client, 'query'>, userId: string, id?: string): Promise<Goal[]> {
  return (
    await c.query(
      `SELECT ${COLS} FROM goal WHERE user_id = $1 AND status = 'active' ${id ? 'AND id = $2' : ''} ORDER BY target_date, name`,
      id ? [userId, id] : [userId],
    )
  ).rows;
}

const longDay = (d: Day) =>
  toDate(d).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** A goal as the subject of a nudge, with everything a message may want to mention. */
export function goalSubject(g: Goal, today: Day, milestone?: number): Subject {
  const s = goalStatus(g, today);
  return {
    id: g.id,
    name: g.name,
    amount: g.balance,
    date: today,
    key: milestone ? `m${milestone}` : undefined,
    vars: {
      goal: g.name,
      balance: money(g.balance),
      target: money(g.target),
      remaining: money(s.remaining),
      progress: `${Math.floor(s.progress)}%`,
      milestone: `${milestone ?? s.milestone}%`,
      pace: s.pace === null ? '—' : `${Math.round(s.pace)}%`,
      expected_by_now: money(s.expectedByNow),
      needed_per_month: money(s.neededPerMonth),
      target_date: longDay(g.targetDate),
      days_left: String(Math.max(0, s.daysLeft)),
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
  return goals.length
    ? evaluateRules(
        c,
        userId,
        today,
        'goal_checked',
        goals.map((g) => goalSubject(g, today)),
      )
    : 0;
}

/** The example configuration: one calculation and two rules, ready to edit under Calculations and Nudges. */
export const EXAMPLE_PACE_GRAPH: Graph = {
  output: 'pace',
  nodes: [{ id: 'pace', type: 'goal_pace', params: {}, x: 60, y: 60 }],
  edges: [],
};
export const exampleRules = (paceCalculation: string): RuleInput[] => [
  {
    name: 'Savings milestone reached',
    trigger: { type: 'event', event: 'goal_milestone' },
    condition: null,
    firingMode: 'level',
    cooldownDays: 0,
    message: {
      title: msg('{{goal}}: {{milestone}} saved 🎉'),
      body: msg("That's {{balance}} of your {{target}} target. Keep it up!"),
    },
  },
  {
    name: 'Savings pace too low',
    trigger: { type: 'event', event: 'goal_checked' },
    condition: { match: 'all', checks: [{ calculation: paceCalculation, op: 'lt', value: ON_TRACK_FROM }] },
    firingMode: 'edge',
    cooldownDays: 14,
    message: {
      title: msg('{{goal}} is falling behind 🐢'),
      body: msg(
        "You're at {{value}} of where you should be by now. Setting aside {{needed_per_month}} a month gets you to {{target}} by {{target_date}}.",
      ),
    },
  },
];

/** Adds the example configuration once: when the household has no rule on a goal event yet and never had a goal. */
export async function ensureGoalExamples(c: Client, userId: string) {
  const has = (
    await c.query(
      `SELECT 1 FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id WHERE r.owner_user_id = $1 AND v.trigger_event IN ('goal_milestone', 'goal_checked') LIMIT 1`,
      [userId],
    )
  ).rowCount;
  if (has) return;
  await ensureDefaultRules(c, userId); // the starter set is only added to a household without rules
  const calc = (
    await c.query(
      `INSERT INTO calculation (owner_user_id, name, description, folder, status, active_version)
     VALUES ($1, 'Savings pace', 'What you saved as a percentage of where a steady saver would be by now. 100% is exactly on schedule.', 'Mine', 'active', 1) RETURNING id`,
      [userId],
    )
  ).rows[0].id as string;
  await c.query(
    `INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent) VALUES ($1, 1, $2, 'percentage', '', 'rollup', true)`,
    [calc, JSON.stringify(EXAMPLE_PACE_GRAPH)],
  );
  for (const r of exampleRules(calc)) await saveRule(c, userId, null, r);
}

/** Two demo goals: one comfortably on schedule, one that fell behind. */
export async function seedDemoGoals(c: Client, userId: string, today: Day) {
  const cat = async (path: string) =>
    (await c.query(`SELECT id FROM category WHERE path = $1`, [path])).rows[0]?.id ?? null;
  const goals: [string, string | null, number, number, Day, Day][] = [
    [
      'Summer trip to Lisbon',
      await cat('leisure.holidays'),
      180_000,
      104_000,
      addDays(today, -150),
      addDays(today, 120),
    ],
    ['New laptop', await cat('shopping.electronics'), 140_000, 31_000, addDays(today, -120), addDays(today, 150)],
  ];
  for (const [name, category, target, balance, start, end] of goals) {
    await c.query(
      `INSERT INTO goal (user_id, name, category_id, target_amount, currency, target_date, start_date, balance, last_milestone) VALUES ($1,$2,$3,$4,'EUR',$5,$6,$7,$8)`,
      [
        userId,
        name,
        category,
        target,
        end,
        start,
        balance,
        goalStatus({ target, balance, startDate: start, targetDate: end }, today).milestone,
      ],
    );
  }
  await ensureGoalExamples(c, userId);
}
