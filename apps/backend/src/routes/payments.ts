import type { FastifyInstance } from 'fastify';
import { tooManyAttempts } from '../auth.js';
import { CADENCES } from '../commitments.js';
import { isMadeUp } from '../connections.js';
import { today as todayIs } from '../dates.js';
import { pool, tx } from '../db.js';
import {
  ownAccounts,
  listPayees,
  EXAMPLE_PAYEES,
  MAX_AMOUNT,
  readOrder,
  review,
  passwordOk,
  keepPayee,
  insertRequest,
  emulatePaymentService,
  checkIban,
  formatIban,
  verifyPayee,
  payeeColumns,
} from '../payments.js';
import { listScheduled, readSchedule, schedulePayment } from '../scheduled.js';
import { runScheduledNow } from './scheduled.js';
import { loadTransfers } from '../transfers.js';
import { recompute } from '../recompute.js';
import { isUuid } from '../values.js';
import { t } from '../i18n.js';

// ---- Routes ----------------------------------------------------------------------------------------

export async function paymentRoutes(api: FastifyInstance) {
  /** Everything the Pay page needs: the accounts to pay from and to, your payees and what was sent lately. */
  api.get('/api/payments', async (req) => {
    const accounts = await ownAccounts(pool, req.userId);
    return {
      accounts: accounts.map((a) => ({
        ...a,
        canPayFrom: a.type !== 'credit_card',
        canPayOthers: a.type !== 'credit_card' && a.type !== 'savings',
        emulated: isMadeUp(a.ref),
      })),
      payees: await listPayees(pool, req.userId),
      transfers: await loadTransfers(pool, req.userId),
      scheduled: await listScheduled(pool, req.userId),
      cadences: CADENCES,
      examples: accounts.some((a) => isMadeUp(a.ref)) ? EXAMPLE_PAYEES.map((p) => ({ ...p, hint: t(p.hint) })) : [],
      maxAmount: MAX_AMOUNT,
    };
  });

  /** Checks an order without sending it: the screen shows this before you confirm. */
  api.post('/api/payments/check', async (req, reply) => {
    const o = await readOrder(pool, req.userId, req.body);
    if ('error' in o) return reply.code(400).send(o);
    const when = readSchedule((req.body as { schedule?: unknown }).schedule, todayIs());
    if (when && 'error' in when) return reply.code(400).send(when);
    return review(pool, req.userId, o, when);
  });

  /**
   * Sends an order: a transfer request to the bank. Body: the order, plus `key` (a fresh id per order
   * from the screen, so sending twice asks once), `password` when paying someone else, `acceptName`
   * when the name check did not match and you go ahead anyway, and `savePayee` to keep them in your list.
   */
  api.post('/api/payments', async (req, reply) => {
    const b = (req.body ?? {}) as { key?: unknown; password?: unknown; acceptName?: unknown; savePayee?: unknown };
    if (!isUuid(b.key))
      return reply
        .code(400)
        .send({ error: 'Send a key for this order (a uuid), so sending it twice asks the bank once' });
    const again = (
      await pool.query(`SELECT id FROM transfer_request WHERE user_id = $1 AND client_key = $2`, [req.userId, b.key])
    ).rows[0];
    if (again)
      return {
        id: again.id,
        repeated: true,
        transfer: (await loadTransfers(pool, req.userId)).find((x) => x.id === again.id),
      };
    const planned = (
      await pool.query(`SELECT id FROM payment_commitment WHERE user_id = $1 AND client_key = $2`, [req.userId, b.key])
    ).rows[0];
    if (planned)
      return { repeated: true, scheduled: (await listScheduled(pool, req.userId)).find((x) => x.id === planned.id) };
    const o = await readOrder(pool, req.userId, req.body);
    if ('error' in o) return reply.code(400).send(o);
    const when = readSchedule((req.body as { schedule?: unknown }).schedule, todayIs());
    if (when && 'error' in when) return reply.code(400).send(when);
    const r = await review(pool, req.userId, o, when);
    if (r.confirm === 'password') {
      if (tooManyAttempts(req.ip))
        return reply.code(429).send({ error: 'Too many wrong passwords. Try again in 15 minutes.', field: 'password' });
      if (!(await passwordOk(req.userId, b.password, req.ip)))
        return reply.code(403).send({ error: 'That is not your password', field: 'password' });
    }
    if (
      r.nameCheck &&
      (r.nameCheck.result === 'no_match' || r.nameCheck.result === 'close_match') &&
      b.acceptName !== true
    )
      return reply.code(409).send({
        error:
          r.nameCheck.result === 'close_match'
            ? t('The bank knows this account as "{holder}". Use that name, or confirm that you still want to pay.', {
                holder: r.nameCheck.holder ?? '',
              })
            : 'The name does not match this account. Check both, or confirm that you still want to pay.',
        field: 'name',
        review: r,
      });
    if (when) {
      const k = await tx(async (c) => {
        const payeeId =
          o.to.kind === 'other' ? await keepPayee(c, req.userId, o.to, r.nameCheck, b.savePayee === true, false) : null;
        return schedulePayment(c, req.userId, {
          o,
          when,
          nameCheck: r.nameCheck?.result ?? null,
          payeeId,
          clientKey: b.key as string,
        });
      });
      if (!k) return reply.code(409).send({ error: 'This order was scheduled already' });
      // A first date of today is asked for at once; the rest on their day.
      if (when.start <= todayIs()) await runScheduledNow(req.userId);
      return reply.code(201).send({ scheduled: (await listScheduled(pool, req.userId)).find((x) => x.id === k) });
    }
    const id = await tx(async (c) => {
      const payeeId =
        o.to.kind === 'other' ? await keepPayee(c, req.userId, o.to, r.nameCheck, b.savePayee === true, true) : null;
      return insertRequest(c, req.userId, {
        o,
        nameCheck: r.nameCheck?.result ?? null,
        payeeId,
        clientKey: b.key as string,
      });
    });
    if (!id) return reply.code(409).send({ error: 'This order was sent already' });
    void emulatePaymentService(req.userId, id, recompute);
    return reply.code(202).send({ id, transfer: (await loadTransfers(pool, req.userId)).find((x) => x.id === id) });
  });

  /** The name check on its own, while you type a new payee. */
  api.post('/api/payees/check', async (req, reply) => {
    const b = (req.body ?? {}) as { name?: unknown; iban?: unknown };
    const ib = checkIban(typeof b.iban === 'string' ? b.iban : '');
    if (!ib.ok) return reply.code(400).send({ error: ib.error, field: 'iban' });
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name) return reply.code(400).send({ error: 'Fill in the name', field: 'name' });
    return { iban: ib.iban, formatted: formatIban(ib.iban), ...(await verifyPayee(pool, req.userId, name, ib.iban)) };
  });

  api.get('/api/payees', async (req) => listPayees(pool, req.userId));

  api.post('/api/payees', async (req, reply) => {
    const b = (req.body ?? {}) as { name?: unknown; iban?: unknown };
    const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 70)
      return reply.code(400).send({ error: 'Fill in a name of at most 70 characters', field: 'name' });
    const ib = checkIban(typeof b.iban === 'string' ? b.iban : '');
    if (!ib.ok) return reply.code(400).send({ error: ib.error, field: 'iban' });
    const check = await verifyPayee(pool, req.userId, name, ib.iban);
    const row = (
      await pool.query(
        `INSERT INTO payee (user_id, name, iban, holder_name, name_check, checked_at) VALUES ($1,$2,$3,$4,$5, now()) ON CONFLICT (user_id, iban) DO NOTHING RETURNING ${payeeColumns}`,
        [req.userId, name, ib.iban, check.holder, check.result],
      )
    ).rows[0];
    return row
      ? reply.code(201).send(row)
      : reply.code(409).send({ error: 'This account number is in your list already', field: 'iban' });
  });

  /** Renames a payee; the name is checked again. */
  api.patch('/api/payees/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { name?: unknown };
    const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    if (!name || name.length > 70)
      return reply.code(400).send({ error: 'Fill in a name of at most 70 characters', field: 'name' });
    const p = (await pool.query(`SELECT iban FROM payee WHERE user_id = $1 AND id = $2`, [req.userId, id])).rows[0];
    if (!p) return reply.code(404).send({ error: 'Not found' });
    const check = await verifyPayee(pool, req.userId, name, p.iban);
    return (
      await pool.query(
        `UPDATE payee SET name = $3, holder_name = $4, name_check = $5, checked_at = now() WHERE user_id = $1 AND id = $2 RETURNING ${payeeColumns}`,
        [req.userId, id, name, check.holder, check.result],
      )
    ).rows[0];
  });

  api.delete('/api/payees/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const n = isUuid(id)
      ? (await pool.query(`DELETE FROM payee WHERE user_id = $1 AND id = $2`, [req.userId, id])).rowCount
      : 0;
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
