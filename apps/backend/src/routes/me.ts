import { Reference, Session, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { today } from '../dates.js';
import { pool } from '../db.js';
import { experienceOf } from '../experience.js';
import { allCategories, categoryIcon, categoryLabel, categoryName } from '../reference.js';
import { adminAccess } from '../reporting.js';

/** Who is signed in, how the app looks for them, and the categories. */
export async function meRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/me', { schema: Session.me.schema }, async (req) => {
    const u = (
      await pool.query(
        `SELECT display_name, base_currency, role, login, color_theme, color_mode, language FROM app_user WHERE id = $1`,
        [req.userId],
      )
    ).rows[0];
    // The Mortgage and Investments pages are in the menu once there is something to show on them.
    const kinds = new Set(
      (
        await pool.query(
          `SELECT DISTINCT kind FROM financial_product WHERE user_id = $1 AND status = 'active' AND kind IN ('mortgage', 'investment')`,
          [req.userId],
        )
      ).rows.map((r) => r.kind as string),
    );
    const { type, personal, layout } = await experienceOf(pool, req.userId);
    return {
      name: u.display_name,
      login: u.login,
      role: u.role,
      currency: u.base_currency,
      today: today(),
      timeZone: config.timeZone,
      adminParts: req.adminParts,
      adminAccess: await adminAccess(),
      look: { theme: u.color_theme, mode: u.color_mode },
      language: u.language,
      products: { mortgage: kinds.has('mortgage'), investment: kinds.has('investment') },
      experience: { type, personal, layout },
    };
  });
  /** How the app looks for this user: a colour theme, and light, dark or as the device has it. */
  api.put('/api/look', { schema: Session.look.schema }, async (req) => {
    const { theme, mode } = req.body;
    await pool.query(`UPDATE app_user SET color_theme = $2, color_mode = $3 WHERE id = $1`, [req.userId, theme, mode]);
    return { theme, mode };
  });

  /** The language the app speaks to this user. What was written before (a nudge in the inbox) stays as it is. */
  api.put('/api/language', { schema: Session.language.schema }, async (req) => {
    const { language } = req.body;
    await pool.query(`UPDATE app_user SET language = $2 WHERE id = $1`, [req.userId, language]);
    return { language };
  });

  api.get('/api/categories', { schema: Reference.categories.schema }, async () =>
    allCategories().map((c) => ({
      id: c.id,
      path: c.path,
      level: c.level,
      name: categoryName(c),
      label: categoryLabel(c.id),
      icon: categoryIcon(c.id),
      kind: c.kind,
      parentId: c.parentId,
    })),
  );
}
