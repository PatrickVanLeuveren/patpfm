/**
 * Nudge rules: when (an event or a schedule) + if (a condition on a calculation) + then (a message).
 * The condition is a calculation graph with a yes/no result, evaluated by the calculation engine.
 */
import { CalcError, OPS, evaluateGraph, type Graph, type SourceResolver, type Value } from './calc.js';
import { toDate, today, type Day } from './dates.js';
import type { Client } from './db.js';
import { logged, noteRule, publish } from './runlog.js';
import { isUuid, money } from './values.js';

export const EVENTS: Record<string, string> = {
  transaction_received: 'A transaction comes in',
  payment_missed: "An expected payment doesn't arrive",
  income_received: 'Your main income comes in (payday)',
  transfer_failed: "A transfer you asked for doesn't go through",
  transfer_delayed: 'The bank takes longer than usual to carry out a transfer (an administrator chose to tell you)',
  bill_covered: 'A bill that did not fit is covered from another account',
  bill_not_covered: 'A bill does not fit and cannot be covered',
  preference_changed: 'You change a preference',
  income_pattern_changed: 'Your income pattern changes (your financial month can or can no longer follow it)',
  consent_expiring: 'The permission to read an account at another bank runs out',
  price_increased: 'A subscription raises its price',
  windfall_received: 'Extra money comes in (clearly more than usual, not a regular income)',
  goal_milestone: 'A savings goal reaches a milestone (25, 50, 75 or 100%)',
  goal_checked: 'Every day, for each savings goal',
  scheduled_payment_soon: 'A scheduled payment is due tomorrow and does not fit the balance',
  scheduled_payment_done: 'A scheduled payment was carried out',
  scheduled_payment_failed: 'A scheduled payment did not go through (that date is skipped)',
  mortgage_rate_ending: 'The fixed rate of your mortgage ends in six, three or one month',
  mortgage_savings_target:
    'The blocked savings of a savings mortgage pay off the loan in a year or a month, enough or not',
  investment_value_old: 'The value you entered for an investment plan is more than three months old',
  investment_new_year:
    'In the first two weeks of January: note what an investment plan was worth on 1 January, for the tax return',
  insurance_health_switch:
    "From 15 November: next year's premium of a health insurance, and that you can switch until 31 December (once a year)",
  insurance_renewal: 'An insurance renews within 30 days (once for each renewal day)',
  loan_last_payment: 'The last payment of a loan, worked out from what is still to repay, is within a month (once)',
  pattern_ending:
    'A recurring payment or income comes for the last time within a month (an end date from you or from the bank)',
  mortgage_end_date:
    'The whole loan of an interest-only mortgage is due at once in two years, one year or three months',
  payment_request_due:
    'Someone has not paid back their share of a split payment (on the expected day and a week later)',
  payment_request_paid: 'Someone paid back their share of a split payment',
  payment_request_asked:
    'A request someone sent you as a link, and you added to your app, is due (on the day and a week later)',
  home_bought_seen:
    'The bank data shows signs of a bought home (a payment to a notary, or a new mortgage payment) and there is no mortgage yet (once)',
};
/** Events about one thing at a time: the rule runs, and keeps its state, per payment or per goal. */
const SUBJECT_EVENTS = new Set([
  'bill_covered',
  'bill_not_covered',
  'consent_expiring',
  'price_increased',
  'windfall_received',
  'payment_missed',
  'income_received',
  'transfer_failed',
  'transfer_delayed',
  'preference_changed',
  'income_pattern_changed',
  'goal_milestone',
  'goal_checked',
  'scheduled_payment_soon',
  'scheduled_payment_done',
  'scheduled_payment_failed',
  'mortgage_rate_ending',
  'mortgage_savings_target',
  'mortgage_end_date',
  'pattern_ending',
  'investment_value_old',
  'investment_new_year',
  'insurance_health_switch',
  'insurance_renewal',
  'loan_last_payment',
  'payment_request_due',
  'payment_request_paid',
  'payment_request_asked',
  'home_bought_seen',
]);
/** For these the condition is evaluated per goal: goal blocks without a chosen goal mean the goal the event is about. */
export const GOAL_EVENTS = new Set(['goal_milestone', 'goal_checked']);
export type NudgeEvent =
  | 'bill_covered'
  | 'bill_not_covered'
  | 'consent_expiring'
  | 'price_increased'
  | 'windfall_received'
  | 'transaction_received'
  | 'payment_missed'
  | 'income_received'
  | 'transfer_failed'
  | 'transfer_delayed'
  | 'preference_changed'
  | 'income_pattern_changed'
  | 'goal_milestone'
  | 'goal_checked'
  | 'schedule'
  | 'scheduled_payment_soon'
  | 'scheduled_payment_done'
  | 'scheduled_payment_failed'
  | 'mortgage_rate_ending'
  | 'mortgage_savings_target'
  | 'mortgage_end_date'
  | 'home_bought_seen'
  | 'pattern_ending'
  | 'investment_value_old'
  | 'investment_new_year'
  | 'insurance_health_switch'
  | 'insurance_renewal'
  | 'loan_last_payment'
  | 'payment_request_due'
  | 'payment_request_paid'
  | 'payment_request_asked';

export interface RuleInput {
  name: string;
  trigger:
    | { type: 'event'; event: string }
    | { type: 'schedule'; every: 'day' | 'week' | 'month'; weekday?: number; dayOfMonth?: number };
  /** null = always. */
  condition: Condition | null;
  message: { title: string; body: string };
  firingMode: 'edge' | 'level';
  cooldownDays: number;
}

/**
 * One check looks at a calculation: compared with a value (euros, percent or a plain number) or with
 * another calculation. For a yes/no calculation op, value and compareTo are left out.
 */
export interface Check {
  calculation: string;
  op?: string;
  value?: number;
  compareTo?: string;
}
export interface Condition {
  match: 'all' | 'any';
  checks: Check[];
}

/** Accepts the first, single-check shape too. */
export function normaliseCondition(c: any): Condition | null {
  if (!c) return null;
  if (Array.isArray(c.checks)) return { match: c.match === 'any' ? 'any' : 'all', checks: c.checks };
  return { match: 'all', checks: [{ calculation: c.calculation, op: c.op, value: c.value }] };
}

const NO_SUBJECT = '00000000-0000-0000-0000-000000000000';

/** Checks a rule as sent by the editor. Returns a message for the user, or null when it is fine. */
export function validateRule(r: RuleInput): string | null {
  if (!r || typeof r.name !== 'string' || !r.name.trim() || r.name.length > 80)
    return 'Give the rule a name (80 characters at most)';
  const t = r.trigger as any;
  if (t?.type === 'event') {
    if (!(t.event in EVENTS)) return 'Choose what the rule reacts to';
  } else if (t?.type === 'schedule') {
    if (!['day', 'week', 'month'].includes(t.every)) return 'Choose how often the rule is checked';
    if (t.every === 'week' && !(Number.isInteger(t.weekday) && t.weekday >= 1 && t.weekday <= 7))
      return 'Choose a day of the week';
    if (t.every === 'month' && !(Number.isInteger(t.dayOfMonth) && t.dayOfMonth >= 1 && t.dayOfMonth <= 28))
      return 'Choose a day of the month (1 to 28)';
  } else return 'Choose when the rule is checked';
  if (r.condition !== null) {
    const checks = r.condition?.checks;
    if (!Array.isArray(checks) || checks.length < 1 || checks.length > 5) return 'A rule has one to five conditions';
    for (const k of checks) {
      if (!isUuid(k?.calculation)) return 'Choose a calculation for every condition';
      if (k.op === undefined) continue;
      const withValue = Number.isFinite(k.value),
        withCalc = isUuid(k.compareTo);
      if (!(k.op in OPS) || withValue === withCalc)
        return 'Complete every condition: a comparison with a value or with another calculation';
    }
  }
  if (typeof r.message?.title !== 'string' || !r.message.title.trim() || r.message.title.length > 120)
    return 'Write a title (120 characters at most)';
  if (typeof r.message?.body !== 'string' || r.message.body.length > 500)
    return 'The text is too long (500 characters at most)';
  if (!['edge', 'level'].includes(r.firingMode)) return 'Choose when the rule may repeat';
  if (!Number.isInteger(r.cooldownDays) || r.cooldownDays < 0 || r.cooldownDays > 365)
    return 'Quiet period must be 0 to 365 days';
  return null;
}

/**
 * The condition as a calculation graph. Per check: [calculation] → [compare with a value or another calculation];
 * the checks are joined with "both true" (all) or "either true" (any).
 */
export function conditionGraph(
  cond: Condition | null,
  valueTypes: (Value['type'] | null)[],
): Graph & { spec: Condition | null } {
  if (!cond) return { spec: null, nodes: [], edges: [], output: null };
  const g: Graph = { nodes: [], edges: [], output: null };
  let joined: string | null = null;
  cond.checks.forEach((k, i) => {
    const y = i * 260;
    g.nodes.push({ id: `calc${i}`, type: 'calculation', params: { calculation: k.calculation }, x: 0, y });
    let result = `calc${i}`;
    if (k.op !== undefined) {
      g.nodes.push(
        k.compareTo
          ? { id: `limit${i}`, type: 'calculation', params: { calculation: k.compareTo }, x: 0, y: y + 130 }
          : {
              id: `limit${i}`,
              type: 'constant',
              params: { value: k.value, unit: valueTypes[i] ?? 'number' },
              x: 0,
              y: y + 130,
            },
      );
      g.nodes.push({ id: `check${i}`, type: 'compare', params: { op: k.op }, x: 280, y: y + 60 });
      g.edges.push({ from: `calc${i}`, to: `check${i}`, port: 'a' }, { from: `limit${i}`, to: `check${i}`, port: 'b' });
      result = `check${i}`;
    }
    if (joined === null) joined = result;
    else {
      g.nodes.push({ id: `join${i}`, type: cond.match === 'any' ? 'or' : 'and', x: 560, y });
      g.edges.push({ from: joined, to: `join${i}`, port: 'a' }, { from: result, to: `join${i}`, port: 'b' });
      joined = `join${i}`;
    }
  });
  return { ...g, output: joined, spec: cond };
}

export function formatValue(v: Value | undefined): string {
  if (!v || v.value === null) return '—';
  if (v.type === 'boolean') return v.value ? 'yes' : 'no';
  if (v.type === 'money') return money(v.value as number);
  const n = Math.round((v.value as number) * 10) / 10;
  return v.type === 'percentage' ? `${n}%` : String(n);
}

/** {{value}} is the first condition's calculation, {{value2}} the second, and so on. */
export const valueVars = (values: (Value | undefined)[] = []) =>
  Object.fromEntries(
    values.map((v, i) => [i ? `value${i + 1}` : 'value', formatValue(v)]).concat(values.length ? [] : [['value', '—']]),
  );

/** Fills {{placeholders}}; unknown ones are left out rather than shown raw. */
export const render = (text: string, vars: Record<string, string>) =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? '');

export function scheduleDue(s: { every: string; weekday?: number; dayOfMonth?: number }, today: Day): boolean {
  const d = toDate(today);
  if (s.every === 'day') return true;
  if (s.every === 'week') return (d.getUTCDay() || 7) === s.weekday;
  return d.getUTCDate() === s.dayOfMonth;
}

/** Pure decision: may a rule with this outcome fire now? */
export function shouldFire(o: {
  outcome: boolean;
  hasCondition: boolean;
  firingMode: string;
  lastOutcome: boolean | null;
  lastFiredDaysAgo: number | null;
  cooldownDays: number;
}): boolean {
  if (!o.outcome) return false;
  if (o.lastFiredDaysAgo !== null && o.lastFiredDaysAgo < o.cooldownDays) return false;
  // "When it becomes true": only on the change from not-true to true. Without a condition there is nothing to change.
  if (o.hasCondition && o.firingMode === 'edge' && o.lastOutcome === true) return false;
  return true;
}

/** `key` tells two nudges about the same subject on the same day apart; `vars` are extra message placeholders. */
/**
 * How rules read data: the calculations of calcdata.ts. That module reads from almost every other
 * one, and many of those raise events here, so it is not imported: `buildApp` (app.ts) connects it
 * at start-up with `connectRuleData`.
 */
export interface RuleData {
  resolver(c: Client, userId: string, today: Day, stack?: string[], ctx?: { goalId?: string }): SourceResolver;
  loadGraph(c: Client, userId: string, calculationId: string): Promise<Graph | null>;
}
let ruleData: RuleData | null = null;
export function connectRuleData(d: RuleData) {
  ruleData = d;
}
function data(): RuleData {
  if (!ruleData) throw new Error('Rules cannot read data yet: call connectRuleData at start-up');
  return ruleData;
}

export interface Subject {
  id: string;
  name: string;
  amount: number;
  date: Day;
  key?: string;
  vars?: Record<string, string>;
  /** 'push' reaches the user outside the app as well; the default is the inbox only. */
  channel?: 'inbox' | 'push';
}

/** Evaluates a condition now. Returns the outcome and the value of the calculation it looks at. */
export async function evaluateCondition(
  c: Client,
  userId: string,
  today: Day,
  graph: Graph,
  goalId?: string,
): Promise<{ outcome: boolean; value?: Value; values?: (Value | undefined)[]; error?: string }> {
  if (!graph.nodes.length) return { outcome: true };
  const run = await evaluateGraph(graph, data().resolver(c, userId, today, [], { goalId }));
  if (!run.result.value) return { outcome: false, error: run.result.error };
  if (run.result.value.type !== 'boolean')
    return { outcome: false, error: 'The condition needs a yes/no result: add a comparison' };
  // Graphs stored by the first version have a single node "calc".
  const values = Object.keys(run.nodes)
    .filter((k) => /^calc\d*$/.test(k))
    .sort()
    .map((k) => run.nodes[k]?.value);
  return { outcome: run.result.value.value === true, value: values[0], values };
}

/** Runs the user's active rules for one event. Idempotent per rule, subject and day. Returns the number of new nudges. */
export function evaluateRules(
  c: Client,
  userId: string,
  today: Day,
  event: NudgeEvent,
  subjects: Subject[] = [],
): Promise<number> {
  return logged(c, userId, { type: 'event', detail: { event } }, () =>
    evaluateRulesNow(c, userId, today, event, subjects),
  );
}

async function evaluateRulesNow(
  c: Client,
  userId: string,
  today: Day,
  event: NudgeEvent,
  subjects: Subject[],
): Promise<number> {
  const rules = (
    await c.query(
      `SELECT r.id, r.name, v.version, v.trigger_type, v.trigger_event, v.trigger_schedule, v.condition_graph, v.message, v.firing_mode,
            coalesce(extract(day FROM v.cooldown), 0)::int AS cooldown_days, v.priority
     FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version
     WHERE r.owner_user_id = $1 AND r.status = 'active'`,
      [userId],
    )
  ).rows;
  const fts = (
    await c.query(
      `SELECT r.value FROM calculation_result r JOIN calculation k ON k.id = r.calculation_id WHERE r.user_id = $1 AND k.ref = 'sys.free_to_spend'`,
      [userId],
    )
  ).rows[0]?.value;
  let created = 0;
  for (const r of rules) {
    const due =
      event === 'schedule'
        ? r.trigger_type === 'schedule' && scheduleDue(r.trigger_schedule, today)
        : r.trigger_type === 'event' && r.trigger_event === event;
    if (!due) continue;
    const shared = GOAL_EVENTS.has(event) ? null : await evaluateCondition(c, userId, today, r.condition_graph);
    const spec = normaliseCondition(r.condition_graph.spec);
    for (const s of SUBJECT_EVENTS.has(event) ? subjects : [null]) {
      const cond = shared ?? (await evaluateCondition(c, userId, today, r.condition_graph, s!.id));
      const subject = s?.id ?? NO_SUBJECT;
      const st = (
        await c.query(
          `SELECT last_outcome, muted, extract(epoch FROM now() - last_fired_at) / 86400 AS days FROM nudge_rule_user_state WHERE user_id = $1 AND rule_id = $2 AND subject_ref = $3`,
          [userId, r.id, subject],
        )
      ).rows[0];
      const fire =
        !st?.muted &&
        shouldFire({
          outcome: cond.outcome,
          hasCondition: r.condition_graph.nodes.length > 0,
          firingMode: r.firing_mode,
          lastOutcome: st?.last_outcome ?? null,
          lastFiredDaysAgo: st?.days ?? null,
          cooldownDays: r.cooldown_days,
        });
      let inserted = 0;
      if (fire) {
        const vars: Record<string, string> = {
          ...valueVars(cond.values),
          threshold: spec?.checks[0]?.value !== undefined ? String(spec.checks[0].value) : '',
          free_to_spend: fts ? money(fts.amount) : '',
          per_day: fts ? money(fts.perDay) : '',
          name: s?.name ?? '',
          amount: s ? money(Math.abs(s.amount)) : '',
          date: s
            ? toDate(s.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
            : '',
          ...s?.vars,
        };
        const msg = r.message.en;
        inserted =
          (
            await c.query(
              `INSERT INTO nudge (user_id, rule_id, rule_version, dedupe_key, subject_ref, title, body, reason, priority, channel, state, delivered_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'delivered',now()) ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
              [
                userId,
                r.id,
                r.version,
                `${r.id}:${s ? `${s.id}:${s.date}${s.key ? `:${s.key}` : ''}` : today}`,
                s?.id ?? null,
                render(msg.title, vars).trim(),
                render(msg.body, vars).trim(),
                JSON.stringify({ rule: r.name, event, value: cond.value ?? null, condition: spec ?? null }),
                r.priority,
                s?.channel ?? 'inbox',
              ],
            )
          ).rowCount ?? 0;
        created += inserted;
        if (inserted)
          await publish(c, userId, 'nudge.created', {
            rule: r.name,
            ruleVersion: r.version,
            event,
            subject: s?.name ?? null,
            title: render(msg.title, vars).trim(),
            body: render(msg.body, vars).trim(),
            channel: s?.channel ?? 'inbox',
          });
        // The push itself is sent by a notification service that reads this event; the app only asks for it.
        if (inserted && s?.channel === 'push')
          await publish(c, userId, 'push.requested', {
            title: render(msg.title, vars).trim(),
            body: render(msg.body, vars).trim(),
            rule: r.name,
            event,
            subject: s.name,
          });
      }
      noteRule({
        rule: r.name,
        event,
        subject: s?.name ?? null,
        outcome: cond.outcome,
        sent: inserted > 0,
        why: inserted
          ? 'sent'
          : fire
            ? 'already sent for this occasion'
            : st?.muted
              ? 'muted'
              : cond.outcome === false
                ? 'condition not met'
                : cond.outcome === null
                  ? 'condition could not be worked out'
                  : 'held back: it fires once per change, or is cooling down',
      });
      await c.query(
        `INSERT INTO nudge_rule_user_state (user_id, rule_id, subject_ref, last_outcome, last_fired_at) VALUES ($1,$2,$3,$4, CASE WHEN $5 THEN now() END)
         ON CONFLICT (user_id, rule_id, subject_ref) DO UPDATE SET last_outcome = EXCLUDED.last_outcome, last_fired_at = coalesce(EXCLUDED.last_fired_at, nudge_rule_user_state.last_fired_at)`,
        [userId, r.id, subject, cond.outcome, inserted > 0],
      );
    }
  }
  return created;
}

/** Stores a rule as a new immutable version and makes it the active one. */
export async function saveRule(
  c: Client,
  userId: string,
  ruleId: string | null,
  r: RuleInput,
): Promise<{ id: string; version: number }> {
  const now = today();
  const typeOf = async (id: string) => {
    const g = await data().loadGraph(c, userId, id);
    if (!g) throw new CalcError('That calculation no longer exists');
    const t = (await evaluateGraph(g, data().resolver(c, userId, now, [id]))).result.value?.type;
    if (!t) throw new CalcError('A chosen calculation has a problem; fix it first');
    return t;
  };
  const types: Value['type'][] = [];
  for (const k of r.condition?.checks ?? []) {
    const type = await typeOf(k.calculation);
    if (type === 'boolean' && k.op !== undefined) throw new CalcError('A yes/no calculation needs no comparison');
    if (type !== 'boolean' && k.op === undefined) throw new CalcError('Complete every condition: comparison and value');
    if (k.compareTo && (await typeOf(k.compareTo)) !== type)
      throw new CalcError('Compare like with like: an amount with an amount, a percentage with a percentage');
    types.push(type);
  }
  let version = 1;
  if (ruleId) {
    const k = (
      await c.query(
        `SELECT active_version FROM nudge_rule WHERE id = $1 AND owner_user_id = $2 AND status <> 'archived' FOR UPDATE`,
        [ruleId, userId],
      )
    ).rows[0];
    if (!k) throw new CalcError('Rule not found');
    version = k.active_version + 1;
    await c.query(`UPDATE nudge_rule SET name = $2, active_version = $3, updated_at = now() WHERE id = $1`, [
      ruleId,
      r.name.trim(),
      version,
    ]);
  } else {
    ruleId = (
      await c.query(
        `INSERT INTO nudge_rule (scope, owner_user_id, name, status, active_version) VALUES ('personal', $1, $2, 'active', 1) RETURNING id`,
        [userId, r.name.trim()],
      )
    ).rows[0].id as string;
  }
  const t = r.trigger;
  await c.query(
    `INSERT INTO nudge_rule_version (rule_id, version, trigger_type, trigger_event, trigger_schedule, condition_graph, condition_sql, message, channels, cooldown, firing_mode, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,'',$7,'{inbox}', make_interval(days => $8), $9, $10)`,
    [
      ruleId,
      version,
      t.type,
      t.type === 'event' ? t.event : null,
      t.type === 'schedule' ? JSON.stringify({ every: t.every, weekday: t.weekday, dayOfMonth: t.dayOfMonth }) : null,
      JSON.stringify(conditionGraph(r.condition, types)),
      JSON.stringify({ en: { title: r.message.title.trim(), body: r.message.body.trim() } }),
      r.cooldownDays,
      r.firingMode,
      userId,
    ],
  );
  const used = new Set(
    (r.condition?.checks ?? []).flatMap((k) => (k.compareTo ? [k.calculation, k.compareTo] : [k.calculation])),
  );
  for (const id of used)
    await c.query(`INSERT INTO nudge_rule_calculation (rule_id, version, calculation_id) VALUES ($1,$2,$3)`, [
      ruleId,
      version,
      id,
    ]);
  // A changed rule starts fresh: "becomes true" is judged against the new condition.
  await c.query(`UPDATE nudge_rule_user_state SET last_outcome = NULL WHERE rule_id = $1`, [ruleId]);
  return { id: ruleId, version };
}

/** A starter set for a new household, so there is something to see and to edit. */
export async function ensureDefaultRules(c: Client, userId: string) {
  const has = (await c.query(`SELECT 1 FROM nudge_rule WHERE owner_user_id = $1 LIMIT 1`, [userId])).rowCount;
  if (has) return;
  const fts = (await c.query(`SELECT id FROM calculation WHERE ref = 'sys.free_to_spend'`)).rows[0].id as string;
  const graph: Graph = {
    output: 'change',
    nodes: [
      { id: 'now', type: 'spending', params: { period: 'this_month' }, x: 40, y: 30 },
      { id: 'before', type: 'spending', params: { period: 'same_days_last_month' }, x: 40, y: 250 },
      { id: 'change', type: 'percent_change', x: 340, y: 130 },
    ],
    edges: [
      { from: 'now', to: 'change', port: 'a' },
      { from: 'before', to: 'change', port: 'b' },
    ],
  };
  const calc = (
    await c.query(
      `INSERT INTO calculation (owner_user_id, name, description, folder, status, active_version) VALUES ($1, 'Spending vs last month', 'How much more or less you spent than by this day last month', 'Mine', 'active', 1) RETURNING id`,
      [userId],
    )
  ).rows[0].id as string;
  await c.query(
    `INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent) VALUES ($1, 1, $2, 'percentage', '', 'rollup', true)`,
    [calc, JSON.stringify(graph)],
  );
  const rules: RuleInput[] = [
    {
      name: "Payment didn't arrive",
      trigger: { type: 'event', event: 'payment_missed' },
      condition: null,
      firingMode: 'level',
      cooldownDays: 0,
      message: {
        title: "{{name}} didn't come in 👀",
        body: 'We expected {{amount}} on {{date}}. Cancelled it? Pause it under Recurring so your outlook stays right.',
      },
    },
    {
      name: 'Running low before payday',
      trigger: { type: 'schedule', every: 'day' },
      condition: { match: 'all', checks: [{ calculation: fts, op: 'lt', value: 100 }] },
      firingMode: 'edge',
      cooldownDays: 3,
      message: {
        title: 'Heads up: {{value}} left until payday',
        body: "That's {{per_day}} a day. Maybe a quiet week? 🫶",
      },
    },
    {
      name: 'Spending is up',
      trigger: { type: 'event', event: 'transaction_received' },
      condition: { match: 'all', checks: [{ calculation: calc, op: 'gt', value: 20 }] },
      firingMode: 'edge',
      cooldownDays: 7,
      message: {
        title: "You're spending {{value}} more than last month 📈",
        body: 'Compared with the same days last month. Check Insights to see where it goes.',
      },
    },
  ];
  for (const r of rules) await saveRule(c, userId, null, r);
}

/** The nudges in the user's inbox, newest first; dismissed ones are left out. */
export const inbox = async (c: Pick<Client, 'query'>, userId: string, limit: number) =>
  (
    await c.query(
      `SELECT n.id, n.title, n.body, n.state, n.created_at AS "createdAt", n.reason, n.rule_id AS "ruleId", n.channel
     FROM nudge n WHERE n.user_id = $1 AND n.state <> 'dismissed' ORDER BY n.created_at DESC LIMIT $2`,
      [userId, limit],
    )
  ).rows;
