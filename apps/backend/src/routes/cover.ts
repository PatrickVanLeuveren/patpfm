import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { overview, coverSettings, LEAD_DAYS } from '../cover.js';
import { today as todayNow } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { isUuid } from '../values.js';
import { t } from '../i18n.js';

export async function coverRoutes(api: FastifyInstance) {
  api.get('/api/bill-cover', async (req) => overview(pool, req.userId, todayNow()));

  /** Switch covering on or off, choose the account and how many days ahead the money is asked for. */
  api.put('/api/bill-cover', async (req, reply) => {
    const b = (req.body ?? {}) as { enabled?: unknown; accountId?: unknown; leadDays?: unknown };
    return txAnswer(reply, async (c, reply) => {
      const day = todayNow();
      const cur = await coverSettings(c, req.userId);
      const next = { ...cur };
      if (b.enabled !== undefined) {
        if (typeof b.enabled !== 'boolean') return reply.code(400).send({ error: 'Say whether covering is on or off' });
        next.enabled = b.enabled;
      }
      if (b.accountId !== undefined) {
        if (b.accountId !== null) {
          const a = isUuid(b.accountId)
            ? (
                await c.query(`SELECT type FROM account WHERE user_id = $1 AND id = $2 AND status = 'active'`, [
                  req.userId,
                  b.accountId,
                ])
              ).rows[0]
            : undefined;
          if (!a) return reply.code(400).send({ error: 'Choose one of your accounts' });
          if (a.type === 'credit_card') return reply.code(400).send({ error: 'A credit card cannot cover a bill' });
        }
        next.accountId = b.accountId as string | null;
      }
      if (b.leadDays !== undefined) {
        const n = Number(b.leadDays);
        if (!Number.isInteger(n) || n < LEAD_DAYS.min || n > LEAD_DAYS.max)
          return reply
            .code(400)
            .send({ error: t('Choose {min} to {max} days', { min: LEAD_DAYS.min, max: LEAD_DAYS.max }) });
        next.leadDays = n;
      }
      if (next.enabled && !next.accountId)
        return reply.code(400).send({ error: 'Choose the account to cover bills from first' });
      await c.query(`INSERT INTO budget_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [req.userId]);
      await c.query(
        `UPDATE budget_settings SET cover_bills = $2, cover_from_account = $3, cover_lead_days = $4 WHERE user_id = $1`,
        [req.userId, next.enabled, next.accountId, next.leadDays],
      );
      // Acts at once on what is due within the lead time.
      await recompute(c, req.userId, day, { type: 'settings', detail: { setting: 'bill_cover' } });
      return overview(c, req.userId, day);
    });
  });
}
