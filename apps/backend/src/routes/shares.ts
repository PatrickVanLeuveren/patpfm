import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { today, diffDays, addDays, type Day } from '../dates.js';
import { pool, tx } from '../db.js';
import { formatIban, checkIban } from '../payments.js';
import { categoryIcon, categoryLabel } from '../reference.js';
import { linkOf } from '../requestlinks.js';
import { markPaidBack, readSplit, setShared, SHARE_COLS, sharesOf, SplitError, WHAT, type Split } from '../shares.js';
import { isUuid, isDay } from '../values.js';

export function shareRoutes(api: FastifyInstance) {
  /** Everything owed to you: open shares (with incoming payments that could be theirs) and the ones settled lately. */
  api.get('/api/payment-requests', async (req) => {
    const t = today();
    const rows = (
      await pool.query(
        `SELECT ${SHARE_COLS}, x.id AS "transactionId", x.booking_date AS "paidOn", -x.amount AS total, x.shared_out AS "sharedOut", ${WHAT} AS what,
              x.category_id AS "categoryId", a.external_ref AS "accountRef", a.name AS account
       FROM payment_share p JOIN transaction x ON x.id = p.transaction_id AND x.user_id = p.user_id JOIN account a ON a.id = x.account_id LEFT JOIN merchant m ON m.id = x.merchant_id
       WHERE p.user_id = $1 AND (p.status = 'open' OR p.updated_at > now() - interval '60 days')
       ORDER BY p.status = 'open' DESC, p.expected_on, p.created_at`,
        [req.userId],
      )
    ).rows;
    const open = rows.filter((r) => r.status === 'open');
    const candidates = open.length
      ? (
          await pool.query(
            `SELECT t.id, t.amount, t.booking_date AS date, coalesce(t.counterparty_name, t.description) AS name FROM transaction t
       WHERE t.user_id = $1 AND t.amount > 0 AND t.status = 'booked' AND NOT t.is_internal_transfer AND t.booking_date > $2::date - 120
         AND t.amount = ANY($3::bigint[]) AND NOT EXISTS (SELECT 1 FROM payment_share s WHERE s.user_id = $1 AND s.settled_transaction_id = t.id)
       ORDER BY t.booking_date DESC`,
            [req.userId, t, open.map((r) => r.amount)],
          )
        ).rows
      : [];
    const me = (await pool.query(`SELECT display_name AS name FROM app_user WHERE id = $1`, [req.userId])).rows[0];
    const base = `${req.protocol}://${req.host}`;
    const links = new Map(await Promise.all(open.map(async (r) => [r.id, await linkOf(pool, base, r.id)] as const)));
    return {
      today: t,
      me: me?.name ?? null,
      open: open.map((r) => ({
        ...r,
        iban: r.iban ? formatIban(r.iban) : null,
        late: Math.max(0, diffDays(t, r.expectedOn)),
        icon: categoryIcon(r.categoryId),
        category: categoryLabel(r.categoryId),
        payTo: checkIban(r.accountRef).ok ? formatIban(r.accountRef) : null,
        link: links.get(r.id) ?? null,
        candidates: candidates.filter((x) => Number(x.amount) === Number(r.amount) && x.date >= r.paidOn).slice(0, 5),
      })),
      settled: rows
        .filter((r) => r.status !== 'open')
        .map((r) => ({ ...r, iban: r.iban ? formatIban(r.iban) : null, icon: categoryIcon(r.categoryId) })),
      totals: {
        open: open.reduce((a, r) => a + Number(r.amount), 0),
        people: new Set(open.map((r) => r.name.toLowerCase())).size,
        late: open.filter((r) => r.expectedOn < t).length,
      },
    };
  });

  /** Splits a payment: who pays back how much, and by when. Replaces the open shares; paid ones stay. */
  api.put('/api/transactions/:id/split', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown transaction' });
    const t = today();
    const x = (
      await pool.query(
        `SELECT id, amount::float8 AS amount, split_out::float8 AS parts, is_internal_transfer AS internal FROM transaction WHERE user_id = $1 AND id = $2`,
        [req.userId, id],
      )
    ).rows[0];
    if (!x) return reply.code(404).send({ error: 'Not found' });
    if (x.amount >= 0 || x.internal) return reply.code(409).send({ error: 'Only a payment you made can be split' });
    const settled = Number(
      (
        await pool.query(
          `SELECT coalesce(sum(amount), 0)::float8 AS v FROM payment_share WHERE user_id = $1 AND transaction_id = $2 AND status = 'paid'`,
          [req.userId, id],
        )
      ).rows[0].v,
    );
    let split: Split;
    try {
      split = readSplit(req.body, -x.amount - settled, t);
      // What was given categories of its own is the user's: others cannot pay that part back.
      if (split.shares.reduce((a, p) => a + p.amount, 0) > -x.amount - settled - x.parts)
        throw new SplitError(
          'Part of this payment is divided over categories: the shares are more than what is left. Change that first.',
          'shares',
        );
    } catch (e) {
      if (e instanceof SplitError) return reply.code(400).send({ error: e.message, field: e.field });
      throw e;
    }
    await tx(async (c) => {
      await c.query(`DELETE FROM payment_share WHERE user_id = $1 AND transaction_id = $2 AND status <> 'paid'`, [
        req.userId,
        id,
      ]);
      for (const s of split.shares)
        await c.query(
          `INSERT INTO payment_share (user_id, transaction_id, name, iban, amount, note, expected_on) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [req.userId, id, s.name, s.iban, s.amount, split.note, split.expectedOn],
        );
      await setShared(c, req.userId, id);
      await recompute(c, req.userId, t, { type: 'settings', detail: { split: id, shares: split.shares.length } });
    });
    return {
      shares: await sharesOf(pool, req.userId, id),
      own: -x.amount - settled - split.shares.reduce((a, s) => a + s.amount, 0),
    };
  });

  /** Undoes a split: the shares not paid yet go, so the whole payment is yours again. */
  api.delete('/api/transactions/:id/split', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown transaction' });
    const n = await tx(async (c) => {
      const r = await c.query(
        `DELETE FROM payment_share WHERE user_id = $1 AND transaction_id = $2 AND status <> 'paid'`,
        [req.userId, id],
      );
      if (r.rowCount) {
        await setShared(c, req.userId, id);
        await recompute(c, req.userId, today(), { type: 'settings', detail: { split: id, removed: true } });
      }
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'Nothing to remove' });
  });

  /**
   * One share: paid (optionally with the incoming payment that paid it), let go (it is your own cost
   * again), open again, or a new expected date.
   */
  api.patch('/api/payment-requests/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { status?: string; transactionId?: unknown; expectedOn?: unknown };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown payment request' });
    if (b.status !== undefined && !['paid', 'forgiven', 'open'].includes(b.status))
      return reply.code(400).send({ error: 'status must be paid, forgiven or open', field: 'status' });
    const t = today();
    if (b.expectedOn !== undefined && (!isDay(b.expectedOn) || b.expectedOn < t || b.expectedOn > addDays(t, 180)))
      return reply
        .code(400)
        .send({ error: 'Expected back by must be a date from today up to half a year ahead', field: 'expectedOn' });
    if (b.status === undefined && b.expectedOn === undefined)
      return reply.code(400).send({ error: 'Send status and/or expectedOn' });
    const s = (
      await pool.query(
        `SELECT id, transaction_id, amount::float8 AS amount, status, settled_transaction_id FROM payment_share WHERE user_id = $1 AND id = $2`,
        [req.userId, id],
      )
    ).rows[0];
    if (!s) return reply.code(404).send({ error: 'Not found' });
    let link: { id: string; date: Day } | null = null;
    if (b.status === 'paid' && b.transactionId !== undefined) {
      if (!isUuid(b.transactionId))
        return reply.code(400).send({ error: 'Unknown transaction', field: 'transactionId' });
      const r = (
        await pool.query(
          `SELECT t.id, t.booking_date AS date FROM transaction t WHERE t.user_id = $1 AND t.id = $2 AND t.amount > 0
           AND NOT EXISTS (SELECT 1 FROM payment_share p WHERE p.user_id = $1 AND p.settled_transaction_id = t.id AND p.id <> $3)`,
          [req.userId, b.transactionId, id],
        )
      ).rows[0];
      if (!r)
        return reply
          .code(409)
          .send({ error: 'That is not an incoming payment that is still free to link', field: 'transactionId' });
      link = r;
    }
    await tx(async (c) => {
      // "Not this payment": unlink it and remember, so it is not recognised again.
      if (s.settled_transaction_id && b.status && b.status !== 'paid') {
        await markPaidBack(c, req.userId, s.settled_transaction_id, false);
        await c.query(
          `UPDATE payment_share SET not_matches = array_append(not_matches, $3) WHERE user_id = $1 AND id = $2`,
          [req.userId, id, s.settled_transaction_id],
        );
      }
      if (b.status)
        await c.query(
          `UPDATE payment_share SET status = $3, settled_transaction_id = $4, settled_on = $5, updated_at = now() WHERE user_id = $1 AND id = $2`,
          [
            req.userId,
            id,
            b.status,
            b.status === 'paid' ? (link?.id ?? null) : null,
            b.status === 'paid' ? (link?.date ?? t) : null,
          ],
        );
      if (b.expectedOn)
        await c.query(`UPDATE payment_share SET expected_on = $3, updated_at = now() WHERE user_id = $1 AND id = $2`, [
          req.userId,
          id,
          b.expectedOn,
        ]);
      if (link) await markPaidBack(c, req.userId, link.id, true);
      await setShared(c, req.userId, s.transaction_id);
      await recompute(c, req.userId, t, { type: 'settings', detail: { share: id, status: b.status ?? s.status } });
    });
    return { ok: true };
  });
}
