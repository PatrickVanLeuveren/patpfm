import type { FastifyInstance } from 'fastify';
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
import { dataResolver, wouldCycle } from '../calcdata.js';
import { today } from '../dates.js';
import { pool, tx, txAnswer, type Client } from '../db.js';
import { loadGoals } from '../goals.js';
import { PREFERENCE_BLOCKS } from '../preferences.js';
import { UNKNOWN_MERCHANT } from '../reference.js';
import { isUuid } from '../values.js';

/** Calculations: the graphs behind every number, and the editor that builds them. */
export async function calculationRoutes(api: FastifyInstance) {
  const parseCalc = (body: unknown) => {
    const b = (body ?? {}) as { name?: unknown; description?: unknown; graph?: Graph };
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name || name.length > 80) return { error: 'Give the calculation a name (80 characters at most)' };
    if (
      b.description !== undefined &&
      b.description !== null &&
      (typeof b.description !== 'string' || b.description.length > 500)
    )
      return { error: 'Description is too long' };
    if (!b.graph || JSON.stringify(b.graph).length > 200_000) return { error: 'graph is missing or too large' };
    const problems = validateGraph(b.graph);
    if (Object.keys(problems).length) return { error: problems[''] ?? 'Some blocks are not connected yet', problems };
    return { name, description: (b.description as string | undefined) ?? null, graph: b.graph };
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
  api.get('/api/calculations', async (req) =>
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

  api.get('/api/calculations/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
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
      return { ...r, result: run.result, nodes: run.nodes, fields: run.fields, usedBy };
    });
  });

  /** Evaluates a graph without saving it. Returns the value of every block, so the editor can show them live. */
  api.post('/api/calculations/preview', async (req, reply) => {
    const b = (req.body ?? {}) as { graph?: Graph; id?: string };
    if (
      !b.graph ||
      !Array.isArray(b.graph.nodes) ||
      !Array.isArray(b.graph.edges) ||
      JSON.stringify(b.graph).length > 200_000
    )
      return reply.code(400).send({ error: 'graph is missing or too large' });
    return tx(async (c) => {
      const run = await evaluateGraph(b.graph!, dataResolver(c, req.userId, today(), isUuid(b.id) ? [b.id] : []));
      return { result: run.result, nodes: run.nodes, fields: run.fields };
    });
  });

  const saveVersion = async (c: Client, userId: string, id: string, version: number, graph: Graph) => {
    const run = await evaluateGraph(graph, dataResolver(c, userId, today(), [id]));
    if (!run.result.value) return run.result.error ?? 'The calculation has a problem';
    // Named outputs are kept with their kind, so other calculations and widgets can offer them.
    const fields = [];
    for (const [name, f] of Object.entries(run.fields)) {
      if (!f.value) return `Output "${name}": ${f.error ?? 'has a problem'}`;
      fields.push({ name, type: f.value.type });
    }
    await c.query(
      `INSERT INTO calculation_version (calculation_id, version, graph, output_type, compiled_sql, data_source, time_dependent, display) VALUES ($1,$2,$3,$4,'','mixed',true,$5)`,
      [id, version, JSON.stringify(graph), run.result.value.type, JSON.stringify({ fields })],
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

  api.post('/api/calculations', async (req, reply) => {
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
  api.put('/api/calculations/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const p = parseCalc(req.body);
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    if ('error' in p) return reply.code(400).send(p);
    const out = await tx(async (c) => {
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
    }).catch((e) => (e instanceof CalcError ? { status: 400, error: e.message } : Promise.reject(e)));
    return 'error' in out ? reply.code((out as { status: number }).status).send({ error: out.error }) : out;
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
