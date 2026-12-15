import type { FastifyInstance } from 'fastify';
import { Calculations, type CalcBody, type ContractTypes } from '@patpfm/api-contract';
import { SLOTS } from '../admin.js';
import {
  CALENDAR,
  CATALOG,
  COVER_OUTCOMES,
  CalcError,
  INCOME_FACTS,
  NECESSITY,
  OPS,
  PERIODS,
  ROUND_STEPS,
  MONTHS_BACK,
  MEASURES,
  SPENDING_KINDS,
  UNITS,
  WINDOWS,
  evaluateGraph,
  referencedCalculations,
  validateGraph,
  type Graph,
} from '../calc.js';
import { dataResolver, tooCostly, wouldCycle } from '../calcdata.js';
import { ExampleBusy, onExample } from '../examples.js';
import { prototype } from '../prototypes.js';
import { recompute } from '../recompute.js';
import { today } from '../dates.js';
import { pool, tx, txAnswer, type Client } from '../db.js';
import { loadGoals } from '../goals.js';
import { PREFERENCE_BLOCKS } from '../preferences.js';
import { UNKNOWN_MERCHANT } from '../reference.js';
import { isUuid } from '../values.js';

/** Calculations: the graphs behind every number, and the editor that builds them. */
export async function calculationRoutes(api: FastifyInstance) {
  const web = api.withTypeProvider<ContractTypes>();
  /** A calculation to save, or why it cannot be saved. The schema has checked the fields already. */
  const parseCalc = (
    b: CalcBody,
  ):
    | { error: string; problems?: Record<string, string> }
    | { name: string; description: string | null; graph: Graph } => {
    const graph = b.graph as unknown as Graph;
    if (JSON.stringify(graph).length > 200_000) return { error: 'graph is missing or too large' };
    const problems = validateGraph(graph);
    if (Object.keys(problems).length) return { error: problems[''] ?? 'Some blocks are not connected yet', problems };
    return { name: b.name.trim(), description: b.description ?? null, graph };
  };
  const calcSummary = `k.id, k.ref, k.name, k.description, k.owner_user_id IS NULL AS system, k.active_version AS version, k.updated_at AS "updatedAt"`;
  const visible = `k.status = 'active' AND (k.owner_user_id IS NULL OR k.owner_user_id = $1)`;

  /** What the editor's palette offers: the block types, the option lists, and existing calculations as blocks. */
  api.get('/api/calculations/catalog', async (req) => ({
    blocks: CATALOG,
    slots: SLOTS,
    periods: PERIODS,
    windows: WINDOWS,
    operators: OPS,
    units: UNITS,
    scopes: { free_to_spend: 'Accounts in free to spend', all: 'All accounts' },
    calculations: (
      await pool.query(
        `SELECT k.id, k.name, k.owner_user_id IS NULL AS system, v.output_type AS type, coalesce(v.display->'fields', '[]'::jsonb) AS fields FROM calculation k
       JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version WHERE ${visible} ORDER BY system DESC, k.name`,
        [req.userId],
      )
    ).rows,
    goals: (await loadGoals(pool, req.userId)).map((g) => ({ id: g.id, name: g.name })),
    necessities: NECESSITY,
    coverOutcomes: COVER_OUTCOMES,
    roundSteps: ROUND_STEPS,
    monthsBack: MONTHS_BACK,
    measures: MEASURES,
    spendingKinds: SPENDING_KINDS,
    calendar: CALENDAR,
    incomeFacts: INCOME_FACTS,
    preferences: PREFERENCE_BLOCKS(),
    accounts: (
      await pool.query(`SELECT id, name FROM account WHERE user_id = $1 AND status = 'active' ORDER BY type, name`, [
        req.userId,
      ])
    ).rows,
    tags: (
      await pool.query(
        `SELECT tag FROM transaction t, unnest(t.tags) AS tag WHERE t.user_id = $1 GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 200`,
        [req.userId],
      )
    ).rows.map((r) => r.tag),
    // The merchants you paid, most often first.
    merchants: (
      await pool.query(
        `SELECT m.id, m.display_name AS name FROM merchant m JOIN (SELECT merchant_id, count(*) AS n FROM transaction WHERE user_id = $1 AND amount < 0 GROUP BY 1) u ON u.merchant_id = m.id
       WHERE m.id <> $2 ORDER BY u.n DESC, m.display_name LIMIT 300`,
        [req.userId, UNKNOWN_MERCHANT],
      )
    ).rows,
  }));

  /** All calculations with their current value. */
  web.get('/api/calculations', { schema: Calculations.list.schema }, async (req) =>
    tx(async (c) => {
      const rows = (
        await c.query(
          `SELECT ${calcSummary}, v.graph FROM calculation k JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version
         WHERE ${visible} ORDER BY system DESC, k.name`,
          [req.userId],
        )
      ).rows;
      const pins = (
        await c.query(`SELECT calculation_id, slot FROM screen_placement WHERE owner_user_id = $1`, [req.userId])
      ).rows;
      const out = [];
      for (const { graph, ...r } of rows) {
        const run = await evaluateGraph(graph, dataResolver(c, req.userId, today(), [r.id]));
        out.push({
          ...r,
          blocks: graph.nodes.length,
          result: run.result,
          fields: run.fields,
          slots: pins.filter((p) => p.calculation_id === r.id).map((p) => p.slot),
        });
      }
      return out;
    }),
  );

  web.get('/api/calculations/:id', { schema: Calculations.get.schema }, async (req, reply) => {
    const { id } = req.params;
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    return txAnswer(reply, async (c, reply) => {
      const r = (
        await c.query(
          `SELECT ${calcSummary}, v.graph FROM calculation k JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version
         WHERE ${visible} AND k.id = $2`,
          [req.userId, id],
        )
      ).rows[0];
      if (!r) return reply.code(404).send({ error: 'Not found' });
      const run = await evaluateGraph(r.graph, dataResolver(c, req.userId, today(), [id]));
      const usedBy = (
        await c.query(
          `SELECT k.id, k.name FROM calculation k JOIN calculation_dependency d ON d.calculation_id = k.id AND d.version = k.active_version
         WHERE ${visible} AND d.kind = 'calculation' AND d.ref_id = $2`,
          [req.userId, id],
        )
      ).rows;
      return { ...r, result: run.result, nodes: run.nodes, fields: run.fields, guard: run.guard, usedBy };
    });
  });

  /**
   * Evaluates a graph without saving it. Returns the value of every block, so the editor can show them
   * live: on your own data, or on an example person who is made up for this request only.
   */
  web.post('/api/calculations/preview', { schema: Calculations.preview.schema }, async (req, reply) => {
    const b = req.body;
    if (JSON.stringify(b.graph).length > 200_000)
      return reply.code(400).send({ error: 'graph is missing or too large' });
    const graph = b.graph as unknown as Graph;
    const stack = isUuid(b.id) ? [b.id] : [];
    const day = today();
    const work = async (c: Client, userId: string) => {
      const run = await evaluateGraph(graph, dataResolver(c, userId, day, stack, { calculationsOf: req.userId }));
      return { result: run.result, nodes: run.nodes, fields: run.fields, guard: run.guard };
    };
    const example = b.example;
    if (example && !prototype(example.person))
      return reply.code(400).send({ error: 'Choose an example person', field: 'example.person' });
    try {
      return await (example ? onExample(req.userId, example, day, recompute, work) : tx((c) => work(c, req.userId)));
    } catch (e) {
      if (e instanceof ExampleBusy) return reply.code(429).send({ error: e.message });
      throw e;
    }
  });

  const KIND: Record<string, string> = {
    money: 'an amount',
    number: 'a number',
    percentage: 'a percentage',
    boolean: 'yes / no',
  };
  const saveVersion = async (c: Client, userId: string, id: string, version: number, graph: Graph) => {
    const meter = { reads: 0 };
    const run = await evaluateGraph(graph, dataResolver(c, userId, today(), [id], { meter }));
    const costly = tooCostly(meter.reads);
    if (costly) return costly;
    // Its own result and outputs, also on a day its guard is not met.
    const own = run.nodes[graph.output!];
    if (!own?.value) return own?.error ?? run.result.error ?? 'The calculation has a problem';
    // Named outputs are kept with their kind, so other calculations and widgets can offer them.
    const fields: { name: string; type: string }[] = [];
    for (const o of graph.outputs ?? []) {
      const f = run.nodes[o.node];
      if (!f?.value) return `Output "${o.name}": ${f?.error ?? 'has a problem'}`;
      fields.push({ name: o.name, type: f.value.type });
    }
    // The calculation used instead when the guard is not met gives the same kinds of values.
    if (graph.guard?.otherwise === 'calculation') {
      const other = (
        await c.query(
          `SELECT k.name, v.output_type AS type, coalesce(v.display->'fields', '[]'::jsonb) AS fields FROM calculation k
           JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version WHERE ${visible} AND k.id = $2`,
          [userId, graph.guard.calculation],
        )
      ).rows[0] as { name: string; type: string; fields: { name: string; type: string }[] } | undefined;
      if (!other) return 'The calculation to use instead no longer exists';
      if (other.type !== own.value.type)
        return `"${other.name}" gives ${KIND[other.type]}, this calculation ${KIND[own.value.type]}: use one that gives the same`;
      const missing = fields.find((f) => !other.fields.some((x) => x.name === f.name && x.type === f.type));
      if (missing) return `"${other.name}" has no output "${missing.name}" giving ${KIND[missing.type]}`;
    }
    await c.query(
      `INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent, display) VALUES ($1,$2,$3,$4,'','mixed',true,$5)`,
      [id, version, JSON.stringify(graph), own.value.type, JSON.stringify({ fields })],
    );
    for (const ref of new Set(referencedCalculations(graph)))
      await c.query(
        `INSERT INTO calculation_dependency (calculation_id, version, kind, ref_id) VALUES ($1,$2,'calculation',$3)`,
        [id, version, ref],
      );
    await c.query(`UPDATE calculation SET active_version = $2, status = 'active', updated_at = now() WHERE id = $1`, [
      id,
      version,
    ]);
    return null;
  };

  web.post('/api/calculations', { schema: Calculations.create.schema }, async (req, reply) => {
    const p = parseCalc(req.body);
    if ('error' in p) return reply.code(400).send(p);
    const out = await tx(async (c) => {
      const id = (
        await c.query(
          `INSERT INTO calculation (owner_user_id, name, description, folder) VALUES ($1,$2,$3,'Mine') RETURNING id`,
          [req.userId, p.name, p.description],
        )
      ).rows[0].id as string;
      const problem = await saveVersion(c, req.userId, id, 1, p.graph);
      if (problem) throw new CalcError(problem);
      return { id };
    }).catch((e) => (e instanceof CalcError ? { error: e.message } : Promise.reject(e)));
    return 'error' in out ? reply.code(400).send(out) : reply.code(201).send(out);
  });

  /** Saving creates a new immutable version and makes it the active one. System calculations cannot be changed. */
  web.put('/api/calculations/:id', { schema: Calculations.change.schema }, async (req, reply) => {
    const { id } = req.params;
    const p = parseCalc(req.body);
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    if ('error' in p) return reply.code(400).send(p);
    const out = await tx(async (c): Promise<{ status: 400 | 404; error: string } | { id: string; version: number }> => {
      const k = (
        await c.query(
          `SELECT active_version FROM calculation WHERE id = $1 AND owner_user_id = $2 AND status = 'active' FOR UPDATE`,
          [id, req.userId],
        )
      ).rows[0];
      if (!k) return { status: 404, error: 'Not found, or a system calculation (duplicate it to make your own)' };
      if (await wouldCycle(c, req.userId, id, p.graph))
        return { status: 400, error: 'This calculation would end up using itself' };
      await c.query(`UPDATE calculation SET name = $2, description = $3 WHERE id = $1`, [id, p.name, p.description]);
      const problem = await saveVersion(c, req.userId, id, k.active_version + 1, p.graph);
      if (problem) throw new CalcError(problem);
      return { id, version: k.active_version + 1 };
    }).catch((e) => (e instanceof CalcError ? { status: 400 as const, error: e.message } : Promise.reject(e)));
    return 'error' in out ? reply.code(out.status).send({ error: out.error }) : out;
  });

  api.delete('/api/calculations/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    const used = (
      await pool.query(
        `SELECT k.name FROM calculation k JOIN calculation_dependency d ON d.calculation_id = k.id AND d.version = k.active_version
       WHERE ${visible} AND d.kind = 'calculation' AND d.ref_id = $2`,
        [req.userId, id],
      )
    ).rows;
    const rules = (
      await pool.query(
        `SELECT r.name FROM nudge_rule r JOIN nudge_rule_calculation x ON x.rule_id = r.id AND x.version = r.active_version
       WHERE r.owner_user_id = $1 AND r.status <> 'archived' AND x.calculation_id = $2`,
        [req.userId, id],
      )
    ).rows;
    used.push(...rules.map((r) => ({ name: `nudge rule "${r.name}"` })));
    if (used.length) return reply.code(409).send({ error: `Still used by: ${used.map((u) => u.name).join(', ')}` });
    const r = await pool.query(
      `UPDATE calculation SET status = 'archived', updated_at = now() WHERE id = $1 AND owner_user_id = $2 AND status = 'active'`,
      [id, req.userId],
    );
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found, or a system calculation' });
  });
}
