import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { today } from '../dates.js';
import { pool } from '../db.js';
import { allCategories, categoryIcon, categoryLabel } from '../reference.js';
import { adminAccess } from '../reporting.js';

/** The colour themes the web app knows; the colours themselves are in its style sheet. */
export const COLOR_THEMES = ['violet', 'ocean', 'forest', 'sunset', 'rose', 'slate'];
const COLOR_MODES = ['system', 'light', 'dark'];

/** Who is signed in, how the app looks for them, and the categories. */
export async function meRoutes(api: FastifyInstance) {
  api.get('/api/me', async (req) => {
    const u = (await pool.query(`SELECT display_name, base_currency, role, login, color_theme, color_mode FROM app_user WHERE id = $1`, [req.userId])).rows[0];
    return { name: u.display_name, login: u.login, role: u.role, currency: u.base_currency, today: today(), timeZone: config.timeZone, adminParts: req.adminParts, adminAccess: await adminAccess(), look: { theme: u.color_theme, mode: u.color_mode } };
  });
  /** How the app looks for this user: a colour theme, and light, dark or as the device has it. */
  api.put('/api/look', async (req, reply) => {
    const b = (req.body ?? {}) as { theme?: unknown; mode?: unknown };
    if (typeof b.theme !== 'string' || !COLOR_THEMES.includes(b.theme)) return reply.code(400).send({ error: `Choose one of the themes: ${COLOR_THEMES.join(', ')}` });
    if (typeof b.mode !== 'string' || !COLOR_MODES.includes(b.mode)) return reply.code(400).send({ error: 'Choose light, dark or the same as your device' });
    await pool.query(`UPDATE app_user SET color_theme = $2, color_mode = $3 WHERE id = $1`, [req.userId, b.theme, b.mode]);
    return { theme: b.theme, mode: b.mode };
  });

  api.get('/api/categories', async () =>
    allCategories().map((c) => ({ id: c.id, path: c.path, level: c.level, name: c.name, label: categoryLabel(c.id), icon: categoryIcon(c.id), kind: c.kind, parentId: c.parentId })));
}
