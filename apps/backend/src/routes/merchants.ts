import type { FastifyInstance } from 'fastify';
import { Merchants, type ContractTypes } from '@patpfm/api-contract';
import { config } from '../config.js';
import { afterTransactions } from '../queue.js';
import { recompute } from '../recompute.js';
import {
  CADENCES,
  settleByReference,
  upsertCommitments,
  type CommitmentInput,
  type CommitmentKind,
} from '../commitments.js';
import { today } from '../dates.js';
import { pool, tx, type Client } from '../db.js';
import { applyExternalCategory, type IncomingTransaction, ingest } from '../ledger.js';
import {
  categoryByCode,
  cleanMerchant,
  MERCHANT_COLS,
  merchantOut,
  text,
  TOPICS,
  upsertMerchant,
  type MerchantRecord,
} from '../merchants.js';
import { merchantOverview } from '../merchantpage.js';
import { UNKNOWN_MERCHANT, categoryLabel, categoryIcon } from '../reference.js';
import { isUuid, isDay } from '../values.js';

export async function merchantRoutes(api: FastifyInstance) {
  const adminOnly = (req: { role: string }) => req.role === 'administrator';
  const DENIED = { error: 'Merchant data is shared by all users; only an administrator can change it' };

  /** The directory, with what you spent at each merchant. Merchants you never paid come last. */
  api.get('/api/merchants', async (req) => {
    const q = String((req.query as { q?: string }).q ?? '').trim();
    const args: unknown[] = [req.userId, UNKNOWN_MERCHANT];
    if (q) args.push(`%${q.replace(/[%_\\]/g, '\\$&')}%`);
    return (
      await pool.query(
        `SELECT ${MERCHANT_COLS}, coalesce(u.n, 0)::int AS transactions, coalesce(u.spent, 0)::bigint AS spent, u.latest
       FROM merchant m LEFT JOIN (SELECT merchant_id, count(*) AS n, sum(-amount) FILTER (WHERE amount < 0) AS spent, max(booking_date) AS latest
                                  FROM transaction WHERE user_id = $1 GROUP BY 1) u ON u.merchant_id = m.id
       WHERE m.id <> $2 ${q ? 'AND m.display_name ILIKE $3' : ''} ORDER BY coalesce(u.n, 0) DESC, m.display_name LIMIT 300`,
        args,
      )
    ).rows.map(merchantOut);
  });

  api.get('/api/merchants/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const m = isUuid(id)
      ? (await pool.query(`SELECT ${MERCHANT_COLS} FROM merchant m WHERE m.id = $1`, [id])).rows[0]
      : null;
    if (!m) return reply.code(404).send({ error: 'Not found' });
    const descriptors = (
      await pool.query(`SELECT value FROM merchant_alias WHERE merchant_id = $1 AND kind = 'descriptor' ORDER BY 1`, [
        id,
      ])
    ).rows.map((r) => r.value);
    return { ...merchantOut(m), descriptors, editable: adminOnly(req) && id !== UNKNOWN_MERCHANT };
  });

  /** One merchant as the user knows it: what they paid there, per month, its recurring payments, the latest payments. */
  const web = api.withTypeProvider<ContractTypes>();
  web.get('/api/merchants/:id/overview', { schema: Merchants.overview.schema }, async (req, reply) => {
    const page = isUuid(req.params.id) ? await merchantOverview(pool, req.userId, today(), req.params.id) : null;
    return page ?? reply.code(404).send({ error: 'Not found' });
  });

  const write = async (rec: MerchantRecord, reply: any) => {
    const clean = cleanMerchant(rec);
    if (typeof clean === 'string') return reply.code(400).send({ error: clean });
    const out = await tx((c) => upsertMerchant(c, clean, recompute));
    return typeof out === 'string' ? reply.code(400).send({ error: out }) : out;
  };
  api.post('/api/merchants', async (req, reply) =>
    adminOnly(req) ? write({ ...(req.body as object), merchantId: undefined }, reply) : reply.code(403).send(DENIED),
  );
  api.patch('/api/merchants/:id', async (req, reply) =>
    adminOnly(req)
      ? write({ ...(req.body as object), merchantId: (req.params as { id: string }).id }, reply)
      : reply.code(403).send(DENIED),
  );

  // ───────────── Feeds: the same records as the Kafka topics, entered by hand or posted ─────────────

  const records = (body: unknown) => {
    const r = (body as { records?: unknown } | null)?.records;
    return Array.isArray(r) && r.length >= 1 && r.length <= 5000 ? (r as Record<string, unknown>[]) : null;
  };
  const NEED_RECORDS = { error: 'Send {"records": [...]} with 1 to 5000 records' };
  type Outcome = { index: number; error: string };

  api.get('/api/feeds', async (req) => ({
    topics: TOPICS,
    merchantsAllowed: adminOnly(req),
    accounts: (
      await pool.query(
        `SELECT external_ref AS ref, name FROM account WHERE user_id = $1 AND status = 'active' ORDER BY created_at`,
        [req.userId],
      )
    ).rows,
  }));

  /** Category records. A category for a transaction that has not arrived yet waits for it (30 days). */
  const applyCategories = async (c: Client, userId: string, recs: Record<string, unknown>[], offset = 0) => {
    const res = { received: recs.length, applied: 0, kept: 0, waiting: 0, rejected: [] as Outcome[] };
    for (const [i, r] of recs.entries()) {
      const bad = (error: string) => res.rejected.push({ index: offset + i, error });
      if (!r || typeof r.transactionId !== 'string' || !r.transactionId.trim()) {
        bad('transactionId is required');
        continue;
      }
      const cat = categoryByCode(r.scheme, r.code);
      if (!cat) {
        bad(`unknown category: scheme ${String(r.scheme ?? 'pfm')}, code ${String(r.code)}`);
        continue;
      }
      const confidence = r.confidence === undefined || r.confidence === null ? null : Number(r.confidence);
      if (confidence !== null && !(confidence >= 0 && confidence <= 1)) {
        bad('confidence must be between 0 and 1');
        continue;
      }
      const decidedAt =
        typeof r.decidedAt === 'string' && !Number.isNaN(Date.parse(r.decidedAt)) ? new Date(r.decidedAt) : new Date();
      const key = (
        await c.query(`SELECT transaction_id FROM transaction_key WHERE user_id = $1 AND external_id = $2 LIMIT 1`, [
          userId,
          r.transactionId,
        ])
      ).rows[0];
      if (!key) {
        await c.query(
          `INSERT INTO pending_category (source, external_id, scheme, code, confidence, source_system, decided_at, expires_at)
           VALUES ($1, $2, 'pfm', $3, $4, $5, $6, now() + interval '30 days')
           ON CONFLICT (source, external_id) DO UPDATE SET code = EXCLUDED.code, confidence = EXCLUDED.confidence, source_system = EXCLUDED.source_system,
             decided_at = EXCLUDED.decided_at, expires_at = EXCLUDED.expires_at WHERE pending_category.decided_at <= EXCLUDED.decided_at`,
          [`feed:${userId}`, r.transactionId, cat.path, confidence, text(r.sourceSystem, 80), decidedAt],
        );
        res.waiting++;
        continue;
      }
      const how = await applyExternalCategory(c, userId, key.transaction_id, cat.id, confidence);
      if (how === 'applied') res.applied++;
      else res.kept++;
    }
    return res;
  };

  api.post('/api/feeds/categories', async (req, reply) => {
    const recs = records(req.body);
    if (!recs) return reply.code(400).send(NEED_RECORDS);
    return tx(async (c) => {
      const res = await applyCategories(c, req.userId, recs);
      if (res.applied)
        await recompute(c, req.userId, today(), {
          type: 'settings',
          detail: { recategorised: res.applied, feed: true },
        });
      return { topic: TOPICS.categories, ...res };
    });
  });

  api.post('/api/feeds/transactions', async (req, reply) => {
    const recs = records(req.body);
    if (!recs) return reply.code(400).send(NEED_RECORDS);
    const historical = (req.body as { backfill?: unknown }).backfill === true;
    const items: IncomingTransaction[] = [],
      inline: Record<string, unknown>[] = [],
      rejected: Outcome[] = [];
    const refs: [CommitmentKind, string, string][] = [];
    for (const [index, r] of recs.entries()) {
      const bad = (error: string) => rejected.push({ index, error });
      const status = String(r?.status ?? 'BOOKED').toUpperCase();
      if (!r || typeof r.transactionId !== 'string' || !r.transactionId.trim() || r.transactionId.length > 120)
        bad('transactionId is required (120 characters at most)');
      else if (String(r.operation ?? 'UPSERT').toUpperCase() !== 'UPSERT')
        bad('only operation UPSERT is supported here');
      else if (typeof r.accountRef !== 'string' || !/^[\w .:-]{1,64}$/.test(r.accountRef))
        bad('accountRef is required');
      else if (!Number.isInteger(r.amount) || r.amount === 0 || Math.abs(r.amount as number) > 1e11)
        bad('amount must be whole cents, negative for a payment');
      else if (!isDay(r.bookingDate)) bad('bookingDate must be YYYY-MM-DD');
      else if (status !== 'BOOKED' && status !== 'PENDING') bad('status must be BOOKED or PENDING');
      else if (r.currency !== undefined && !/^[A-Z]{3}$/.test(String(r.currency)))
        bad('currency must be a three-letter code');
      else if (typeof r.description !== 'string' || r.description.length > 500)
        bad('description is required (500 characters at most)');
      else {
        items.push({
          externalId: r.transactionId.trim(),
          accountRef: r.accountRef,
          bookingDate: r.bookingDate as string,
          amount: r.amount as number,
          currency: r.currency as string | undefined,
          description: r.description,
          counterpartyName: text(r.counterpartyName, 140),
          counterpartyAccount: text(r.counterpartyAccount, 64),
          status: status === 'PENDING' ? 'pending' : 'booked',
        });
        if (r.category && typeof r.category === 'object')
          inline.push({ ...(r.category as object), transactionId: r.transactionId.trim() });
        if (typeof r.directDebitId === 'string' && r.directDebitId)
          refs.push(['direct_debit', r.directDebitId, r.transactionId.trim()]);
        if (typeof r.paymentOrderId === 'string' && r.paymentOrderId)
          refs.push(['payment_order', r.paymentOrderId, r.transactionId.trim()]);
      }
    }
    return tx(async (c) => {
      const result = await ingest(c, req.userId, items, { source: 'feed', historical });
      // Categories that came with the record, and ones that arrived before their transaction.
      const waiting = (
        await c.query(
          `DELETE FROM pending_category WHERE source = $1 AND external_id = ANY($2::text[]) RETURNING external_id AS "transactionId", code, confidence`,
          [`feed:${req.userId}`, items.map((i) => i.externalId)],
        )
      ).rows;
      const categories = await applyCategories(c, req.userId, [...waiting, ...inline]);
      // Bookings that name their direct debit or payment order settle it; the rest is matched in recompute.
      for (const [kind, id, txId] of refs) await settleByReference(c, req.userId, kind, id, txId);
      const after = await afterTransactions(
        c,
        req.userId,
        today(),
        result.inserted + result.booked,
        { historical, delayMs: config.recomputeDelayMs },
        recompute,
      );
      return {
        topic: TOPICS.transactions,
        ...result,
        received: recs.length,
        rejected,
        categoriesApplied: categories.applied,
        freeToSpend: after.freeToSpend,
        pending: after.pending,
      };
    });
  });

  /** Announced direct debits and scheduled payment orders: known before they are booked. */
  const commitmentFeed = (path: 'direct-debits' | 'payment-orders', kind: CommitmentKind) =>
    api.post(`/api/feeds/${path}`, async (req, reply) => {
      const recs = records(req.body);
      if (!recs) return reply.code(400).send(NEED_RECORDS);
      const idField = kind === 'direct_debit' ? 'directDebitId' : 'orderId',
        dateField = kind === 'direct_debit' ? 'collectionDate' : 'executionDate';
      const nameField = kind === 'direct_debit' ? 'creditorName' : 'counterpartyName';
      const items: CommitmentInput[] = [],
        rejected: Outcome[] = [];
      for (const [index, r] of recs.entries()) {
        const bad = (error: string) => rejected.push({ index, error });
        const op = String(r?.operation ?? 'UPSERT').toUpperCase(),
          frequency = String(r?.frequency ?? 'once').toLowerCase();
        const id = text(r?.[idField], 120),
          cancel = op === 'CANCEL';
        if (!id) bad(`${idField} is required (120 characters at most)`);
        else if (op !== 'UPSERT' && !cancel) bad('operation must be UPSERT or CANCEL');
        else if (cancel)
          items.push({
            kind,
            externalId: id,
            accountRef: '',
            counterpartyName: '',
            amount: 0,
            dueDate: today(),
            cancel: true,
          });
        else if (typeof r.accountRef !== 'string' || !/^[\w .:-]{1,64}$/.test(r.accountRef))
          bad('accountRef is required');
        else if (!text(r[nameField], 140)) bad(`${nameField} is required`);
        else if (!Number.isInteger(r.amount) || r.amount === 0 || Math.abs(r.amount as number) > 1e11)
          bad('amount must be whole cents');
        else if (!isDay(r[dateField])) bad(`${dateField} must be YYYY-MM-DD`);
        else if (r.currency !== undefined && !/^[A-Z]{3}$/.test(String(r.currency)))
          bad('currency must be a three-letter code');
        else if (kind === 'payment_order' && frequency !== 'once' && !(CADENCES as string[]).includes(frequency))
          bad(`frequency must be once, ${CADENCES.join(', ')}`);
        else if (r.endDate !== undefined && r.endDate !== null && !isDay(r.endDate)) bad('endDate must be YYYY-MM-DD');
        else
          items.push({
            kind,
            externalId: id,
            accountRef: r.accountRef,
            counterpartyName: text(r[nameField], 140)!,
            counterpartyAccount: text(r.counterpartyAccount, 64),
            creditorId: text(r.creditorId, 64),
            mandateId: text(r.mandateId, 64),
            description: text(r.description ?? r.invoiceRef, 500),
            amount: Math.abs(r.amount as number),
            currency: r.currency as string | undefined,
            dueDate: r[dateField] as string,
            cadence:
              kind === 'payment_order' && frequency !== 'once' ? (frequency as CommitmentInput['cadence']) : null,
            endDate: (r.endDate as string | null) ?? null,
          });
      }
      return tx(async (c) => {
        const result = await upsertCommitments(c, req.userId, items);
        const fts = await recompute(c, req.userId, today(), {
          type: 'settings',
          detail: { feed: path, changed: result.added + result.updated + result.cancelled },
        });
        return { topic: TOPICS[path], ...result, received: recs.length, rejected, freeToSpend: fts.amount };
      });
    });
  commitmentFeed('direct-debits', 'direct_debit');
  commitmentFeed('payment-orders', 'payment_order');

  /** What is announced or scheduled, and what it replaced or was settled by. */
  api.get('/api/commitments', async (req) =>
    (
      await pool.query(
        `SELECT k.id, k.kind, k.external_id AS "externalId", k.counterparty_name AS name, k.description, k.amount, k.due_date AS date, k.cadence, k.end_date AS "endDate", k.status,
              a.name AS account, k.category_id AS "categoryId", m.logo_url AS logo, k.replaces_amount AS "replacesAmount", k.replaces_date AS "replacesDate",
              (SELECT count(*)::int FROM commitment_settlement s WHERE s.commitment_id = k.id) AS settled,
              (SELECT s.transaction_id FROM commitment_settlement s WHERE s.commitment_id = k.id ORDER BY s.booking_date DESC LIMIT 1) AS "lastTransactionId"
       FROM payment_commitment k JOIN account a ON a.id = k.account_id LEFT JOIN merchant m ON m.id = k.merchant_id
       WHERE k.user_id = $1 AND (k.status = 'open' OR k.updated_at > now() - interval '45 days') ORDER BY (k.status = 'open') DESC, k.due_date`,
        [req.userId],
      )
    ).rows.map((r) => ({
      ...r,
      category: r.categoryId ? categoryLabel(r.categoryId) : null,
      icon: r.categoryId ? categoryIcon(r.categoryId) : '📄',
    })),
  );
  api.delete('/api/commitments/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const n = isUuid(id)
      ? await tx(async (c) => {
          const r = await c.query(
            `UPDATE payment_commitment SET status = 'cancelled', updated_at = now() WHERE id = $1 AND user_id = $2 AND status = 'open'`,
            [id, req.userId],
          );
          if (r.rowCount)
            await recompute(c, req.userId, today(), { type: 'settings', detail: { commitment: id, cancelled: true } });
          return r.rowCount;
        })
      : 0;
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  api.post('/api/feeds/merchants', async (req, reply) => {
    if (!adminOnly(req)) return reply.code(403).send(DENIED);
    const recs = records(req.body);
    if (!recs) return reply.code(400).send(NEED_RECORDS);
    return tx(async (c) => {
      const res = {
        topic: TOPICS.merchants,
        received: recs.length,
        created: 0,
        updated: 0,
        matched: 0,
        rejected: [] as Outcome[],
      };
      for (const [index, r] of recs.entries()) {
        const clean = cleanMerchant({ ...r, merchantId: undefined });
        const out = typeof clean === 'string' ? clean : await upsertMerchant(c, clean, recompute);
        if (typeof out === 'string') {
          res.rejected.push({ index, error: out });
          continue;
        }
        if (out.created) res.created++;
        else res.updated++;
        res.matched += out.matched;
      }
      return res;
    });
  });
}
