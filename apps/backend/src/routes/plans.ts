import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { today } from '../dates.js';
import { pool, tx, txAnswer } from '../db.js';
import { cleanDescriptor } from '../enrich.js';
import { recategorise } from '../ledger.js';
import { CADENCES, UNKNOWN_MERCHANT, cleanTags } from '../plans.js';
import { categoryById, categoryLabel, categoryIcon } from '../reference.js';
import { partsOf } from '../parts.js';
import { sharesOf } from '../shares.js';
import { tripTagsChanged } from '../trips.js';
import { isUuid, isDay } from '../values.js';

export async function planRoutes(api: FastifyInstance) {
  const ownAccount = async (userId: string, id: unknown) =>
    isUuid(id)
      ? (
          await pool.query(`SELECT id, currency FROM account WHERE id = $1 AND user_id = $2 AND status = 'active'`, [
            id,
            userId,
          ])
        ).rows[0]
      : undefined;
  const amountOk = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) < 1e11;
  const nameOk = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 80;

  /** A pattern the user knows about before the detection can see it. */
  api.post('/api/recurring', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!nameOk(b.name)) return reply.code(400).send({ error: 'Give it a name (80 characters at most)' });
    if (b.direction !== 'in' && b.direction !== 'out')
      return reply.code(400).send({ error: 'Choose payment or income' });
    if (!CADENCES.includes(b.cadence as string))
      return reply.code(400).send({ error: 'Choose how often it comes back' });
    if (!amountOk(b.amount)) return reply.code(400).send({ error: 'Fill in the amount' });
    if (!isDay(b.nextDate) || b.nextDate < today())
      return reply.code(400).send({ error: 'Choose the next date, today or later' });
    if (b.categoryId !== undefined && b.categoryId !== null && !(isUuid(b.categoryId) && categoryById(b.categoryId)))
      return reply.code(400).send({ error: 'Unknown category' });
    const account = await ownAccount(req.userId, b.accountId);
    if (!account) return reply.code(400).send({ error: 'Choose one of your accounts' });
    return txAnswer(reply, async (c, reply) => {
      const id = (
        await c.query(
          `INSERT INTO recurring_series (user_id, account_id, merchant_id, label, category_id, type, direction, cadence, amount_expected, amount_min, amount_max,
                                       currency, next_expected, occurrences, confidence, status, confirmed_by_user, manual)
         VALUES ($1,$2,$3,$4,$5,'other',$6,$7,$8,$8,$8,$9,$10,0,1,'active',true,true) RETURNING id`,
          [
            req.userId,
            account.id,
            UNKNOWN_MERCHANT,
            (b.name as string).trim(),
            b.categoryId ?? null,
            b.direction,
            b.cadence,
            b.amount,
            account.currency,
            b.nextDate,
          ],
        )
      ).rows[0].id;
      await recompute(c, req.userId, today(), { type: 'settings', detail: { series: id, added: true } });
      return reply.code(201).send({ id });
    });
  });
  /** Only patterns you added yourself can be deleted; detected ones are dismissed (status rejected) so they do not come back. */
  api.delete('/api/recurring/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const n = isUuid(id)
      ? await tx(async (c) => {
          const r = await c.query(`DELETE FROM recurring_series WHERE id = $1 AND user_id = $2 AND manual`, [
            id,
            req.userId,
          ]);
          if (r.rowCount)
            await recompute(c, req.userId, today(), { type: 'settings', detail: { series: id, removed: true } });
          return r.rowCount;
        })
      : 0;
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  /** A one-off payment or income you expect on a date in the future. amount is signed: negative = you pay. */
  api.post('/api/expected', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!nameOk(b.name)) return reply.code(400).send({ error: 'Give it a name (80 characters at most)' });
    if (!Number.isInteger(b.amount) || b.amount === 0 || Math.abs(b.amount as number) >= 1e11)
      return reply.code(400).send({ error: 'Fill in the amount' });
    if (!isDay(b.date) || b.date < today()) return reply.code(400).send({ error: 'Choose a date, today or later' });
    const account = await ownAccount(req.userId, b.accountId);
    if (!account) return reply.code(400).send({ error: 'Choose one of your accounts' });
    return txAnswer(reply, async (c, reply) => {
      const id = (
        await c.query(
          `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source, certainty, status, label)
         VALUES ($1,$2,$3,$4,$4,$4,$5,'one_off',1,'expected',$6) RETURNING id`,
          [req.userId, account.id, b.date, b.amount, account.currency, (b.name as string).trim()],
        )
      ).rows[0].id;
      await recompute(c, req.userId, today(), { type: 'settings', detail: { expected: id, added: true } });
      return reply.code(201).send({ id });
    });
  });
  api.get(
    '/api/expected',
    async (req) =>
      (
        await pool.query(
          `SELECT f.id, f.label AS name, f.expected_date AS date, f.amount_expected AS amount, a.name AS account
       FROM forecast_item f JOIN account a ON a.id = f.account_id WHERE f.user_id = $1 AND f.source = 'one_off' ORDER BY f.expected_date`,
          [req.userId],
        )
      ).rows,
  );
  api.delete('/api/expected/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const n = isUuid(id)
      ? await tx(async (c) => {
          const r = await c.query(`DELETE FROM forecast_item WHERE id = $1 AND user_id = $2 AND source = 'one_off'`, [
            id,
            req.userId,
          ]);
          if (r.rowCount)
            await recompute(c, req.userId, today(), { type: 'settings', detail: { expected: id, removed: true } });
          return r.rowCount;
        })
      : 0;
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  /** All tags in use, most used first. */
  api.get(
    '/api/tags',
    async (req) =>
      (
        await pool.query(
          `SELECT tag, count(*)::int AS count, coalesce(sum(-t.amount - t.shared_out) FILTER (WHERE t.amount < 0), 0)::bigint AS spent
       FROM transaction t, unnest(t.tags) AS tag WHERE t.user_id = $1 GROUP BY 1 ORDER BY 2 DESC, 1`,
          [req.userId],
        )
      ).rows,
  );

  api.get('/api/transactions/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = isUuid(id)
      ? (
          await pool.query(
            `SELECT t.id, t.booking_date AS date, t.value_date AS "valueDate", t.amount, t.currency, t.status, t.description, t.counterparty_name AS counterparty,
              t.counterparty_account AS "counterpartyAccount", m.display_name AS merchant, t.merchant_id AS "merchantId",
              m.logo_url AS "merchantLogo", m.website AS "merchantWebsite", m.latitude, m.longitude, m.address AS "merchantAddress", m.city AS "merchantCity", t.category_id AS "categoryId",
              t.category_source AS "categorySource", t.tags, a.name AS account, a.external_ref AS "accountRef", t.account_id AS "accountId", t.is_internal_transfer AS internal,
              t.is_historical AS historical, t.created_at AS "receivedAt", t.recurring_series_id AS "seriesId",
              (SELECT coalesce(nullif(sm.display_name, 'Unknown'), initcap(s.label)) FROM recurring_series s LEFT JOIN merchant sm ON sm.id = s.merchant_id WHERE s.id = t.recurring_series_id) AS "seriesName",
              (SELECT k.source FROM transaction_key k WHERE k.transaction_id = t.id LIMIT 1) AS source,
              (SELECT k.external_id FROM transaction_key k WHERE k.transaction_id = t.id LIMIT 1) AS "externalId", t.shared_out AS "sharedOut", t.split_out AS "splitOut",
              EXISTS (SELECT 1 FROM transaction_receipt r WHERE r.user_id = t.user_id AND r.transaction_id = t.id) AS "hasReceipt",
              (SELECT p.id FROM payment_share p WHERE p.user_id = t.user_id AND p.settled_transaction_id = t.id) AS "paysBackShare"
       FROM transaction t JOIN merchant m ON m.id = t.merchant_id JOIN account a ON a.id = t.account_id WHERE t.user_id = $1 AND t.id = $2`,
            [req.userId, id],
          )
        ).rows[0]
      : null;
    if (!r) return reply.code(404).send({ error: 'Not found' });
    const similar = (
      await pool.query(
        `SELECT t.id, t.booking_date AS date, t.amount FROM transaction t WHERE t.user_id = $1 AND t.id <> $2 AND t.merchant_id = $3 AND $3 <> $4
       ORDER BY t.booking_date DESC LIMIT 6`,
        [req.userId, id, r.merchantId, UNKNOWN_MERCHANT],
      )
    ).rows;
    return {
      ...r,
      category: categoryLabel(r.categoryId),
      icon: categoryIcon(r.categoryId),
      similar,
      descriptor: cleanDescriptor(`${r.counterparty ?? ''} ${r.description}`),
      shares: await sharesOf(pool, req.userId, id),
      parts: await partsOf(pool, req.userId, id),
    };
  });

  /** Change the category and/or the tags of one transaction. */
  api.patch('/api/transactions/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { categoryId?: unknown; tags?: unknown };
    const tags = b.tags === undefined ? undefined : cleanTags(b.tags);
    if (!isUuid(id) || (b.categoryId === undefined && tags === undefined))
      return reply.code(400).send({ error: 'Send categoryId and/or tags' });
    if (b.categoryId !== undefined && !(isUuid(b.categoryId) && categoryById(b.categoryId)))
      return reply.code(400).send({ error: 'Unknown category' });
    if (tags === null)
      return reply.code(400).send({ error: 'Tags: at most 10, each 1 to 30 letters, digits, spaces or dashes' });
    const ok = await tx(async (c) => {
      if (
        tags &&
        !(
          await c.query(`UPDATE transaction SET tags = $3, updated_at = now() WHERE user_id = $1 AND id = $2`, [
            req.userId,
            id,
            tags,
          ])
        ).rowCount
      )
        return false;
      if (tags) await tripTagsChanged(c, req.userId, id, tags);
      if (b.categoryId !== undefined) {
        if (!(await recategorise(c, req.userId, id, b.categoryId as string))) return false;
        await recompute(c, req.userId, today(), { type: 'transaction', detail: { recategorised: id } });
      }
      return true;
    });
    return ok ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
