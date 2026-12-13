import type { FastifyInstance } from 'fastify';
import { WIDGET_VISUALS, WIDGET_SCREENS, COLS, outputsOf, checkAgainst, cleanWidget } from '../customwidgets.js';
import { today as todayIs } from '../dates.js';
import { tx, pool } from '../db.js';
import { isUuid } from '../values.js';

export async function customWidgetRoutes(api: FastifyInstance) {
  /** What a widget can be made of: the pictures with their slots, and the screens. */
  api.get('/api/custom-widgets/options', async () => ({ visuals: WIDGET_VISUALS, screens: WIDGET_SCREENS }));

  /** The user's widgets; `?calculation=` narrows to one calculation. Each says whether it can be drawn now. */
  api.get('/api/custom-widgets', async (req) => {
    const calc = (req.query as { calculation?: string }).calculation;
    return tx(async (c) => {
      const rows = (
        await c.query(
          `SELECT ${COLS}, k.name AS calculation FROM custom_widget w JOIN calculation k ON k.id = w.calculation_id
         WHERE w.user_id = $1 AND ($2::uuid IS NULL OR w.calculation_id = $2) ORDER BY w.created_at`,
          [req.userId, isUuid(calc) ? calc : null],
        )
      ).rows;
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
          [id, userId, w.calculationId, w.screen, w.title, w.body, w.visual, JSON.stringify(w.fields), w.showWhen],
        );
        return r.rowCount ? { id } : { error: 'Not found', status: 404 };
      }
      const n = (await c.query(`SELECT count(*)::int AS n FROM custom_widget WHERE user_id = $1`, [userId])).rows[0].n;
      if (n >= 40) return { error: 'You have 40 widgets; remove one first' };
      const r = await c.query(
        `INSERT INTO custom_widget (user_id, calculation_id, screen, title, body, visual, fields, show_when) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [userId, w.calculationId, w.screen, w.title, w.body, w.visual, JSON.stringify(w.fields), w.showWhen],
      );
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
    const r = isUuid(id)
      ? await pool.query(`DELETE FROM custom_widget WHERE id = $1 AND user_id = $2`, [id, req.userId])
      : { rowCount: 0 };
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
