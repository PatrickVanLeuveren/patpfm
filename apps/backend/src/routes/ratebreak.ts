import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { today, addMonths, monthStart } from '../dates.js';
import { pool, tx } from '../db.js';
import { loadPart } from '../mortgagebook.js';
import type { MortgageFacts, RateContract } from '../mortgage.js';
import { rateBreak, num, NEW_PERIODS, rateOk, breakablePart, paymentAt } from '../ratebreak.js';

export function rateBreakRoutes(api: FastifyInstance) {
  /** What breaking the fixed rate of a part costs and saves. */
  api.get('/api/mortgage/break', async (req, reply) => {
    const q = req.query as { part?: string; years?: string; compare?: string; rate?: string };
    if (!q.part || !/^[0-9a-f-]{36}$/i.test(q.part))
      return reply.code(400).send({ error: 'Choose a loan part', field: 'part' });
    const r = await rateBreak(
      pool,
      req.userId,
      q.part,
      { years: Number(q.years ?? 10), compareRatePct: num(q.compare), newRatePct: num(q.rate) },
      today(),
    );
    if ('error' in r) return reply.code(r.status).send({ error: r.error, ...(r.field ? { field: r.field } : {}) });
    return r;
  });

  /**
   * Records the new contract: the new rate and fixed period, and the new payment from the next payment
   * until the bank shows it. Undo puts the figures back as they were.
   */
  api.post('/api/mortgage/break', async (req, reply) => {
    const b = (req.body ?? {}) as {
      part?: string;
      years?: unknown;
      ratePct?: unknown;
      way?: unknown;
      penalty?: unknown;
    };
    if (!b.part || !/^[0-9a-f-]{36}$/i.test(b.part))
      return reply.code(400).send({ error: 'Choose a loan part', field: 'part' });
    if (!(NEW_PERIODS as readonly number[]).includes(b.years as number))
      return reply.code(400).send({ error: 'Choose 5, 10, 15 or 20 years', field: 'years' });
    if (!rateOk(b.ratePct) || b.ratePct === 0)
      return reply.code(400).send({ error: 'The new rate must be between 0 and 15%', field: 'ratePct' });
    if (b.way !== 'pay' && b.way !== 'average')
      return reply.code(400).send({ error: 'way must be pay or average', field: 'way' });
    if (!(typeof b.penalty === 'number' && Number.isInteger(b.penalty) && b.penalty >= 0 && b.penalty <= 100_000_000))
      return reply.code(400).send({ error: 'The penalty must be €0 or more, in cents', field: 'penalty' });
    const t = today();
    const res = await tx(async (c) => {
      const r = await breakablePart(c, req.userId, b.part!);
      if ('error' in r) return r;
      const f = r.facts,
        payment = Math.abs(r.payment);
      // Recording again replaces the earlier contract, but undo still goes back to the figures before the first.
      const before = f.contract?.before ?? {
        ratePct: f.ratePct,
        fixedUntil: f.fixedUntil,
        newRatePct: f.newRatePct ?? null,
      };
      const ratePct = Math.round((b.ratePct as number) * 1000) / 1000;
      const contract: RateContract = {
        on: t,
        from: r.next,
        years: b.years as number,
        way: b.way as 'pay' | 'average',
        penalty: b.penalty as number,
        payment: paymentAt(f, f.contract?.payment ?? payment, r.next, t, ratePct),
        before,
      };
      const facts: MortgageFacts = {
        ...f,
        ratePct,
        fixedUntil: addMonths(monthStart(r.next), (b.years as number) * 12),
        newRatePct: null,
        contract,
      };
      await c.query(
        `UPDATE financial_product SET facts = $3, updated_at = now() WHERE user_id = $1 AND series_id = $2`,
        [req.userId, b.part, JSON.stringify(facts)],
      );
      await recompute(c, req.userId, t, {
        type: 'settings',
        detail: { series: b.part, contract: { ratePct, years: b.years } },
      });
      return { ok: true, contract, ratePct, fixedUntil: facts.fixedUntil };
    });
    if ('error' in res) return reply.code(res.status).send({ error: res.error });
    return res;
  });

  /** Undo: the rate, fixed period and payment as they were before the new contract. */
  api.delete('/api/mortgage/break', async (req, reply) => {
    const q = req.query as { part?: string };
    if (!q.part || !/^[0-9a-f-]{36}$/i.test(q.part))
      return reply.code(400).send({ error: 'Choose a loan part', field: 'part' });
    const t = today();
    const n = await tx(async (c) => {
      const r = await loadPart(c, req.userId, q.part!);
      if (!r?.facts.contract) return 0;
      const { contract, ...rest } = r.facts;
      const facts: MortgageFacts = { ...rest, ...contract.before };
      await c.query(
        `UPDATE financial_product SET facts = $3, updated_at = now() WHERE user_id = $1 AND series_id = $2`,
        [req.userId, q.part, JSON.stringify(facts)],
      );
      await recompute(c, req.userId, t, { type: 'settings', detail: { series: q.part, contract: null } });
      return 1;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'No new rate contract recorded on this part' });
  });
}
