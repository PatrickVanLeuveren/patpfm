import {
  NudgeRules,
  Nudges,
  type BodyOf,
  type ContractTypes,
  type RuleCheck,
  type RuleView,
} from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { CalcError, OPS, evaluateGraph, type Value } from '../calc.js';
import { dataResolver, loadGraph } from '../calcdata.js';
import { toDate, today } from '../dates.js';
import { pool, tx } from '../db.js';
import { goalSubject, loadGoals } from '../goals.js';
import { t } from '../i18n.js';
import {
  EVENTS,
  GOAL_EVENTS,
  conditionGraph,
  evaluateCondition,
  formatValue,
  FILLED_EVENTS,
  OFFER_SCREENS,
  PLACEHOLDERS,
  actionsFor,
  inbox,
  offered,
  readOffer,
  storeOffer,
  normaliseCondition,
  render,
  saveRule,
  validateRule,
  valueVars,
  wording,
  type RuleInput,
  type StoredMessage,
} from '../nudges.js';
import { storedFreeToSpend } from '../recompute.js';
import { locale } from '../language.js';
import { isUuid, money } from '../values.js';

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
  /** "Did this help?": the user's answer, kept with the nudge for the people improving the app. */
  api.post('/api/nudges/:id/helpful', { schema: Nudges.helpful.schema }, async (req, reply) => {
    const { id } = req.params;
    const r = isUuid(id)
      ? await pool.query(`UPDATE nudge SET helpful = $3 WHERE user_id = $1 AND id = $2`, [
          req.userId,
          id,
          req.body.helpful,
        ])
      : { rowCount: 0 };
    return r.rowCount ? { ok: true as const } : reply.code(404).send({ error: 'Not found' });
  });
  api.post('/api/nudges/seen', { schema: Nudges.seen.schema }, async (req) => {
    await pool.query(
      `UPDATE nudge SET state = 'seen', responded_at = now() WHERE user_id = $1 AND state = 'delivered'`,
      [req.userId],
    );
    return { ok: true as const };
  });
  api.delete('/api/nudges/:id', { schema: Nudges.dismiss.schema }, async (req, reply) => {
    const { id } = req.params;
    const r = isUuid(id)
      ? await pool.query(`UPDATE nudge SET state = 'dismissed', responded_at = now() WHERE user_id = $1 AND id = $2`, [
          req.userId,
          id,
        ])
      : { rowCount: 0 };
    return r.rowCount ? { ok: true as const } : reply.code(404).send({ error: 'Not found' });
  });

  const ruleSql = `SELECT r.id, r.name, r.status, v.version, v.trigger_type, v.trigger_event, v.trigger_schedule, v.condition_graph, v.message, v.firing_mode,
                          coalesce(extract(day FROM v.cooldown), 0)::int AS cooldown_days, v.action AS offer,
                          (SELECT count(*)::int FROM nudge n WHERE n.rule_id = r.id) AS fired,
                          (SELECT count(*)::int FROM nudge n WHERE n.rule_id = r.id AND n.state = 'acted') AS acted,
                          (SELECT max(created_at) FROM nudge n WHERE n.rule_id = r.id) AS last_fired
                   FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version
                   WHERE r.owner_user_id = $1 AND r.status <> 'archived'`;
  const rules = async (userId: string, id?: string) =>
    (
      await pool.query<RuleRow>(
        id ? `${ruleSql} AND r.id = $2` : `${ruleSql} ORDER BY r.created_at`,
        id ? [userId, id] : [userId],
      )
    ).rows.map(ruleOut);

  api.get('/api/nudge-rules', { schema: NudgeRules.list.schema }, async (req) => rules(req.userId));
  /** Option lists for the rule form. */
  api.get('/api/nudge-rules/options', { schema: NudgeRules.options.schema }, async () => ({
    events: EVENTS,
    operators: OPS,
    placeholders: PLACEHOLDERS,
    goalEvents: [...GOAL_EVENTS],
    screens: OFFER_SCREENS,
  }));
  api.get('/api/nudge-rules/:id', { schema: NudgeRules.get.schema }, async (req, reply) => {
    const { id } = req.params;
    const [r] = isUuid(id) ? await rules(req.userId, id) : [];
    return r ?? reply.code(404).send({ error: 'Not found' });
  });

  /** Evaluates an unsaved rule against today's numbers and shows the message it would send. Nothing is stored. */
  api.post('/api/nudge-rules/test', { schema: NudgeRules.test.schema }, async (req, reply) => {
    const rule = ruleIn(req.body);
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
            error: t('Add a savings goal first: this rule runs for each goal'),
            values: [],
            title: '',
            body: '',
            actions: [],
            filled: false,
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
        amount: money(29_95),
        date: toDate('2025-12-05').toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }),
        reason: t('There was not enough money in the account.'),
        income: money(2850_00),
        set_aside: money(350_00),
        goals: t('Summer trip, New laptop'),
        left_after: money(2500_00),
        bills_per_month: money(95_00),
        ...sample,
      };
      // The buttons as the nudge would get them. A recurring payment stands in for the one a nudge is about.
      const used = (rule.condition?.checks ?? []).flatMap((k) =>
        k.compareTo ? [k.calculation, k.compareTo] : [k.calculation],
      );
      const ref = used.length
        ? (
            await c.query(
              `SELECT ref FROM calculation WHERE id = ANY($1::uuid[]) AND ref IS NOT NULL ORDER BY ref LIMIT 1`,
              [used],
            )
          ).rows[0]?.ref
        : null;
      const event = rule.trigger.type === 'event' ? rule.trigger.event : 'schedule';
      const actions = offered(
        storeOffer(rule.offer),
        actionsFor({ event, subjectId: 'example', calculationRef: ref ?? null }),
        vars,
      );
      // As the nudge would be written for whoever tries it: in their language, when the wording has one.
      const words = wording({ en: rule.message });
      return {
        outcome: cond.outcome,
        error: cond.error ?? null,
        values: (cond.values ?? []).map((v) => formatValue(v)),
        title: render(words.title, vars).trim(),
        body: render(words.body, vars).trim(),
        actions,
        filled: FILLED_EVENTS.has(event) && (!rule.offer || rule.offer.offer === 'event'),
      };
    });
  });

  /** Saves the rule: a new one, or a new version of `id`. Null when there is no such rule. */
  const writeRule = (userId: string, id: string | null, body: RuleBody) => {
    const rule = ruleIn(body);
    const problem = validateRule(rule);
    if (problem) return { error: problem };
    return tx(async (c) => {
      if (id) {
        const mine = isUuid(id)
          ? (
              await c.query(`SELECT 1 FROM nudge_rule WHERE id = $1 AND owner_user_id = $2 AND status <> 'archived'`, [
                id,
                userId,
              ])
            ).rowCount
          : 0;
        if (!mine) return null;
      }
      return saveRule(c, userId, id, rule);
    }).catch((e) => (e instanceof CalcError ? { error: e.message } : Promise.reject(e)));
  };
  api.post('/api/nudge-rules', { schema: NudgeRules.create.schema }, async (req, reply) => {
    const out = (await writeRule(req.userId, null, req.body))!;
    return 'error' in out ? reply.code(400).send(out) : reply.code(201).send(out);
  });
  api.put('/api/nudge-rules/:id', { schema: NudgeRules.change.schema }, async (req, reply) => {
    const out = await writeRule(req.userId, req.params.id, req.body);
    return !out ? reply.code(404).send({ error: 'Not found' }) : 'error' in out ? reply.code(400).send(out) : out;
  });
  /** Switch a rule on or off without changing it. */
  api.patch('/api/nudge-rules/:id', { schema: NudgeRules.enable.schema }, async (req, reply) => {
    const { id } = req.params;
    const r = isUuid(id)
      ? await pool.query(
          `UPDATE nudge_rule SET status = $3, updated_at = now() WHERE id = $1 AND owner_user_id = $2 AND status <> 'archived'`,
          [id, req.userId, req.body.enabled ? 'active' : 'paused'],
        )
      : { rowCount: 0 };
    return r.rowCount ? { ok: true as const } : reply.code(404).send({ error: 'Not found' });
  });
  api.delete('/api/nudge-rules/:id', { schema: NudgeRules.remove.schema }, async (req, reply) => {
    const { id } = req.params;
    const r = isUuid(id)
      ? await pool.query(
          `UPDATE nudge_rule SET status = 'archived', updated_at = now() WHERE id = $1 AND owner_user_id = $2`,
          [id, req.userId],
        )
      : { rowCount: 0 };
    return r.rowCount ? { ok: true as const } : reply.code(404).send({ error: 'Not found' });
  });
}

type RuleBody = BodyOf<typeof NudgeRules.create>;

/** A rule as it was sent, in the shape the engine takes. Left out, the condition is "always". */
const ruleIn = (b: RuleBody): RuleInput => ({ ...b, condition: b.condition ?? null });

interface RuleRow {
  id: string;
  name: string;
  status: string;
  version: number;
  trigger_type: 'event' | 'schedule';
  trigger_event: string | null;
  trigger_schedule: { every: 'day' | 'week' | 'month'; weekday?: number | null; dayOfMonth?: number | null } | null;
  condition_graph: { spec?: unknown };
  message: StoredMessage;
  firing_mode: 'edge' | 'level';
  cooldown_days: number;
  offer: unknown;
  fired: number;
  acted: number;
  last_fired: Date | null;
}

/** A stored rule as the API shows it: exactly the fields of the contract. */
function ruleOut(r: RuleRow): RuleView {
  const s = r.trigger_schedule;
  const condition = normaliseCondition(r.condition_graph.spec);
  return {
    id: r.id,
    name: r.name,
    enabled: r.status === 'active',
    version: r.version,
    trigger:
      r.trigger_type === 'event' || !s
        ? { type: 'event', event: r.trigger_event ?? '' }
        : {
            type: 'schedule',
            every: s.every,
            ...(Number.isInteger(s.weekday) ? { weekday: s.weekday! } : {}),
            ...(Number.isInteger(s.dayOfMonth) ? { dayOfMonth: s.dayOfMonth! } : {}),
          },
    condition: condition && {
      match: condition.match,
      checks: condition.checks.map((k) => ({
        calculation: k.calculation,
        ...(k.op !== undefined ? { op: k.op as RuleCheck['op'] } : {}),
        ...(Number.isFinite(k.value) ? { value: k.value } : {}),
        ...(k.compareTo ? { compareTo: k.compareTo } : {}),
      })),
    },
    message: { title: r.message.en.title, body: r.message.en.body },
    firingMode: r.firing_mode,
    cooldownDays: r.cooldown_days,
    offer: readOffer(r.offer),
    fired: r.fired,
    acted: r.acted,
    lastFiredAt: r.last_fired ? r.last_fired.toISOString() : null,
  };
}
