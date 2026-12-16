import type { FastifyInstance } from 'fastify';
import { today as todayIs } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { t } from '../i18n.js';
import {
  loadPreferences,
  PREFERENCES,
  showPreference,
  shownPreference,
  preferenceByKey,
  changePreferences,
} from '../preferences.js';
import { recompute } from '../recompute.js';

export async function preferenceRoutes(api: FastifyInstance) {
  api.get('/api/preferences', async (req) => {
    const values = await loadPreferences(pool, req.userId);
    const history = (
      await pool.query(
        `SELECT key, old_value AS "from", new_value AS "to", changed_by AS "by", changed_at AS at FROM preference_change WHERE user_id = $1 ORDER BY changed_at DESC, id DESC LIMIT 30`,
        [req.userId],
      )
    ).rows;
    return {
      fields: PREFERENCES.map((d) => ({
        ...shownPreference(d),
        column: undefined,
        value: values[d.key],
        shown: showPreference(d, values[d.key]),
      })),
      history: history.map((h) => {
        const d = preferenceByKey(h.key);
        return {
          ...h,
          label: d ? t(d.label) : h.key,
          from: d ? showPreference(d, h.from) : String(h.from),
          to: d ? showPreference(d, h.to) : String(h.to),
        };
      }),
    };
  });

  /** Body: any of the preference keys with their new value. Amounts in cents. */
  api.patch('/api/preferences', async (req, reply) => {
    const b = req.body;
    if (!b || typeof b !== 'object' || Array.isArray(b) || !Object.keys(b).length)
      return reply.code(400).send({ error: 'Send the preferences to change, for example {"safetyBuffer": 25000}' });
    return txAnswer(reply, async (c, reply) => {
      const r = await changePreferences(c, req.userId, b as Record<string, unknown>, todayIs(), recompute);
      return 'error' in r ? reply.code(400).send(r) : { ok: true, ...r };
    });
  });
}
