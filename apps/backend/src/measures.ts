/**
 * Measures to save more and avoid running short. Each measure is ordinary configuration:
 * a calculation, a nudge rule with a condition on it, and a widget that shows on a screen
 * for as long as the rule's condition holds. The user can change or switch off every part
 * under Calculations and Nudges; the widget follows the rule.
 */
import type { FastifyInstance } from 'fastify';
import { evaluateGraph, type Graph, type Value } from './calc.js';
import { dataResolver } from './calcdata.js';
import { addDays, diffDays, monthStart, today as todayIs, toDate, type Day } from './dates.js';
import { periodEnd } from './calcdata.js';
import { projectBalance, recompute } from './budget.js';
import { requestTransfer, transferAccounts } from './transfers.js';
import { loadBudgets } from './budgets.js';
import { windfallOffer } from './subscriptions.js';
import { extraRepayOffer } from './extra.js';
import { tx, txAnswer, type Client } from './db.js';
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
  {
    key: 'sweep_spare', screens: ['home', 'goals'],
    calculation: {
      name: 'Spare before payday', outputType: 'money',
      description: 'In the last five days before your next income: how far your balance stays above your safety buffer until it arrives. Zero earlier in the month.',
      graph: {
        output: 'spare',
        nodes: [node('low', 'lowest_balance', 40, 20, { window: 'until_income' }), node('buffer', 'safety_buffer', 40, 190), node('above', 'subtract', 320, 100),
          node('days', 'days_left', 40, 360), node('five', 'constant', 40, 530, { value: 5, unit: 'number' }), node('soon', 'compare', 320, 440, { op: 'lte' }),
          node('zero', 'constant', 320, 270, { value: 0, unit: 'money' }), node('spare', 'if', 620, 240)],
        edges: [edge('low', 'above', 'a'), edge('buffer', 'above', 'b'), edge('days', 'soon', 'a'), edge('five', 'soon', 'b'), edge('soon', 'spare', 'cond'), edge('above', 'spare', 'a'), edge('zero', 'spare', 'b')],
      },
    },
    rule: (calculation) => ({
      name: 'Money left over before payday', trigger: { type: 'schedule', every: 'day' }, condition: { match: 'all', checks: [{ calculation, op: 'gt', value: 25 }] }, firingMode: 'edge', cooldownDays: 10,
      message: { title: '{{value}} is left over before payday 💸', body: 'Until your next income your balance stays that far above your buffer. Moved to savings now, it does not disappear into next month.' },
    }),
  },
  {
    key: 'round_ups', screens: ['goals'],
    calculation: {
      name: 'Round-ups last month', outputType: 'money',
      description: 'What rounding every everyday payment of last month up to the next euro adds up to.',
      graph: { output: 'ups', nodes: [node('ups', 'round_ups', 60, 60, { period: 'last_month', step: '100' })], edges: [] },
    },
    rule: (calculation) => ({
      name: 'Round-ups to set aside', trigger: { type: 'schedule', every: 'month', dayOfMonth: 1 }, condition: { match: 'all', checks: [{ calculation, op: 'gte', value: 5 }] }, firingMode: 'level', cooldownDays: 20,
      message: { title: 'Your round-ups last month: {{value}} 🪙', body: 'That is every everyday payment rounded up to the next euro. Small enough not to miss, and it adds up over a year.' },
    }),
  },
  {
    key: 'short_ahead', screens: ['home', 'outlook'],
    calculation: {
      name: 'Short of zero', outputType: 'money',
      description: 'How far below zero your balance is predicted to go in the next 30 days. Zero or less means it stays above zero.',
      graph: { output: 'short', nodes: [node('zero', 'constant', 40, 30, { value: 0, unit: 'money' }), node('low', 'lowest_balance', 40, 230, { window: 'next_30_days' }), node('short', 'subtract', 340, 120)],
        edges: [edge('zero', 'short', 'a'), edge('low', 'short', 'b')] },
    },
    rule: (calculation) => ({
      name: 'Balance heads below zero', trigger: { type: 'schedule', every: 'day' }, condition: { match: 'all', checks: [{ calculation, op: 'gt', value: 0 }] }, firingMode: 'edge', cooldownDays: 3,
      message: { title: 'You are heading {{value}} below zero ⚠️', body: 'That is where your balance goes in the next 30 days if nothing changes. These are the ways to prevent it, the cheapest first.' },
    }),
  },
  {
    key: 'budget_fast', screens: ['insights', 'home'],
    calculation: {
      name: 'Budgets going fast', outputType: 'number',
      description: 'How many of your category budgets are clearly ahead of an even pace this financial month, or already used up. Zero without budgets.',
      graph: { output: 'fast', nodes: [node('fast', 'budgets_fast', 60, 60)], edges: [] },
    },
    rule: (calculation) => ({
      name: 'A budget is going fast', trigger: { type: 'schedule', every: 'day' }, condition: { match: 'all', checks: [{ calculation, op: 'gt', value: 0 }] }, firingMode: 'edge', cooldownDays: 5,
      message: { title: 'A budget is going faster than the month 🧺', body: 'At this pace it is used up before your next income. The amount per week shows what keeps it within the budget.' },
    }),
  },
];

/** Measures that offer to move money: the amount comes from the numbers behind the widget, never from the browser. */
const MOVABLE: Record<string, string> = { sweep_spare: 'Left over before payday', round_ups: 'Round-ups' };
/** Measures whose money can also be repaid extra on a debt, and the number in their data that is the amount. */
const REPAYABLE: Record<string, string> = { sweep_spare: 'spare' };

export interface Fix { kind: 'spend_less' | 'savings' | 'move_payment'; amount: number; perDay?: number; days?: number; name?: string; date?: Day; covers: boolean; seriesId?: string | null }
/**
 * Ways to prevent a predicted dip below zero, the cheapest first: spending less costs nothing,
 * savings cost nothing but shrink the cushion, moving a payment may cost a fee or goodwill.
 * `covers` says whether that fix alone is enough.
 */
export function shortfallFixes(o: { short: number; days: number; usualPerDay: number; savings: number; savingsName?: string; payments: { name: string; date: Day; amount: number; seriesId?: string | null }[] }): Fix[] {
  if (!(o.short > 0)) return [];
  const out: Fix[] = [];
  const perDay = Math.ceil(o.short / Math.max(1, o.days));
  // Cutting more than the usual everyday spending is not a real option.
  if (o.usualPerDay > 0) out.push({ kind: 'spend_less', amount: Math.min(o.short, o.usualPerDay * Math.max(1, o.days)), perDay: Math.min(perDay, o.usualPerDay), days: Math.max(1, o.days), covers: perDay <= o.usualPerDay });
  if (o.savings > 0) out.push({ kind: 'savings', amount: Math.min(o.short, o.savings), name: o.savingsName, covers: o.savings >= o.short });
  // The smallest payment that covers it alone; otherwise the largest one there is.
  const pays = o.payments.map((x) => ({ ...x, amount: Math.abs(x.amount) })).sort((a, b) => a.amount - b.amount);
  const pick = pays.find((x) => x.amount >= o.short) ?? pays[pays.length - 1];
  if (pick) out.push({ kind: 'move_payment', amount: pick.amount, name: pick.name, date: pick.date, seriesId: pick.seriesId ?? null, covers: pick.amount >= o.short });
  return out;
}

/** The period an offer belongs to: answered once, it stays away until the next one. */
async function offerPeriod(c: Client, userId: string, today: Day, key: string): Promise<string> {
  return key === 'round_ups' ? monthStart(today) : await periodEnd(c, userId, today);
}


/** Adds the measures once per household. Afterwards they are the user's own to change or remove. */
export async function ensureMeasures(c: Client, userId: string): Promise<boolean> {
  const have = ((await c.query(`SELECT measures_keys FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.measures_keys ?? []) as string[];
  const todo = MEASURES.filter((m) => !have.includes(m.key));
  if (!todo.length) return false;
  await ensureDefaultRules(c, userId);
  for (const m of todo) {
    const calc = (await c.query(
      `INSERT INTO calculation (owner_user_id, name, description, folder, status, active_version) VALUES ($1, $2, $3, 'Measures', 'active', 1) RETURNING id`, [userId, m.calculation.name, m.calculation.description])).rows[0].id as string;
    await c.query(`INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent) VALUES ($1, 1, $2, $3, '', 'rollup', true)`,
      [calc, JSON.stringify(m.calculation.graph), m.calculation.outputType]);
    const rule = await saveRule(c, userId, null, m.rule(calc));
    await c.query(`UPDATE nudge_rule SET widget = $2 WHERE id = $1`, [rule.id, m.key]);
  }
  await c.query(`INSERT INTO budget_settings (user_id, measures_added, measures_keys) VALUES ($1, true, $2) ON CONFLICT (user_id) DO UPDATE SET measures_added = true, measures_keys = EXCLUDED.measures_keys`,
    [userId, [...have, ...todo.map((m) => m.key)]]);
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
    case 'sweep_spare': {
      const { to } = await transferAccounts(c, userId);
      const lowest = await val('lowest_balance', { window: 'until_income' }), buffer = await val('safety_buffer');
      return { spare: Math.max(0, (lowest ?? 0) - (buffer ?? 0)), lowest, buffer, daysLeft: await val('days_left'), periodEnd: await periodEnd(c, userId, today), to: to?.name ?? null };
    }
    case 'round_ups': {
      const { to } = await transferAccounts(c, userId);
      return { amount: await val('round_ups', { period: 'last_month', step: '100' }), payments: await val('transaction_count', { period: 'last_month' }), month: monthStart(addDays(monthStart(today), -1)), to: to?.name ?? null };
    }
    case 'short_ahead': {
      const balance = Number((await c.query(`SELECT coalesce(sum(balance), 0)::bigint AS v FROM account WHERE user_id = $1 AND status = 'active' AND in_free_to_spend`, [userId])).rows[0].v);
      const items = (await c.query(
        `SELECT f.expected_date AS date, f.amount_expected::float8 AS amount, f.status, s.id AS "seriesId",
                coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), f.label, 'A payment') AS name
         FROM forecast_item f JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
         LEFT JOIN recurring_series s ON s.id = f.recurring_series_id LEFT JOIN merchant m ON m.id = s.merchant_id
         WHERE f.user_id = $1 AND f.expected_date <= $2 AND f.source <> 'payment_request' ORDER BY f.expected_date`, [userId, addDays(today, 30)])).rows as { date: Day; amount: number; status: string; seriesId: string | null; name: string }[];
      const usual = (await val('day_to_day')) ?? 0;
      const line = projectBalance(today, balance, items, usual, 30);
      const low = line.reduce((a, b) => (b.balance < a.balance ? b : a));
      const savings = (await c.query(`SELECT coalesce(sum(balance), 0)::float8 AS v, min(name) AS name, count(*)::int AS n FROM account WHERE user_id = $1 AND status = 'active' AND type = 'savings' AND NOT in_free_to_spend AND balance > 0`, [userId])).rows[0];
      const short = Math.max(0, -Math.round(low.balance));
      const income = items.find((i) => i.status === 'expected' && i.amount > 0 && i.date > low.date);
      return {
        short, date: low.date, lowest: Math.round(low.balance), recoversOn: income?.date ?? null,
        fixes: shortfallFixes({ short, days: diffDays(low.date, today), usualPerDay: usual, savings: savings.v, savingsName: savings.n === 1 ? savings.name : 'your savings',
          payments: items.filter((i) => i.status === 'expected' && i.amount < 0 && i.date >= today && i.date <= low.date) }),
      };
    }
    case 'budget_fast': {
      const b = await loadBudgets(c, userId, today);
      return { period: b.period, budgets: b.budgets.filter((x) => x.status !== 'on_track').sort((x, y) => (y.spent - y.expected) - (x.spent - x.expected)).slice(0, 3) };
    }
    default: return {};
  }
}

export async function measureRoutes(api: FastifyInstance) {
  /** The widgets to show on a screen now: the measures whose rule is active and whose condition holds today. */
  api.get('/api/widgets', async (req) => {
    const screen = String((req.query as { screen?: string }).screen ?? '');
    const keys = MEASURES.filter((m) => m.screens.includes(screen)).map((m) => m.key);
    const pattern = ['home', 'preferences'].includes(screen) ? await tx((c) => patternWidget(c, req.userId)) : null;
    // Extra money that came in: shown for a week, until it is answered.
    const wf = ['home', 'goals'].includes(screen) ? await tx((c) => windfallOffer(c, req.userId)) : null;
    const to = wf ? (await tx((c) => transferAccounts(c, req.userId))).to : null;
    const wfRepay = wf ? await tx((c) => extraRepayOffer(c, req.userId, todayIs(), wf.move)) : null;
    const windfall = wf && { key: 'windfall', ruleId: wf.ruleId, rule: wf.rule, movable: true, title: wf.title, body: wf.body, threshold: null,
      data: { amount: wf.amount, name: wf.name, date: wf.date, share: wf.share, move: wf.move, to: to?.name ?? null, repay: wfRepay } };
    return tx(async (c) => {
      const today = todayIs();
      // The widgets the user made from their own calculations come after the measures.
      const own = await customWidgets(c, req.userId, screen, today);
      if (!keys.length) return [...(pattern ? [pattern] : []), ...(windfall ? [windfall] : []), ...own];
      const rules = (await c.query(
        `SELECT r.id, r.name, r.widget, v.condition_graph, v.message FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version
         WHERE r.owner_user_id = $1 AND r.status = 'active' AND r.widget = ANY($2::text[])`, [req.userId, keys])).rows;
      const out: ({ key?: string } & Record<string, unknown>)[] = [...(pattern ? [pattern as never] : []), ...(windfall ? [windfall] : [])];
      for (const key of keys) {
        const r = rules.find((x) => x.widget === key);
        if (!r) continue;
        if (key in MOVABLE && (await c.query(`SELECT 1 FROM measure_action WHERE user_id = $1 AND key = $2 AND period = $3`, [req.userId, key, await offerPeriod(c, req.userId, today, key)])).rowCount) continue;
        const cond = await evaluateCondition(c, req.userId, today, r.condition_graph);
        if (!cond.outcome) continue;
        const threshold = normaliseCondition(r.condition_graph.spec)?.checks[0]?.value;
        const vars = { ...valueVars(cond.values), threshold: threshold !== undefined ? String(threshold) : '' };
        const data = await visual(c, req.userId, today, key) as Record<string, unknown>;
        // Money left over can also go to the debt that costs the most interest.
        if (key in REPAYABLE) data.repay = await extraRepayOffer(c, req.userId, today, Math.round(Number(data[REPAYABLE[key]] ?? 0)));
        out.push({ key, ruleId: r.id, rule: r.name, movable: key in MOVABLE, title: render(r.message.en.title, vars).trim(), body: render(r.message.en.body, vars).trim(), threshold: threshold ?? null, data });
      }
      // Below zero is the stronger message: it replaces "below your buffer" instead of standing next to it.
      const shown = out.some((w) => w.key === 'short_ahead') ? out.filter((w) => w.key !== 'low_balance_ahead') : out;
      return [...shown, ...own];
    });
  });

  /**
   * Answers a measure's offer to move money: ask the bank to move it, or leave it for this period.
   * The amount is worked out here from the same numbers the widget shows.
   */
  api.post('/api/measures/:key/answer', async (req, reply) => {
    const { key } = req.params as { key: string };
    const action = (req.body as { action?: unknown } | null)?.action;
    if (!(key in MOVABLE) && key !== 'windfall') return reply.code(404).send({ error: 'This measure has nothing to move' });
    if (action !== 'transfer' && action !== 'skip' && action !== 'repay') return reply.code(400).send({ error: 'Choose transfer, repay or skip' });
    if (action === 'repay' && key !== 'windfall' && !(key in REPAYABLE)) return reply.code(400).send({ error: 'This offer can only go to savings' });
    return txAnswer(reply, async (c, reply) => {
      const today = todayIs();
      const wf = key === 'windfall' ? await windfallOffer(c, req.userId) : null;
      if (key === 'windfall' && !wf) return reply.code(409).send({ error: 'You already answered this one' });
      const period = wf ? wf.txId : await offerPeriod(c, req.userId, today, key);
      if ((await c.query(`SELECT 1 FROM measure_action WHERE user_id = $1 AND key = $2 AND period = $3`, [req.userId, key, period])).rowCount) return reply.code(409).send({ error: 'You already answered this one' });
      const d = wf ? {} : ((await visual(c, req.userId, today, key)) as { spare?: number; amount?: number | null });
      const amount = wf ? wf.move : Math.round((key === 'sweep_spare' ? (d as { spare?: number }).spare : (d as { amount?: number | null }).amount) ?? 0);
      let transferId: string | null = null;
      if (action === 'repay') {
        // The debt and the amount are worked out here again, from the same numbers as the offer; the user pays it.
        const repay = await extraRepayOffer(c, req.userId, today, amount);
        if (!repay) return reply.code(409).send({ error: 'There is no debt to repay extra on now' });
        await c.query(`INSERT INTO measure_action (user_id, key, period, action, amount, series_id) VALUES ($1,$2,$3,'repay',$4,$5)`, [req.userId, key, period, repay.amount, repay.seriesId]);
        return reply.send({ ok: true, amount: repay.amount, repay, pay: { iban: repay.iban, name: repay.name, amount: repay.amount, desc: `Extra repayment ${repay.name}` } });
      }
      if (action === 'transfer') {
        const r = await requestTransfer(c, req.userId, { purpose: key, paydayId: null, amount, description: `${MOVABLE[key] ?? 'Part of extra money'} to savings` }, today);
        if ('error' in r) return reply.code(409).send(r);
        transferId = r.id;
      }
      await c.query(`INSERT INTO measure_action (user_id, key, period, action, amount, transfer_id) VALUES ($1,$2,$3,$4,$5,$6)`, [req.userId, key, period, action, action === 'transfer' ? amount : 0, transferId]);
      const fts = await recompute(c, req.userId, today, { type: 'settings', detail: { measure: key, action } });
      return reply.code(action === 'transfer' ? 202 : 200).send({ ok: true, amount: action === 'transfer' ? amount : 0, transferId, freeToSpend: fts.amount });
    });
  });
}
