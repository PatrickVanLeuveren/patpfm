/**
 * Management endpoints: your own accounts, the users of this installation (administrators only),
 * and which calculation results are shown on which screen.
 */
import type { FastifyInstance } from 'fastify';
import { hashPassword } from './auth.js';
import { recompute } from './budget.js';
import { evaluateGraph } from './calc.js';
import { dataResolver } from './calcdata.js';
import { today } from './dates.js';
import { pool, tx, txAnswer } from './db.js';
import { formatValue } from './nudges.js';
import { link } from './merchants.js';
import { finishPrototype, loadPrototype, prototype } from './prototypes.js';

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const ACCOUNT_TYPES = ['current', 'savings', 'credit_card', 'cash', 'other'];
/** Screens a calculation result can be pinned to. */
export const SLOTS: Record<string, string> = { 'home.tiles': 'Home', 'insights.tiles': 'Insights', 'outlook.tiles': 'Outlook' };

/**
 * Where an account is held, its brand and its logo. Each field only when sent; an empty text clears it.
 * An account at another bank (PSD2) is shown under its brand name, an internal one under the user's alias.
 */
export function accountExtras(b: { source?: unknown; brandName?: unknown; logoUrl?: unknown }): { source?: string; brandName?: string | null; logoUrl?: string | null } | { error: string } {
  const out: { source?: string; brandName?: string | null; logoUrl?: string | null } = {};
  if (b.source !== undefined) { if (b.source !== 'internal' && b.source !== 'psd2') return { error: 'Choose where the account is held: here (internal) or at another bank (psd2)' }; out.source = b.source; }
  if (b.brandName !== undefined) {
    if (typeof b.brandName !== 'string' || b.brandName.trim().length > 60) return { error: 'The brand name is 60 characters at most' };
    out.brandName = b.brandName.trim() || null;
  }
  if (b.logoUrl !== undefined) {
    if (b.logoUrl !== '' && b.logoUrl !== null && !link(b.logoUrl)) return { error: 'The logo must be an https address' };
    out.logoUrl = (b.logoUrl as string | null) || null;
  }
  return out;
}

export async function adminRoutes(api: FastifyInstance) {
  // ---- Accounts (your own) ----
  api.post('/api/accounts', async (req, reply) => {
    const b = (req.body ?? {}) as { name?: string; ref?: string; type?: string; balance?: number; inFreeToSpend?: boolean; source?: string; brandName?: string; logoUrl?: string };
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const ref = typeof b.ref === 'string' ? b.ref.replace(/\s+/g, '').toUpperCase() : '';
    if (!name || name.length > 80) return reply.code(400).send({ error: 'Give the account a name (80 characters at most)' });
    if (!/^[A-Z0-9._-]{3,40}$/.test(ref)) return reply.code(400).send({ error: 'Give the account number or reference (3 to 40 letters and digits); uploads use it to find the account' });
    if (!ACCOUNT_TYPES.includes(b.type ?? '')) return reply.code(400).send({ error: 'Choose the kind of account' });
    if (b.balance !== undefined && !Number.isInteger(b.balance)) return reply.code(400).send({ error: 'The balance must be an amount' });
    const extra = accountExtras(b);
    if ('error' in extra) return reply.code(400).send(extra);
    return txAnswer(reply, async (c, reply) => {
      // Unique per person: the other holder of a joint account adds the same number in their own app.
      if ((await c.query(`SELECT 1 FROM account WHERE user_id = $1 AND external_ref = $2`, [req.userId, ref])).rowCount) return reply.code(409).send({ error: 'You already have an account with this number' });
      const inFts = b.inFreeToSpend ?? b.type === 'current';
      const id = (await c.query(
        `INSERT INTO account (user_id, external_ref, type, currency, name, in_free_to_spend, balance, balance_at, source, brand_name, logo_url, refreshed_at, consent_expires_at)
         VALUES ($1,$2,$3,(SELECT base_currency FROM app_user WHERE id = $1),$4,$5,$6,now(),$7,$8,$9,
                 CASE WHEN $7 = 'psd2' THEN now() END, CASE WHEN $7 = 'psd2' THEN now() + interval '180 days' END) RETURNING id`,
        [req.userId, ref, b.type, name, inFts, b.balance ?? 0, extra.source ?? 'internal', extra.brandName ?? null, extra.logoUrl ?? null])).rows[0].id;
      await recompute(c, req.userId, today(), { type: 'settings', detail: { account: id } });
      return reply.code(201).send({ id });
    });
  });

  // ---- Users (administrators) ----
  const adminOnly = async (req: { role: string }, reply: any) => {
    if (req.role !== 'administrator') return reply.code(403).send({ error: 'Only an administrator can manage users' });
  };
  const checkLogin = (v: unknown) => (typeof v === 'string' && /^[a-z0-9._-]{3,40}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);
  const checkPw = (v: unknown) => (typeof v === 'string' && v.length >= 10 && v.length <= 200 ? v : null);

  api.get('/api/admin/users', { preHandler: adminOnly }, async (req) =>
    (await pool.query(
      `SELECT u.id, u.display_name AS name, u.login, u.role, u.status, u.created_at AS "createdAt", u.id = $1 AS you,
              u.password_hash IS NULL AS "usesAppPassword",
              (SELECT count(*)::int FROM account a WHERE a.user_id = u.id AND a.status = 'active') AS accounts,
              (SELECT count(*)::int FROM transaction t WHERE t.user_id = u.id) AS transactions,
              (SELECT max(t.booking_date) FROM transaction t WHERE t.user_id = u.id) AS "lastTransaction"
       FROM app_user u ORDER BY u.created_at`, [req.userId])).rows);

  api.post('/api/admin/users', { preHandler: adminOnly }, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    const login = checkLogin(b.login), pw = checkPw(b.password);
    if (!name || name.length > 80) return reply.code(400).send({ error: 'Give the user a name (80 characters at most)' });
    if (!login) return reply.code(400).send({ error: 'The sign-in name needs 3 to 40 letters, digits, dots or dashes' });
    if (!pw) return reply.code(400).send({ error: 'The password needs at least 10 characters' });
    if (b.role !== 'user' && b.role !== 'administrator') return reply.code(400).send({ error: 'Choose a role' });
    const proto = b.prototype == null || b.prototype === '' ? null : prototype(b.prototype);
    if (proto === undefined) return reply.code(400).send({ error: 'That example data does not exist' });
    return txAnswer(reply, async (c, reply) => {
      if ((await c.query(`SELECT 1 FROM app_user WHERE lower(login) = $1`, [login])).rowCount) return reply.code(409).send({ error: 'That sign-in name is taken' });
      const id = (await c.query(`INSERT INTO app_user (display_name, login, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id`, [name, login, hashPassword(pw), b.role])).rows[0].id;
      await c.query(`INSERT INTO budget_settings (user_id, safety_buffer) VALUES ($1, 0) ON CONFLICT DO NOTHING`, [id]);
      const loaded = proto ? await loadPrototype(c, id, proto, today()) : null;
      await recompute(c, id, today(), { type: 'initial' });
      if (proto) await finishPrototype(c, id, proto, today());
      return reply.code(201).send({ id, ...(loaded ? { prototype: proto!.key, ...loaded } : {}) });
    });
  });

  api.patch('/api/admin/users/:id', { preHandler: adminOnly }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    const name = b.name === undefined ? null : typeof b.name === 'string' && b.name.trim() && b.name.length <= 80 ? b.name.trim() : false;
    const role = b.role === undefined ? null : b.role === 'user' || b.role === 'administrator' ? b.role : false;
    const status = b.status === undefined ? null : b.status === 'active' || b.status === 'suspended' ? b.status : false;
    const pw = b.password === undefined ? null : checkPw(b.password) ?? false;
    if (name === false || role === false || status === false) return reply.code(400).send({ error: 'name, role (user or administrator) and status (active or suspended) are accepted' });
    if (pw === false) return reply.code(400).send({ error: 'The password needs at least 10 characters' });
    if (id === req.userId && (role === 'user' || status === 'suspended')) return reply.code(400).send({ error: 'You cannot take away your own access' });
    return txAnswer(reply, async (c, reply) => {
      const u = (await c.query(`SELECT login FROM app_user WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!u) return reply.code(404).send({ error: 'Not found' });
      if (pw && !u.login) return reply.code(400).send({ error: 'The first user signs in with the password set on the server (APP_PASSWORD)' });
      await c.query(
        `UPDATE app_user SET display_name = coalesce($2, display_name), role = coalesce($3, role), status = coalesce($4, status),
                password_hash = coalesce($5, password_hash), updated_at = now() WHERE id = $1`, [id, name, role, status, pw ? hashPassword(pw) : null]);
      return { ok: true };
    });
  });

  // ---- Calculation results on screens ----
  api.get('/api/placements', async (req) => {
    const slot = (req.query as { slot?: string }).slot;
    return tx(async (c) => {
      const rows = (await c.query(
        `SELECT p.id, p.slot, k.id AS "calculationId", k.name, k.description, v.graph
         FROM screen_placement p JOIN calculation k ON k.id = p.calculation_id AND k.status = 'active'
         JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version
         WHERE p.owner_user_id = $1 AND ($2::text IS NULL OR p.slot = $2) ORDER BY p.position, k.name`, [req.userId, slot ?? null])).rows;
      const out = [];
      for (const { graph, ...p } of rows) {
        const run = await evaluateGraph(graph, dataResolver(c, req.userId, today(), [p.calculationId]));
        out.push({ ...p, value: run.result.value ?? null, text: formatValue(run.result.value), error: run.result.error ?? null });
      }
      return out;
    });
  });

  /** Sets on which screens a calculation is shown: the full list of slots replaces the current one. */
  api.put('/api/calculations/:id/placements', async (req, reply) => {
    const { id } = req.params as { id: string };
    const slots = (req.body as { slots?: unknown } | null)?.slots;
    if (!isUuid(id) || !Array.isArray(slots) || slots.some((s) => !(s in SLOTS))) return reply.code(400).send({ error: `slots is a list of: ${Object.keys(SLOTS).join(', ')}` });
    return txAnswer(reply, async (c, reply) => {
      const k = (await c.query(`SELECT 1 FROM calculation WHERE id = $1 AND status = 'active' AND (owner_user_id = $2 OR owner_user_id IS NULL)`, [id, req.userId])).rowCount;
      if (!k) return reply.code(404).send({ error: 'Not found' });
      await c.query(`DELETE FROM screen_placement WHERE owner_user_id = $1 AND calculation_id = $2 AND NOT (slot = ANY($3))`, [req.userId, id, slots]);
      for (const s of new Set(slots as string[]))
        await c.query(
          `INSERT INTO screen_placement (owner_user_id, slot, position, calculation_id, presentation)
           SELECT $1, $2, coalesce((SELECT max(position) + 1 FROM screen_placement WHERE owner_user_id = $1 AND slot = $2), 0), $3, 'number'
           WHERE NOT EXISTS (SELECT 1 FROM screen_placement WHERE owner_user_id = $1 AND slot = $2 AND calculation_id = $3)`, [req.userId, s, id]);
      return { ok: true };
    });
  });
}
