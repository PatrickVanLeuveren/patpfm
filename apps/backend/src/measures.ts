/**
 * Measures to save more and avoid running short. Each measure is ordinary configuration:
 * a calculation, a nudge rule with a condition on it, and a widget that shows on a screen
 * for as long as the rule's condition holds. The user can change or switch off every part
 * under Calculations and Nudges; the widget follows the rule.
 */
import type { FastifyInstance } from 'fastify';
import { evaluateGraph, type Graph, type Value } from './calc.js';
import { dataResolver } from './calcdata.js';
import { today as todayIs, toDate, type Day } from './dates.js';
import { tx, type Client } from './db.js';
import { patternWidget } from './finmonth.js';
import { customWidgets } from './customwidgets.js';
import { ensureDefaultRules, evaluateCondition, normaliseCondition, render, saveRule, valueVars, type RuleInput } from './nudges.js';

interface Measure {
  key: string;
  /** Screens the widget appears on. */
  screens: string[];
  calculation: { name: string; description: string; outputType: Value['type']; graph: Graph };
  rule: (calculation: string) => RuleInput;
}

const node = (id: string, type: string, x: number, y: number, params: Record<string, unknown> = {}) => ({ id, type, params, x, y });
const edge = (from: string, to: string, port: string) => ({ from, to, port });

export const MEASURES: Measure[] = [
  {
    key: 'low_balance_ahead', screens: ['home', 'outlook'],
    calculation: {
      name: 'Short of your buffer', outputType: 'money',
      description: 'Your safety buffer minus the lowest point your balance is predicted to reach in the next 30 days. Above zero means you dip into the buffer.',
      graph: { output: 'short', nodes: [node('buffer', 'safety_buffer', 40, 30), node('low', 'lowest_balance', 40, 230, { window: 'next_30_days' }), node('short', 'subtract', 340, 120)],
        edges: [edge('buffer', 'short', 'a'), edge('low', 'short', 'b')] },
    },
    rule: (calculation) => ({
      name: 'Balance dips below your buffer', trigger: { type: 'schedule', every: 'day' }, condition: { match: 'all', checks: [{ calculation, op: 'gt', value: 0 }] }, firingMode: 'edge', cooldownDays: 7,
      message: { title: 'Your balance is heading below your buffer 📉', body: 'In the next 30 days it comes {{value}} short of the buffer you want to keep. Moving a payment or spending a little less now prevents it.' },
    }),
  },
  {
    key: 'spending_pace', screens: ['insights', 'home'],
    calculation: {
      name: 'Over the normal month', outputType: 'money',
      description: 'Where this month ends at your current pace, minus the upper limit of what is normal for you this time of year. Above zero means an unusually expensive month.',
      graph: { output: 'over', nodes: [node('pace', 'projected_spending', 40, 30), node('high', 'seasonal_high', 40, 230), node('over', 'subtract', 340, 120)],
        edges: [edge('pace', 'over', 'a'), edge('high', 'over', 'b')] },
    },
    rule: (calculation) => ({
      name: 'Spending faster than normal', trigger: { type: 'schedule', every: 'day' }, condition: { match: 'all', checks: [{ calculation, op: 'gt', value: 0 }] }, firingMode: 'edge', cooldownDays: 7,
      message: { title: 'This month is running expensive 🏃', body: 'At this pace you end the month {{value}} above what is normal for you. Slowing down now is easier than catching up later.' },
    }),
  },
  {
    key: 'savings_rate_low', screens: ['insights'],
    calculation: {
      name: 'Savings rate, last 3 months', outputType: 'percentage',
      description: 'The share of your income you did not spend over the last 90 days.',
      graph: { output: 'rate', nodes: [node('rate', 'savings_rate', 60, 60, { period: 'last_90_days' })], edges: [] },
    },
    rule: (calculation) => ({
      name: 'Savings rate is low', trigger: { type: 'schedule', every: 'month', dayOfMonth: 1 }, condition: { match: 'all', checks: [{ calculation, op: 'lt', value: 10 }] }, firingMode: 'level', cooldownDays: 25,
      message: { title: 'Your savings rate is {{value}} 🪙', body: 'That is the share of your income you kept over the last three months, below the {{threshold}}% you aim for. One fixed cost less or a monthly amount to a goal moves it most.' },
    }),
  },
  {
    key: 'goals_underfunded', screens: ['goals'],
    calculation: {
      name: 'Goals: short per month', outputType: 'money',
      description: 'What your goals need per month to be in time, minus what you had left over per month in the last 90 days. Above zero means the goals ask more than you have been keeping.',
      graph: {
        output: 'gap',
        nodes: [node('needed', 'goal_needed_per_month', 40, 20), node('left90', 'net_cashflow', 40, 190, { period: 'last_90_days' }), node('three', 'constant', 40, 360, { value: 3, unit: 'number' }),
          node('left', 'divide', 320, 270), node('short', 'subtract', 580, 130), node('zero', 'constant', 580, 420, { value: 0, unit: 'money' }), node('none', 'constant', 320, 20, { value: 0, unit: 'money' }),
          node('any', 'compare', 580, 20, { op: 'gt' }), node('gap', 'if', 860, 200)],
        edges: [edge('left90', 'left', 'a'), edge('three', 'left', 'b'), edge('needed', 'short', 'a'), edge('left', 'short', 'b'), edge('needed', 'any', 'a'), edge('none', 'any', 'b'),
          edge('any', 'gap', 'cond'), edge('short', 'gap', 'a'), edge('zero', 'gap', 'b')],
      },
    },
    rule: (calculation) => ({
      name: 'Goals ask more than is left over', trigger: { type: 'schedule', every: 'week', weekday: 1 }, condition: { match: 'all', checks: [{ calculation, op: 'gt', value: 0 }] }, firingMode: 'edge', cooldownDays: 14,
      message: { title: 'Your goals need {{value}} more a month 🎯', body: 'That is on top of what you had left over lately. Move a target date, lower a target, or free up money each month.' },
    }),
  },
];

/** Adds the measures once per household. Afterwards they are the user's own to change or remove. */
export async function ensureMeasures(c: Client, userId: string): Promise<boolean> {
  const done = (await c.query(`SELECT measures_added FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.measures_added;
  if (done) return false;
  await ensureDefaultRules(c, userId);
  for (const m of MEASURES) {
    const calc = (await c.query(
      `INSERT INTO calculation (owner_user_id, name, description, folder, status, active_version) VALUES ($1, $2, $3, 'Measures', 'active', 1) RETURNING id`, [userId, m.calculation.name, m.calculation.description])).rows[0].id as string;
    await c.query(`INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent) VALUES ($1, 1, $2, $3, '', 'rollup', true)`,
      [calc, JSON.stringify(m.calculation.graph), m.calculation.outputType]);
    const rule = await saveRule(c, userId, null, m.rule(calc));
    await c.query(`UPDATE nudge_rule SET widget = $2 WHERE id = $1`, [rule.id, m.key]);
  }
  await c.query(`INSERT INTO budget_settings (user_id, measures_added) VALUES ($1, true) ON CONFLICT (user_id) DO UPDATE SET measures_added = true`, [userId]);
  return true;
}

/** The numbers each widget draws. Every one comes from the same blocks the calculations use. */
async function visual(c: Client, userId: string, today: Day, key: string) {
  const resolve = dataResolver(c, userId, today);
  const val = async (type: string, params: Record<string, unknown> = {}) => {
    const g: Graph = { output: 'v', nodes: [node('v', type, 0, 0, params)], edges: [] };
    return ((await evaluateGraph(g, resolve)).result.value?.value as number | null) ?? null;
  };
  switch (key) {
    case 'low_balance_ahead': return { buffer: await val('safety_buffer'), lowest: await val('lowest_balance', { window: 'next_30_days' }) };
    case 'spending_pace': {
      const d = toDate(today), days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      return { spent: await val('spending', { period: 'this_month' }), projected: await val('projected_spending'), low: await val('seasonal_low'), expected: await val('seasonal_expected'), high: await val('seasonal_high'),
        day: d.getUTCDate(), days };
    }
    case 'savings_rate_low': return { rate: await val('savings_rate', { period: 'last_90_days' }), income: await val('income', { period: 'last_90_days' }), spending: await val('spending', { period: 'last_90_days' }) };
    case 'goals_underfunded': { const left = await val('net_cashflow', { period: 'last_90_days' }); return { needed: await val('goal_needed_per_month'), leftOver: left === null ? null : Math.round(left / 3) }; }
    default: return {};
  }
}

export async function measureRoutes(api: FastifyInstance) {
  /** The widgets to show on a screen now: the measures whose rule is active and whose condition holds today. */
  api.get('/api/widgets', async (req) => {
    const screen = String((req.query as { screen?: string }).screen ?? '');
    const keys = MEASURES.filter((m) => m.screens.includes(screen)).map((m) => m.key);
    const pattern = ['home', 'preferences'].includes(screen) ? await tx((c) => patternWidget(c, req.userId)) : null;
    return tx(async (c) => {
      const today = todayIs();
      // The widgets the user made from their own calculations come after the measures.
      const own = await customWidgets(c, req.userId, screen, today);
      if (!keys.length) return [...(pattern ? [pattern] : []), ...own];
      const rules = (await c.query(
        `SELECT r.id, r.name, r.widget, v.condition_graph, v.message FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version
         WHERE r.owner_user_id = $1 AND r.status = 'active' AND r.widget = ANY($2::text[])`, [req.userId, keys])).rows;
      const out: unknown[] = pattern ? [pattern] : [];
      for (const key of keys) {
        const r = rules.find((x) => x.widget === key);
        if (!r) continue;
        const cond = await evaluateCondition(c, req.userId, today, r.condition_graph);
        if (!cond.outcome) continue;
        const threshold = normaliseCondition(r.condition_graph.spec)?.checks[0]?.value;
        const vars = { ...valueVars(cond.values), threshold: threshold !== undefined ? String(threshold) : '' };
        out.push({ key, ruleId: r.id, rule: r.name, title: render(r.message.en.title, vars).trim(), body: render(r.message.en.body, vars).trim(), threshold: threshold ?? null, data: await visual(c, req.userId, today, key) });
      }
      return [...out, ...own];
    });
  });
}
