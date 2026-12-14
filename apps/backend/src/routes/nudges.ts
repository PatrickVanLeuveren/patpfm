import { Nudges, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { CalcError, OPS, evaluateGraph, type Value } from '../calc.js';
import { dataResolver, loadGraph } from '../calcdata.js';
import { today } from '../dates.js';
import { pool, tx } from '../db.js';
import { goalSubject, loadGoals } from '../goals.js';
import {
  EVENTS,
  GOAL_EVENTS,
  conditionGraph,
  evaluateCondition,
  formatValue,
  inbox,
  normaliseCondition,
  render,
  saveRule,
  validateRule,
  valueVars,
  type RuleInput,
} from '../nudges.js';
import { storedFreeToSpend } from '../recompute.js';
import { isUuid } from '../values.js';

/** The nudge inbox and the rules that fill it. */
export async function nudgeRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/nudges', { schema: Nudges.inbox.schema }, async (req) => {
    const items = await inbox(pool, req.userId, 50);
    return { unread: items.filter((n) => n.state === 'delivered').length, items };
  });
  /** The user followed one of the nudge's actions: counted as acted on, for the rule's reporting. */
  api.post('/api/nudges/:id/acted', { schema: Nudges.acted.schema }, async (req, reply) => {
    const { id } = req.params;
    const r = isUuid(id)
      ? await pool.query(
          `UPDATE nudge SET state = 'acted', responded_at = now() WHERE user_id = $1 AND id = $2 AND state <> 'dismissed'`,
          [req.userId, id],
        )
      : { rowCount: 0 };
    return r.rowCount ? { ok: true as const } : reply.code(404).send({ error: 'Not found' });
  });
  api.post('/api/nudges/seen', async (req) => {
    await pool.query(
      `UPDATE nudge SET state = 'seen', responded_at = now() WHERE user_id = $1 AND state = 'delivered'`,
      [req.userId],
    );
    return { ok: true };
  });
  api.delete('/api/nudges/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = isUuid(id)
      ? await pool.query(`UPDATE nudge SET state = 'dismissed', responded_at = now() WHERE user_id = $1 AND id = $2`, [
          req.userId,
          id,
        ])
      : { rowCount: 0 };
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  const ruleOut = (r: any) => ({
    id: r.id,
    name: r.name,
    enabled: r.status === 'active',
    version: r.version,
    trigger:
      r.trigger_type === 'event'
        ? { type: 'event', event: r.trigger_event }
        : { type: 'schedule', ...r.trigger_schedule },
    condition: normaliseCondition(r.condition_graph.spec),
    message: r.message.en,
    firingMode: r.firing_mode,
    cooldownDays: r.cooldown_days,
    fired: r.fired,
    lastFiredAt: r.last_fired,
  });
  const ruleSql = `SELECT r.id, r.name, r.status, v.version, v.trigger_type, v.trigger_event, v.trigger_schedule, v.condition_graph, v.message, v.firing_mode,
                          coalesce(extract(day FROM v.cooldown), 0)::int AS cooldown_days,
                          (SELECT count(*)::int FROM nudge n WHERE n.rule_id = r.id) AS fired, (SELECT max(created_at) FROM nudge n WHERE n.rule_id = r.id) AS last_fired
                   FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version
                   WHERE r.owner_user_id = $1 AND r.status <> 'archived'`;

  api.get('/api/nudge-rules', async (req) =>
    (await pool.query(`${ruleSql} ORDER BY r.created_at`, [req.userId])).rows.map(ruleOut),
  );
  /** Option lists for the rule form. */
  api.get('/api/nudge-rules/options', async () => ({
    events: EVENTS,
    operators: OPS,
    placeholders: {
      value: 'the value of the first condition',
      value2: 'the value of the second condition',
      free_to_spend: 'your free-to-spend amount',
      per_day: 'free to spend per day',
      name: 'who the payment is to (missed payments)',
      amount: 'the expected amount (missed payments)',
      date: 'the expected date (missed payments)',
      income: 'the income that arrived (payday)',
      set_aside: 'what to move to your goals (payday)',
      goals: 'the goals it is for (payday)',
      left_after: 'income minus what you set aside (payday)',
      bills_per_month: 'your yearly bills per month (payday)',
      reason: 'why it did not go through (failed transfer)',
      short: 'what is missing for the payment (bill cover)',
      account: 'the account the payment is taken from (bill cover)',
      from_account: 'the account the cover comes from (bill cover)',
      why: 'why it could not be covered (bill cover)',
      setting: 'the preference that changed (preference change)',
      from: 'its value before (preference change)',
      to: 'its new value (preference change)',
      what_changed: 'your income pattern before and now (income pattern)',
      advice: 'what it means for your financial month (income pattern)',
      goal: 'the name of the goal (goal events)',
      milestone: 'the milestone that was reached (goal events)',
      balance: 'what is saved (goal events)',
      target: 'the target amount (goal events)',
      remaining: 'what is still to save (goal events)',
      progress: 'saved as % of the target (goal events)',
      pace: 'saved as % of where you should be by now (goal events)',
      needed_per_month: 'what to set aside each month to make it (goal events)',
      target_date: 'the target date (goal events)',
      days_left: 'days to the target date (goal events)',
    },
    goalEvents: [...GOAL_EVENTS],
  }));
  api.get('/api/nudge-rules/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = isUuid(id) ? (await pool.query(`${ruleSql} AND r.id = $2`, [req.userId, id])).rows[0] : null;
    return r ? ruleOut(r) : reply.code(404).send({ error: 'Not found' });
  });

  /** Evaluates an unsaved rule against today's numbers and shows the message it would send. Nothing is stored. */
  api.post('/api/nudge-rules/test', async (req, reply) => {
    const rule = req.body as RuleInput;
    if (rule && typeof rule === 'object') rule.condition = normaliseCondition(rule.condition);
    const problem = validateRule(rule);
    if (problem) return reply.code(400).send({ error: problem });
    return tx(async (c) => {
      const types: (Value['type'] | null)[] = [];
      for (const k of rule.condition?.checks ?? []) {
        const g = await loadGraph(c, req.userId, k.calculation);
        const run = g && (await evaluateGraph(g, dataResolver(c, req.userId, today(), [k.calculation])));
        types.push(run?.result.value?.type ?? null);
      }
      // A goal rule is tried on one goal: the first that meets the condition, else the first.
      const goalRule = rule.trigger.type === 'event' && GOAL_EVENTS.has(rule.trigger.event);
      const graph = conditionGraph(rule.condition, types);
      let cond = await evaluateCondition(c, req.userId, today(), graph);
      let sample: Record<string, string> = {};
      if (goalRule) {
        const goals = await loadGoals(c, req.userId);
        if (!goals.length)
          return {
            outcome: false,
            error: 'Add a savings goal first: this rule runs for each goal',
            values: [],
            title: '',
            body: '',
          };
        let pick = goals[0];
        for (const g of goals) {
          const r = await evaluateCondition(c, req.userId, today(), graph, g.id);
          if (g === goals[0] || r.outcome) {
            cond = r;
            pick = g;
          }
          if (r.outcome) break;
        }
        sample = goalSubject(pick, today()).vars!;
        if (rule.trigger.type === 'event' && rule.trigger.event === 'goal_milestone' && sample.milestone === '0%')
          sample.milestone = '25%';
      }
      const fts = await storedFreeToSpend(pool, req.userId);
      const vars = {
        ...valueVars(cond.values),
        threshold: String(rule.condition?.checks[0]?.value ?? ''),
        free_to_spend: fts ? formatValue({ type: 'money', value: fts.amount }) : '',
        per_day: fts ? formatValue({ type: 'money', value: fts.perDay }) : '',
        name: 'FitPoint',
        amount: '€29.95',
        date: '5 Dec',
        reason: 'There was not enough money in the account.',
        income: '€2,850.00',
        set_aside: '€350.00',
        goals: 'Summer trip, New laptop',
        left_after: '€2,500.00',
        bills_per_month: '€95.00',
        ...sample,
      };
      return {
        outcome: cond.outcome,
        error: cond.error ?? null,
        values: (cond.values ?? []).map((v) => formatValue(v)),
        title: render(rule.message.title, vars).trim(),
        body: render(rule.message.body, vars).trim(),
      };
    });
  });

  const writeRule = async (req: FastifyRequest, reply: FastifyReply, id: string | null) => {
    const rule = req.body as RuleInput;
    if (rule && typeof rule === 'object') rule.condition = normaliseCondition(rule.condition);
    const problem = validateRule(rule);
    if (problem) return reply.code(400).send({ error: problem });
    const out = await tx((c) => saveRule(c, req.userId, id, rule)).catch((e) =>
      e instanceof CalcError ? { error: e.message } : Promise.reject(e),
    );
    return 'error' in out ? reply.code(400).send(out) : reply.code(id ? 200 : 201).send(out);
  };
  api.post('/api/nudge-rules', (req, reply) => writeRule(req, reply, null));
  api.put('/api/nudge-rules/:id', (req, reply) => {
    const { id } = req.params as { id: string };
    return isUuid(id) ? writeRule(req, reply, id) : reply.code(404).send({ error: 'Not found' });
  });
  /** Switch a rule on or off without changing it. */
  api.patch('/api/nudge-rules/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const enabled = (req.body as { enabled?: unknown } | null)?.enabled;
    if (!isUuid(id) || typeof enabled !== 'boolean')
      return reply.code(400).send({ error: 'enabled must be true or false' });
    const r = await pool.query(
      `UPDATE nudge_rule SET status = $3, updated_at = now() WHERE id = $1 AND owner_user_id = $2 AND status <> 'archived'`,
      [id, req.userId, enabled ? 'active' : 'paused'],
    );
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
  api.delete('/api/nudge-rules/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = isUuid(id)
      ? await pool.query(
          `UPDATE nudge_rule SET status = 'archived', updated_at = now() WHERE id = $1 AND owner_user_id = $2`,
          [id, req.userId],
        )
      : { rowCount: 0 };
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
