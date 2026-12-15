/**
 * Widgets a user makes from their own calculations.
 *
 * A widget shows one calculation on a screen with a picture. The picture has slots (a value, a
 * target, …) and each slot is filled by one output of the calculation: its result or one of its
 * named outputs. The text can quote the outputs with {{name}}.
 */
import { evaluateGraph, FIELD_NAME, type GuardResult, type NodeResult, type Value } from './calc.js';
import { dataResolver, loadGraph } from './calcdata.js';
import { type Day } from './dates.js';
import { type Client } from './db.js';
import { formatValue, render } from './nudges.js';
import { isUuid } from './values.js';

/** The pictures and the slots each one needs. */
export const WIDGET_VISUALS: Record<string, { label: string; hint: string; slots: { slot: string; label: string }[] }> =
  {
    number: { label: 'One number', hint: 'A large value', slots: [{ slot: 'value', label: 'Value' }] },
    progress: {
      label: 'Progress',
      hint: 'A bar that fills towards a target',
      slots: [
        { slot: 'value', label: 'So far' },
        { slot: 'target', label: 'Target' },
      ],
    },
    compare: {
      label: 'Two bars',
      hint: 'Two values next to each other',
      slots: [
        { slot: 'a', label: 'First' },
        { slot: 'b', label: 'Second' },
      ],
    },
    band: {
      label: 'Value in a range',
      hint: 'A value against what is normal, from low to high',
      slots: [
        { slot: 'value', label: 'Value' },
        { slot: 'low', label: 'Low' },
        { slot: 'high', label: 'High' },
      ],
    },
  };
export const WIDGET_SCREENS: Record<string, string> = {
  home: 'Home',
  insights: 'Insights',
  outlook: 'Outlook',
  goals: 'Goals',
};
/** The name that stands for the calculation's result in a slot or a text. */
export const RESULT = 'result';

export interface WidgetInput {
  calculationId: string;
  screen: string;
  title: string;
  body: string;
  visual: string;
  fields: Record<string, string>;
  showWhen: string | null;
}

const humanise = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/_/g, ' ');

/** Checks the shape of a widget. Whether the outputs exist is checked against the calculation. */
export function cleanWidget(body: unknown): WidgetInput | string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isUuid(b.calculationId)) return 'Choose a calculation';
  if (typeof b.screen !== 'string' || !(b.screen in WIDGET_SCREENS)) return 'Choose a screen';
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (!title || title.length > 80) return 'Give the widget a title (80 characters at most)';
  const text = typeof b.body === 'string' ? b.body.trim() : '';
  if (text.length > 300) return 'The text is too long (300 characters at most)';
  const visual = WIDGET_VISUALS[String(b.visual)];
  if (!visual) return 'Choose a picture';
  const given = (b.fields ?? {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  for (const s of visual.slots) {
    const f = given[s.slot];
    if (typeof f !== 'string' || !(f === RESULT || FIELD_NAME.test(f))) return `Choose an output for "${s.label}"`;
    fields[s.slot] = f;
  }
  const showWhen = b.showWhen === undefined || b.showWhen === null || b.showWhen === '' ? null : String(b.showWhen);
  if (showWhen !== null && !(showWhen === RESULT || FIELD_NAME.test(showWhen))) return 'Unknown output for "show when"';
  return {
    calculationId: b.calculationId,
    screen: b.screen,
    title,
    body: text,
    visual: String(b.visual),
    fields,
    showWhen,
  };
}

/** All outputs of a calculation by name: its result and the named ones. */
export async function outputsOf(
  c: Client,
  userId: string,
  calculationId: string,
  today: Day,
): Promise<Record<string, NodeResult> | null> {
  return (await runOf(c, userId, calculationId, today))?.outputs ?? null;
}

type Outcome = { outputs: Record<string, NodeResult>; guard?: GuardResult; sentence?: string };

/**
 * All outputs of a calculation by name, and its guard as worked out today.
 *
 * A screen asks for this every time it is opened, so the outcome is kept with the user's data
 * version and read back while nothing changed: the data version goes up with every change the user
 * makes and every time they are brought up to date. A kept outcome is not used after the day it was
 * worked out on, after an hour (for what changes without the user: reference data, an administrator),
 * or for another version of the calculation.
 */
async function runOf(c: Client, userId: string, calculationId: string, today: Day): Promise<Outcome | null> {
  const k = (
    await c.query(
      `SELECT k.active_version AS version, u.data_version AS data, r.value
       FROM calculation k JOIN app_user u ON u.id = $2
       LEFT JOIN calculation_result r ON r.user_id = u.id AND r.calculation_id = k.id AND r.version = k.active_version
         AND r.params_hash = '${OUTPUTS}' AND r.data_version = u.data_version AND NOT r.is_stale
         AND r.valid_until > now() AND r.computed_at > now() - interval '1 hour' AND (r.value->>'day') = $3
       WHERE k.id = $1 AND k.status = 'active' AND (k.owner_user_id IS NULL OR k.owner_user_id = $2)`,
      [calculationId, userId, today],
    )
  ).rows[0];
  if (!k) return null;
  if (k.value) return k.value.outcome as Outcome;
  const g = await loadGraph(c, userId, calculationId);
  if (!g) return null;
  const t = performance.now();
  const run = await evaluateGraph(g, dataResolver(c, userId, today, [calculationId]));
  const outcome: Outcome = {
    outputs: { ...run.fields, [RESULT]: run.result },
    guard: run.guard,
    // The sentence the calculation shows instead of its outcome, when its guard is not met.
    sentence:
      run.guard && !run.guard.met && run.guard.otherwise === 'sentence'
        ? (run.result.value?.why ?? run.guard.why ?? undefined)
        : undefined,
  };
  await c.query(
    `INSERT INTO calculation_result (user_id, calculation_id, version, params_hash, value, data_version, valid_until, compute_ms)
     VALUES ($1, $2, $3, '${OUTPUTS}', $4, $5, ($6::date + 1)::timestamptz, $7)
     ON CONFLICT (user_id, calculation_id, version, params_hash) DO UPDATE
       SET value = EXCLUDED.value, data_version = EXCLUDED.data_version, valid_until = EXCLUDED.valid_until,
           is_stale = false, computed_at = now(), compute_ms = EXCLUDED.compute_ms`,
    [
      userId,
      calculationId,
      k.version,
      JSON.stringify({ day: today, outcome }),
      k.data,
      today,
      Math.round(performance.now() - t),
    ],
  );
  return outcome;
}
/** Under which the outputs for the screens are kept in calculation_result ('outputs' in bytes), next to a calculation's plain result. */
const OUTPUTS = '\\x6f757470757473';

/** Problems a widget has with the calculation as it is now, or null. */
export function checkAgainst(w: WidgetInput, outputs: Record<string, NodeResult>): string | null {
  for (const [slot, f] of Object.entries(w.fields)) {
    const v = outputs[f]?.value;
    if (!outputs[f]) return `The calculation has no output "${f}"`;
    if (!v) return `Output "${f}" has a problem: ${outputs[f].error ?? 'no value'}`;
    if (v.type === 'boolean') return `"${slot}" needs a number or an amount, and "${f}" is yes / no`;
  }
  const kinds = new Set(Object.values(w.fields).map((f) => outputs[f].value!.type));
  if (kinds.size > 1)
    return 'The outputs in one picture must be of the same kind (all amounts, all numbers or all percentages)';
  if (w.showWhen) {
    if (!outputs[w.showWhen]) return `The calculation has no output "${w.showWhen}"`;
    if (outputs[w.showWhen].value?.type !== 'boolean') return '"Show when" needs a yes / no output';
  }
  return null;
}

export const COLS = `w.id, w.calculation_id AS "calculationId", w.screen, w.title, w.body, w.visual, w.fields, w.show_when AS "showWhen"`;

/**
 * The user's widgets for a screen, with the values to draw. Hidden while "show when" is not true or a
 * value is missing; while the calculation's guard is not met and it says a sentence, the widget shows
 * that sentence (`notice`) instead of its picture.
 */
export async function customWidgets(c: Client, userId: string, screen: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT ${COLS}, k.name AS calculation FROM custom_widget w JOIN calculation k ON k.id = w.calculation_id AND k.status = 'active'
     WHERE w.user_id = $1 AND w.screen = $2 ORDER BY w.created_at`,
      [userId, screen],
    )
  ).rows;
  const out: unknown[] = [];
  const cache = new Map<string, Awaited<ReturnType<typeof runOf>>>();
  for (const w of rows) {
    if (!cache.has(w.calculationId)) cache.set(w.calculationId, await runOf(c, userId, w.calculationId, today));
    const run = cache.get(w.calculationId);
    if (!run || checkAgainst(w, run.outputs)) continue;
    const outputs = run.outputs;
    const vars = Object.fromEntries(Object.entries(outputs).map(([name, r]) => [name, formatValue(r.value)]));
    if (run.sentence) {
      out.push({
        key: `custom:${w.id}`,
        custom: true,
        id: w.id,
        calculationId: w.calculationId,
        calculation: w.calculation,
        visual: w.visual,
        title: render(w.title, vars).trim(),
        body: run.sentence,
        notice: run.sentence,
        data: {},
      });
      continue;
    }
    if (w.showWhen && outputs[w.showWhen].value!.value !== true) continue;
    const data: Record<string, Value & { label: string }> = {};
    for (const [slot, f] of Object.entries(w.fields as Record<string, string>)) {
      const v = outputs[f].value!;
      if (v.value === null) {
        data.missing = { ...v, label: f };
        break;
      }
      data[slot] = { ...v, label: f === RESULT ? w.calculation : humanise(f) };
    }
    if (data.missing) continue;
    out.push({
      key: `custom:${w.id}`,
      custom: true,
      id: w.id,
      calculationId: w.calculationId,
      calculation: w.calculation,
      visual: w.visual,
      title: render(w.title, vars).trim(),
      body: render(w.body, vars).trim(),
      data,
    });
  }
  return out;
}
