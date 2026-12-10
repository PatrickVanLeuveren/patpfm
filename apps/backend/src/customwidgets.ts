/**
 * Widgets a user makes from their own calculations.
 *
 * A widget shows one calculation on a screen with a picture. The picture has slots (a value, a
 * target, …) and each slot is filled by one output of the calculation: its result or one of its
 * named outputs. The text can quote the outputs with {{name}}.
 */
import type { FastifyInstance } from 'fastify';
import { evaluateGraph, FIELD_NAME, type NodeResult, type Value } from './calc.js';
import { dataResolver, loadGraph } from './calcdata.js';
import { today as todayIs, type Day } from './dates.js';
import { pool, tx, type Client } from './db.js';
import { formatValue, render } from './nudges.js';

/** The pictures and the slots each one needs. */
export const WIDGET_VISUALS: Record<string, { label: string; hint: string; slots: { slot: string; label: string }[] }> = {
  number: { label: 'One number', hint: 'A large value', slots: [{ slot: 'value', label: 'Value' }] },
  progress: { label: 'Progress', hint: 'A bar that fills towards a target', slots: [{ slot: 'value', label: 'So far' }, { slot: 'target', label: 'Target' }] },
  compare: { label: 'Two bars', hint: 'Two values next to each other', slots: [{ slot: 'a', label: 'First' }, { slot: 'b', label: 'Second' }] },
  band: { label: 'Value in a range', hint: 'A value against what is normal, from low to high', slots: [{ slot: 'value', label: 'Value' }, { slot: 'low', label: 'Low' }, { slot: 'high', label: 'High' }] },
};
export const WIDGET_SCREENS: Record<string, string> = { home: 'Home', insights: 'Insights', outlook: 'Outlook', goals: 'Goals' };
/** The name that stands for the calculation's result in a slot or a text. */
export const RESULT = 'result';

export interface WidgetInput { calculationId: string; screen: string; title: string; body: string; visual: string; fields: Record<string, string>; showWhen: string | null }

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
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
  return { calculationId: b.calculationId, screen: b.screen, title, body: text, visual: String(b.visual), fields, showWhen };
}

/** All outputs of a calculation by name: its result and the named ones. */
async function outputsOf(c: Client, userId: string, calculationId: string, today: Day): Promise<Record<string, NodeResult> | null> {
  const g = await loadGraph(c, userId, calculationId);
  if (!g) return null;
  const run = await evaluateGraph(g, dataResolver(c, userId, today, [calculationId]));
  return { ...run.fields, [RESULT]: run.result };
}

/** Problems a widget has with the calculation as it is now, or null. */
export function checkAgainst(w: WidgetInput, outputs: Record<string, NodeResult>): string | null {
  for (const [slot, f] of Object.entries(w.fields)) {
    const v = outputs[f]?.value;
    if (!outputs[f]) return `The calculation has no output "${f}"`;
    if (!v) return `Output "${f}" has a problem: ${outputs[f].error ?? 'no value'}`;
    if (v.type === 'boolean') return `"${slot}" needs a number or an amount, and "${f}" is yes / no`;
  }
  const kinds = new Set(Object.values(w.fields).map((f) => outputs[f].value!.type));
  if (kinds.size > 1) return 'The outputs in one picture must be of the same kind (all amounts, all numbers or all percentages)';
  if (w.showWhen) {
    if (!outputs[w.showWhen]) return `The calculation has no output "${w.showWhen}"`;
    if (outputs[w.showWhen].value?.type !== 'boolean') return '"Show when" needs a yes / no output';
  }
  return null;
}

const COLS = `w.id, w.calculation_id AS "calculationId", w.screen, w.title, w.body, w.visual, w.fields, w.show_when AS "showWhen"`;

/** The user's widgets for a screen, with the values to draw. Hidden while "show when" is not true or a value is missing. */
export async function customWidgets(c: Client, userId: string, screen: string, today: Day) {
  const rows = (await c.query(
    `SELECT ${COLS}, k.name AS calculation FROM custom_widget w JOIN calculation k ON k.id = w.calculation_id AND k.status = 'active'
     WHERE w.user_id = $1 AND w.screen = $2 ORDER BY w.created_at`, [userId, screen])).rows;
  const out: unknown[] = [];
  const cache = new Map<string, Record<string, NodeResult> | null>();
  for (const w of rows) {
    if (!cache.has(w.calculationId)) cache.set(w.calculationId, await outputsOf(c, userId, w.calculationId, today));
    const outputs = cache.get(w.calculationId);
    if (!outputs || checkAgainst(w, outputs)) continue;
    if (w.showWhen && outputs[w.showWhen].value!.value !== true) continue;
    const data: Record<string, Value & { label: string }> = {};
    for (const [slot, f] of Object.entries(w.fields as Record<string, string>)) {
      const v = outputs[f].value!;
      if (v.value === null) { data.missing = { ...v, label: f }; break; }
      data[slot] = { ...v, label: f === RESULT ? w.calculation : humanise(f) };
    }
    if (data.missing) continue;
    const vars = Object.fromEntries(Object.entries(outputs).map(([name, r]) => [name, formatValue(r.value)]));
    out.push({ key: `custom:${w.id}`, custom: true, id: w.id, calculationId: w.calculationId, calculation: w.calculation, visual: w.visual,
      title: render(w.title, vars).trim(), body: render(w.body, vars).trim(), data });
  }
  return out;
}

export async function customWidgetRoutes(api: FastifyInstance) {
  /** What a widget can be made of: the pictures with their slots, and the screens. */
  api.get('/api/custom-widgets/options', async () => ({ visuals: WIDGET_VISUALS, screens: WIDGET_SCREENS }));

  /** The user's widgets; `?calculation=` narrows to one calculation. Each says whether it can be drawn now. */
  api.get('/api/custom-widgets', async (req) => {
    const calc = (req.query as { calculation?: string }).calculation;
    return tx(async (c) => {
      const rows = (await c.query(
        `SELECT ${COLS}, k.name AS calculation FROM custom_widget w JOIN calculation k ON k.id = w.calculation_id
         WHERE w.user_id = $1 AND ($2::uuid IS NULL OR w.calculation_id = $2) ORDER BY w.created_at`, [req.userId, isUuid(calc) ? calc : null])).rows;
      const today = todayIs();
      const out = [];
      for (const w of rows) {
        const outputs = await outputsOf(c, req.userId, w.calculationId, today);
        out.push({ ...w, problem: outputs ? checkAgainst(w, outputs) : 'The calculation no longer exists' });
      }
      return out;
    });
  });

  const save = async (userId: string, id: string | null, body: unknown) => {
    const w = cleanWidget(body);
    if (typeof w === 'string') return { error: w };
    return tx(async (c) => {
      const outputs = await outputsOf(c, userId, w.calculationId, todayIs());
      if (!outputs) return { error: 'Unknown calculation' };
      const problem = checkAgainst(w, outputs);
      if (problem) return { error: problem };
      if (id) {
        const r = await c.query(
          `UPDATE custom_widget SET calculation_id = $3, screen = $4, title = $5, body = $6, visual = $7, fields = $8, show_when = $9 WHERE id = $1 AND user_id = $2`,
          [id, userId, w.calculationId, w.screen, w.title, w.body, w.visual, JSON.stringify(w.fields), w.showWhen]);
        return r.rowCount ? { id } : { error: 'Not found', status: 404 };
      }
      const n = (await c.query(`SELECT count(*)::int AS n FROM custom_widget WHERE user_id = $1`, [userId])).rows[0].n;
      if (n >= 40) return { error: 'You have 40 widgets; remove one first' };
      const r = await c.query(
        `INSERT INTO custom_widget (user_id, calculation_id, screen, title, body, visual, fields, show_when) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [userId, w.calculationId, w.screen, w.title, w.body, w.visual, JSON.stringify(w.fields), w.showWhen]);
      return { id: r.rows[0].id as string };
    });
  };
  api.post('/api/custom-widgets', async (req, reply) => {
    const r = await save(req.userId, null, req.body);
    return 'error' in r ? reply.code(400).send({ error: r.error }) : reply.code(201).send(r);
  });
  api.put('/api/custom-widgets/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    const r = await save(req.userId, id, req.body);
    return 'error' in r ? reply.code((r as { status?: number }).status ?? 400).send({ error: r.error }) : r;
  });
  api.delete('/api/custom-widgets/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = isUuid(id) ? await pool.query(`DELETE FROM custom_widget WHERE id = $1 AND user_id = $2`, [id, req.userId]) : { rowCount: 0 };
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
