import { Transactions, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { accountExtras } from '../admin.js';
import { dueDates } from '../commitments.js';
import { CONNECTION_COLUMNS, withConnection } from '../connections.js';
import { addDays, today, whyNoBanking, type Day } from '../dates.js';
import { pool, tx, txAnswer, type Client } from '../db.js';
import { applyChange, projectSeries } from '../forecast.js';
import { looksLikeInsurance } from '../insurance.js';
import { ingest, type IncomingTransaction } from '../ledger.js';
import { loanChanges, loansOf, looksLikeLoan } from '../loans.js';
import { DetailsError, readDetails, saveDetails, warnEndingPatterns, type PatternDetails } from '../patterns.js';
import { insuranceChanges, looksLikeMortgage, mortgageChangesFor, productFor } from '../products.js';
import { PartsError, partsOf, readParts, setParts, type Part } from '../parts.js';
import { afterTransactions } from '../queue.js';
import { keepReceipt, readPicture, ReceiptError, receiptOf, removeReceipt } from '../receipts.js';
import { recompute } from '../recompute.js';
import { SEEN_TWICE_SQL, SERIES_NAME, givenName, nominalFor, type DayRule } from '../recurring.js';
import { categoryById, categoryIcon, categoryLabel } from '../reference.js';
import { isUuid, isDay } from '../values.js';

/** Transactions, recurring patterns and accounts. */
export async function transactionRoutes(api: FastifyInstance) {
  const web = api.withTypeProvider<ContractTypes>();
  api.get('/api/transactions', async (req) => {
    const q = req.query as Record<string, string>;
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
    const offset = Math.max(0, Number(q.offset) || 0);
    const where = ['t.user_id = $1'];
    const args: unknown[] = [req.userId];
    if (q.q) {
      args.push(`%${q.q.replace(/[%_\\]/g, '\\$&')}%`);
      where.push(
        `(t.description ILIKE $${args.length} OR m.display_name ILIKE $${args.length} OR t.counterparty_name ILIKE $${args.length})`,
      );
    }
    if (isUuid(q.category)) {
      args.push(q.category);
      where.push(`k.path <@ (SELECT path FROM category WHERE id = $${args.length})`);
    }
    if (isUuid(q.merchant)) {
      args.push(q.merchant);
      where.push(`t.merchant_id = $${args.length}`);
    }
    if (isUuid(q.account)) {
      args.push(q.account);
      where.push(`t.account_id = $${args.length}`);
    }
    if (q.accounts) {
      args.push(String(q.accounts).split(',').filter(isUuid));
      where.push(`t.account_id = ANY($${args.length}::uuid[])`);
    }
    if (q.tag) {
      args.push(q.tag.toLowerCase());
      where.push(`$${args.length} = ANY(t.tags)`);
    }
    if (q.direction === 'in' || q.direction === 'out')
      where.push(`t.amount ${q.direction === 'in' ? '>' : '<'} 0 AND k.kind <> 'transfer'`);
    if (isUuid(q.series)) {
      args.push(q.series);
      where.push(`t.recurring_series_id = $${args.length}`);
    }
    if (isDay(q.from)) {
      args.push(q.from);
      where.push(`t.booking_date >= $${args.length}`);
    }
    if (isDay(q.to)) {
      args.push(q.to);
      where.push(`t.booking_date <= $${args.length}`);
    }
    const sql = `FROM transaction t JOIN merchant m ON m.id = t.merchant_id JOIN category k ON k.id = t.category_id
                 JOIN account a ON a.id = t.account_id WHERE ${where.join(' AND ')}`;
    const total = (await pool.query(`SELECT count(*)::int AS n ${sql}`, args)).rows[0].n;
    const rows = (
      await pool.query(
        `SELECT t.id, t.booking_date AS date, t.amount, t.description, t.counterparty_name AS counterparty, m.display_name AS merchant,
              t.category_id AS "categoryId", t.category_source AS "categorySource", a.name AS account, t.tags, t.merchant_id AS "merchantId", m.logo_url AS logo,
              t.recurring_series_id IS NOT NULL AS recurring, t.is_internal_transfer AS internal, t.shared_out AS "sharedOut", t.split_out AS "splitOut",
              EXISTS (SELECT 1 FROM transaction_receipt r WHERE r.user_id = t.user_id AND r.transaction_id = t.id) AS "hasReceipt",
              (SELECT p.kind FROM financial_product p WHERE p.series_id = t.recurring_series_id AND p.status = 'active') AS product,
              (SELECT s.purpose FROM recurring_series s WHERE s.id = t.recurring_series_id) AS purpose
       ${sql} ORDER BY t.booking_date DESC, t.created_at DESC, t.id LIMIT ${limit} OFFSET ${offset}`,
        args,
      )
    ).rows;
    return {
      total,
      items: rows.map((r) => ({ ...r, category: categoryLabel(r.categoryId), icon: categoryIcon(r.categoryId) })),
    };
  });

  api.get('/api/recurring', async (req) =>
    (
      await pool.query(
        `SELECT s.id, ${SERIES_NAME} AS name, s.type, s.direction, s.cadence, s.amount_expected AS amount, s.amount_min AS min, s.amount_max AS max,
              s.next_expected AS "nextExpected", s.last_seen AS "lastSeen", s.occurrences, s.confidence, s.status,
              ${SEEN_TWICE_SQL} AS "seenTwice", s.confirmed_by_user AS confirmed, s.manual, s.category_id AS "categoryId", a.name AS account, s.purpose, s.end_date AS "endDate", s.end_source AS "endSource",
              (SELECT json_build_object('kind', k.kind, 'origin', k.origin, 'status', CASE WHEN k.paused_at IS NOT NULL AND k.status = 'open' THEN 'paused' ELSE k.status END, 'amount', abs(k.amount), 'nextDate', k.due_date, 'endDate', k.end_date, 'cadence', k.cadence, 'counterparty', k.counterparty_name,
                'fromAccount', (SELECT coalesce(nullif(fa.brand_name, ''), fa.name) FROM account fa WHERE fa.id = k.account_id),
                'toAccount', (SELECT coalesce(nullif(ta.brand_name, ''), ta.name) FROM account ta WHERE ta.id = k.to_account_id)) FROM payment_commitment k WHERE k.id = s.commitment_id) AS "bankOrder",
              (SELECT p.kind FROM financial_product p WHERE p.series_id = s.id AND p.status = 'active') AS product,
              (SELECT p.kind FROM financial_product p WHERE p.series_id = s.id AND p.status = 'dismissed') AS "dismissedKind"
       FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id
       WHERE s.user_id = $1 AND a.in_free_to_spend ORDER BY (s.status = 'active') DESC, s.direction, s.amount_expected DESC`,
        [req.userId],
      )
    ).rows.map(({ dismissedKind, ...r }) => ({
      ...r,
      name: givenName(r.name),
      category: categoryLabel(r.categoryId),
      icon: categoryIcon(r.categoryId),
      // An insurance premium: the user said so, or it looks like one and they did not say it is not.
      insurance: r.product === 'insurance' || (!r.product && !dismissedKind && looksLikeInsurance(r)),
      // A debt paid off from outside, the same way; not when it is an insurance premium or a mortgage.
      loan:
        r.product === 'loan' ||
        (!r.product && !dismissedKind && looksLikeLoan(r) && !looksLikeInsurance(r) && !looksLikeMortgage(r)),
    })),
  );

  /** The debts paid off from outside, together: what is still to repay, the repayments a month and when the last one is paid. */
  api.get('/api/loans', async (req) => {
    const items = await loansOf(pool, req.userId);
    const monthly = (v: { payment: number; cadence: string }) =>
      Math.round(
        (v.payment *
          ({ weekly: 52, four_weekly: 13, monthly: 12, quarterly: 4, half_yearly: 2, yearly: 1 }[v.cadence] ?? 12)) /
          12,
      );
    const last = items
      .map((l) => l.view.lastPayment)
      .filter((d): d is Day => !!d)
      .sort();
    return {
      items: items.map((l) => ({
        seriesId: l.id,
        name: l.name,
        purpose: l.purpose,
        kind: l.view.kind,
        balance: l.view.balance,
        payment: l.view.payment,
        perMonth: monthly(l.view),
        ratePct: l.view.ratePct,
        lastPayment: l.view.lastPayment,
        lastSource: l.view.lastSource,
        paymentsLeft: l.view.paymentsLeft,
        limit: l.view.limit,
      })),
      balance: items.reduce((x, l) => x + l.view.balance, 0),
      perMonth: items.reduce((x, l) => x + monthly(l.view), 0),
      interestLeft: items.reduce((x, l) => x + (l.view.interestLeft ?? 0), 0),
      // Debt-free on the last of the last payments, if every loan has one.
      debtFree: items.length && last.length === items.length ? last[last.length - 1] : null,
    };
  });

  /** One pattern with how its next payment is predicted and the transactions that led to it. */
  api.get('/api/recurring/:id/prediction', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
    const s = (
      await pool.query(
        `SELECT s.id, ${SERIES_NAME} AS name, s.type, s.direction, s.cadence, s.amount_expected AS amount, s.amount_min AS min, s.amount_max AS max,
              s.next_expected AS "nextExpected", s.next_nominal AS "nextNominal", s.day_of_month AS "dayOfMonth", s.day_rule AS "dayRule",
              s.last_seen AS "lastSeen", s.occurrences, s.confidence, s.status, ${SEEN_TWICE_SQL} AS "seenTwice", s.confirmed_by_user AS confirmed, s.manual, s.category_id AS "categoryId", a.name AS account, s.purpose, s.end_date AS "endDate", s.end_source AS "endSource",
              (SELECT json_build_object('kind', k.kind, 'origin', k.origin, 'status', CASE WHEN k.paused_at IS NOT NULL AND k.status = 'open' THEN 'paused' ELSE k.status END, 'amount', abs(k.amount), 'nextDate', k.due_date, 'endDate', k.end_date, 'cadence', k.cadence, 'counterparty', k.counterparty_name,
                'fromAccount', (SELECT coalesce(nullif(fa.brand_name, ''), fa.name) FROM account fa WHERE fa.id = k.account_id),
                'toAccount', (SELECT coalesce(nullif(ta.brand_name, ''), ta.name) FROM account ta WHERE ta.id = k.to_account_id)) FROM payment_commitment k WHERE k.id = s.commitment_id) AS "bankOrder"
       FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id WHERE s.user_id = $1 AND s.id = $2`,
        [req.userId, id],
      )
    ).rows[0];
    if (!s) return reply.code(404).send({ error: 'Not found' });
    const t = today();
    const rule = s.dayRule as DayRule;
    const rows = (
      await pool.query(
        `SELECT id, booking_date AS date, amount, description FROM transaction WHERE user_id = $1 AND recurring_series_id = $2 AND status = 'booked' ORDER BY booking_date DESC, created_at DESC LIMIT 24`,
        [req.userId, id],
      )
    ).rows;
    // The amount comes from the last three for short rhythms, from the last one for long ones.
    const forAmount = ['weekly', 'four_weekly', 'monthly'].includes(s.cadence) ? 3 : 1;
    const transactions = rows.map((r, i) => {
      const nominal = s.dayOfMonth ? nominalFor(r.date, s.dayOfMonth, rule) : null;
      return {
        ...r,
        nominal,
        moved: !!nominal && nominal !== r.date,
        why: nominal && nominal !== r.date ? whyNoBanking(nominal) : null,
        offDay: !!s.dayOfMonth && !nominal,
        usedForAmount: !s.manual && i < forAmount,
      };
    });
    const as = (req.query as { as?: string }).as;
    const product = await productFor(
      pool,
      req.userId,
      s,
      t,
      as === 'mortgage' || as === 'investment' || as === 'insurance' ? as : null,
    );
    const change =
      product.product?.kind === 'mortgage' && s.nextExpected
        ? await mortgageChangesFor(
            pool,
            req.userId,
            s.id,
            product.product.facts,
            s.amount,
            s.nextExpected,
            t,
            product.product.simulation,
          )
        : product.product?.kind === 'insurance'
          ? insuranceChanges(product.product.facts)
          : product.product?.kind === 'loan'
            ? (await loanChanges(pool, req.userId)).get(s.id)
            : undefined;
    // A payment order at the bank comes before the detection: its own dates and amount.
    const order = s.bankOrder?.kind === 'payment_order' ? s.bankOrder : null;
    const upcoming = order
      ? order.status === 'open' && order.cadence
        ? dueDates(order.nextDate, order.cadence, order.endDate, addDays(t, 400))
            .slice(0, 4)
            .map((d) => ({
              date: d,
              nominal: null,
              why: null,
              amount: s.direction === 'in' ? order.amount : -order.amount,
              overdue: d < t,
              note: null,
            }))
        : []
      : s.status === 'active' && s.nextExpected
        ? applyChange(
            projectSeries(
              {
                id: s.id,
                accountId: '',
                cadence: s.cadence,
                direction: s.direction,
                amountExpected: s.amount,
                amountMin: s.min,
                amountMax: s.max,
                nextExpected: s.nextExpected,
                confidence: s.confidence,
                dayRule: rule,
                nextNominal: s.nextNominal,
              },
              t,
              9999,
              400,
            ).slice(0, 4),
            change,
          )
            .filter((i) => !s.endDate || i.date <= s.endDate)
            .map((i) => ({
              date: i.date,
              nominal: i.nominal ?? null,
              why: i.nominal ? whyNoBanking(i.nominal) : null,
              amount: i.amount,
              overdue: i.date < t,
              note: i.note ?? null,
            }))
        : [];
    // The days the payment changes further ahead (a fixed rate ending, savings paying off the loan), with the amount before and after.
    // The small monthly steps of a linear mortgage are not listed, but the next change starts from them.
    let before = s.amount;
    const changes: {
      from: string;
      kind: string;
      before: number;
      amount: number;
      note: string;
      /** What pays it off, where the app knows: the note is written in the user's language, so nothing can be read from it. */
      paidBy?: 'savings' | 'loan';
    }[] = [];
    for (const c of change ?? []) {
      if (c.kind !== 'step')
        changes.push({ from: c.from, kind: c.kind, before, amount: c.amount, note: c.note, paidBy: c.paidBy });
      before = c.amount;
    }
    // A transfer between your own accounts: the pattern of the same money on the other account.
    const otherSide =
      (
        await pool.query(
          `SELECT o.id, coalesce(nullif(a.brand_name, ''), a.name) AS account, o.direction FROM recurring_series me
         JOIN recurring_series o ON o.user_id = me.user_id AND o.id <> me.id AND o.account_id <> me.account_id AND o.direction <> me.direction AND o.status = 'active'
         JOIN account a ON a.id = o.account_id
       WHERE me.user_id = $1 AND me.id = $2
         AND ((me.commitment_id IS NOT NULL AND o.commitment_id = me.commitment_id)
              OR (me.type = 'transfer' AND o.type = 'transfer' AND o.cadence = me.cadence AND abs(o.amount_expected) = abs(me.amount_expected)))
       ORDER BY (o.commitment_id IS NOT DISTINCT FROM me.commitment_id) DESC LIMIT 1`,
          [req.userId, id],
        )
      ).rows[0] ?? null;
    return {
      ...s,
      name: givenName(s.name),
      category: categoryLabel(s.categoryId),
      categoryPath: categoryById(s.categoryId)?.path ?? null,
      icon: categoryIcon(s.categoryId),
      today: t,
      amountFrom: forAmount,
      transactions,
      upcoming,
      changes,
      otherSide,
      ...product,
    };
  });

  api.patch('/api/recurring/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as Record<string, unknown>;
    const status = b.status as string | undefined;
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
    if (status === undefined && b.purpose === undefined && b.endDate === undefined)
      return reply.code(400).send({ error: 'Send status, purpose and/or endDate' });
    if (status !== undefined && !['active', 'rejected', 'paused'].includes(status))
      return reply.code(400).send({ error: 'status must be active, paused or rejected', field: 'status' });
    if (b.endDate !== undefined && isUuid(id)) {
      // The last payment of a payment order is the order's: it is changed where the order is.
      const o = (
        await pool.query(
          `SELECT k.origin FROM recurring_series s JOIN payment_commitment k ON k.id = s.commitment_id AND k.kind = 'payment_order' WHERE s.user_id = $1 AND s.id = $2`,
          [req.userId, id],
        )
      ).rows[0];
      if (o)
        return reply.code(409).send({
          error:
            o.origin === 'app'
              ? 'The last payment comes from your scheduled payment: change it under Pay, Scheduled'
              : 'The last payment comes from the payment order at your bank: change it there',
          field: 'endDate',
        });
    }
    let details: PatternDetails;
    try {
      details = readDetails(b, today());
    } catch (e) {
      if (e instanceof DetailsError) return reply.code(400).send({ error: e.message, field: e.field });
      throw e;
    }
    const n = await tx(async (c) => {
      const r = await c.query(`SELECT 1 FROM recurring_series WHERE user_id = $1 AND id = $2`, [req.userId, id]);
      if (!r.rowCount) return 0;
      if (status)
        await c.query(
          `UPDATE recurring_series SET status = $3, confirmed_by_user = ($3 = 'active'), updated_at = now() WHERE user_id = $1 AND id = $2`,
          [req.userId, id, status],
        );
      await saveDetails(c, req.userId, id, details);
      await recompute(c, req.userId, today(), {
        type: 'settings',
        detail: { series: id, ...(status ? { status } : {}), ...details },
      });
      if (details.endDate !== undefined) await warnEndingPatterns(c, req.userId, today());
      return 1;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  /** Divides a payment over categories; an own category for a part of a cash withdrawal, for example. */
  web.put('/api/transactions/:id/parts', { schema: Transactions.setParts.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      const x = await payment(c, req.userId, req.params.id);
      if (!x) return reply.code(404).send({ error: 'Not found' });
      if (x.amount >= 0 || x.internal)
        return reply.code(409).send({ error: 'Only a payment you made can be divided over categories' });
      let parts: Part[];
      try {
        parts = readParts(req.body.parts, -x.amount - x.shared, x.categoryId);
      } catch (e) {
        if (e instanceof PartsError) return reply.code(400).send({ error: e.message, field: e.field });
        throw e;
      }
      await setParts(c, req.userId, x, parts);
      await recompute(c, req.userId, today(), { type: 'transaction', detail: { divided: x.id, parts: parts.length } });
      return reply.send({
        parts: await partsOf(c, req.userId, x.id),
        rest: -x.amount - x.shared - parts.reduce((a, p) => a + p.amount, 0),
      });
    }),
  );
  web.delete('/api/transactions/:id/parts', { schema: Transactions.removeParts.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      const x = await payment(c, req.userId, req.params.id);
      if (!x) return reply.code(404).send({ error: 'Not found' });
      if (x.parts > 0) {
        await setParts(c, req.userId, x, []);
        await recompute(c, req.userId, today(), { type: 'transaction', detail: { divided: x.id, parts: 0 } });
      }
      return reply.send({ parts: [], rest: -x.amount - x.shared });
    }),
  );

  /** The photo of the receipt with a transaction: read, keep (in place of the one there was) and remove. */
  web.get('/api/transactions/:id/receipt', { schema: Transactions.receipt.schema }, async (req, reply) => {
    const r = isUuid(req.params.id) ? await receiptOf(pool, req.userId, req.params.id) : null;
    return r ?? reply.code(404).send({ error: 'No receipt with this transaction' });
  });
  web.put('/api/transactions/:id/receipt', { schema: Transactions.setReceipt.schema }, async (req, reply) => {
    const { id } = req.params;
    let picture: ReturnType<typeof readPicture>;
    try {
      picture = readPicture(req.body.image);
    } catch (e) {
      if (e instanceof ReceiptError) return reply.code(400).send({ error: e.message, field: 'image' });
      throw e;
    }
    if (!isUuid(id) || !(await keepReceipt(pool, req.userId, id, picture)))
      return reply.code(404).send({ error: 'Not found' });
    return (await receiptOf(pool, req.userId, id))!;
  });
  web.delete('/api/transactions/:id/receipt', { schema: Transactions.removeReceipt.schema }, async (req, reply) =>
    isUuid(req.params.id) && (await removeReceipt(pool, req.userId, req.params.id))
      ? { ok: true as const }
      : reply.code(404).send({ error: 'No receipt with this transaction' }),
  );

  /**
   * Batch entry point for your own data until the Kafka consumers exist. Safe to repeat: duplicates
   * are skipped. The transactions are stored at once; what follows from them (patterns, the outlook,
   * free to spend, nudges) is worked out a moment later, once for a burst (see queue.ts).
   */
  web.post('/api/transactions/batch', { schema: Transactions.batch.schema }, async (req) => {
    const body = req.body;
    const historical = !!body.historical;
    return tx(async (c) => {
      const result = await ingest(c, req.userId, body.transactions as IncomingTransaction[], {
        source: body.source ?? 'api',
        historical,
        createAccounts: true,
      });
      const after = await afterTransactions(
        c,
        req.userId,
        today(),
        result.inserted + result.booked,
        { historical, delayMs: config.recomputeDelayMs },
        recompute,
      );
      return { ...result, ...after };
    });
  });

  api.patch('/api/accounts/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as {
      name?: string;
      balance?: number;
      inFreeToSpend?: boolean;
      type?: string;
      status?: string;
      source?: string;
      brandName?: string;
      logoUrl?: string;
    };
    const extra = accountExtras(b);
    if ('error' in extra) return reply.code(400).send(extra);
    if (
      !isUuid(id) ||
      (b.name !== undefined && (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 80)) ||
      (b.balance !== undefined && !Number.isInteger(b.balance)) ||
      (b.inFreeToSpend !== undefined && typeof b.inFreeToSpend !== 'boolean') ||
      (b.type !== undefined && !['current', 'savings', 'credit_card', 'cash', 'other'].includes(b.type)) ||
      (b.status !== undefined && !['active', 'archived'].includes(b.status))
    )
      return reply.code(400).send({
        error:
          'name (text), balance (integer cents), inFreeToSpend (true/false), type and status (active/archived) are accepted',
      });
    const n = await tx(async (c) => {
      const r = await c.query(
        `UPDATE account SET name = coalesce($3, name), balance = coalesce($4, balance), in_free_to_spend = coalesce($5, in_free_to_spend), type = coalesce($6, type), status = coalesce($7, status),
                source = coalesce($8, source), brand_name = CASE WHEN $9 THEN $10 ELSE brand_name END, logo_url = CASE WHEN $11 THEN $12 ELSE logo_url END,
                consent_expires_at = CASE WHEN $8 = 'psd2' AND consent_expires_at IS NULL THEN now() + interval '180 days' ELSE consent_expires_at END,
                refreshed_at = CASE WHEN $8 = 'psd2' AND refreshed_at IS NULL THEN now() ELSE refreshed_at END,
                balance_at = CASE WHEN $4::bigint IS NULL THEN balance_at ELSE now() END, updated_at = now() WHERE user_id = $1 AND id = $2`,
        [
          req.userId,
          id,
          b.name?.trim() ?? null,
          b.balance ?? null,
          b.inFreeToSpend ?? null,
          b.type ?? null,
          b.status ?? null,
          extra.source ?? null,
          extra.brandName !== undefined,
          extra.brandName ?? null,
          extra.logoUrl !== undefined,
          extra.logoUrl ?? null,
        ],
      );
      if (r.rowCount) await recompute(c, req.userId, today(), { type: 'settings', detail: { account: id } });
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  api.get('/api/accounts', async (req) =>
    (
      await pool.query(
        `SELECT id, external_ref AS ref, name, type, currency, balance, in_free_to_spend AS "inFreeToSpend", status, source, brand_name AS "brandName", logo_url AS "logoUrl", ${CONNECTION_COLUMNS},
                              (SELECT count(*)::int FROM transaction t WHERE t.account_id = account.id) AS transactions FROM account WHERE user_id = $1 ORDER BY status, array_position(ARRAY['current','savings','credit_card','cash','other'], type), created_at`,
        [req.userId],
      )
    ).rows.map((a) => withConnection(a)),
  );
}

/** The payment a division is about, if it is this user's. */
async function payment(c: Client, userId: string, id: string) {
  if (!isUuid(id)) return null;
  const r = (
    await c.query(
      `SELECT id, booking_date::text AS date, amount::float8 AS amount, shared_out::float8 AS shared, split_out::float8 AS parts,
              category_id AS "categoryId", is_internal_transfer AS internal
       FROM transaction WHERE user_id = $1 AND id = $2`,
      [userId, id],
    )
  ).rows[0];
  return r as
    | { id: string; date: string; amount: number; shared: number; parts: number; categoryId: string; internal: boolean }
    | undefined;
}
