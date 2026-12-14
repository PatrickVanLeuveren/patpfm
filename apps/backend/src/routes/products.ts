import { Products, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { addDays, today, type Day } from '../dates.js';
import { pool, tx } from '../db.js';
import {
  type InsuranceFacts,
  readInsuranceFacts,
  InsuranceError,
  looksLikeInsurance,
  warnInsurance,
} from '../insurance.js';
import { type InvestmentFacts, readInvestmentFacts, InvestmentError, warnInvestments } from '../investments.js';
import { type LoanFacts, readLoanFacts, LoanError, warnLoans } from '../loans.js';
import { warnMortgages } from '../products.js';
import { FactsError, readMortgageFacts, type MortgageFacts } from '../mortgage.js';
import { SIM_MODES, type SimMode, readSimulate } from '../simulate.js';
import { isUuid } from '../values.js';
import { looksLikeInvestment } from '../investments.js';
import { looksLikeMortgage } from '../products.js';
import { SERIES_NAME } from '../recurring.js';
import { categoryLabel } from '../reference.js';
import { investRoom } from '../investroom.js';

export function productRoutes(app: FastifyInstance) {
  const web = app.withTypeProvider<ContractTypes>();

  /** Whether there is room in savings to start investing: savings minus goals minus a buffer. */
  web.get('/api/investments/room', { schema: Products.investRoom.schema }, async (req) =>
    investRoom(pool, req.userId, today()),
  );

  /**
   * To add a mortgage, an investment plan or an insurance: the payments it can be behind. The ones that
   * look like it come first; the user can also pick any other payment going out (monthly for a mortgage).
   */
  web.get('/api/products/start', { schema: Products.start.schema }, async (req) => {
    const { kind } = req.query;
    const rows = (
      await pool.query(
        `SELECT s.id, ${SERIES_NAME} AS name, s.direction, s.cadence, s.category_id AS "categoryId", s.purpose,
                abs(s.amount_expected)::float8 AS amount, s.last_seen AS "lastSeen",
                (SELECT min(t.booking_date)::text FROM transaction t WHERE t.user_id = s.user_id AND t.recurring_series_id = s.id) AS "firstSeen"
         FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id
         WHERE s.user_id = $1 AND s.direction = 'out' AND s.type <> 'transfer' AND s.status IN ('active', 'candidate')
           AND s.next_expected IS NOT NULL AND ($2::text IS NULL OR s.cadence = $2)
           AND NOT EXISTS (SELECT 1 FROM financial_product p WHERE p.series_id = s.id AND p.status = 'active')
         ORDER BY abs(s.amount_expected) DESC, s.id`,
        [req.userId, kind === 'mortgage' ? 'monthly' : null],
      )
    ).rows;
    // A home bought: the payment to the lender, and the premium of the term life insurance, start
    // around then, so a payment that started from a month before it looks like one too.
    const home =
      kind === 'mortgage' || kind === 'insurance'
        ? ((
            await pool.query(
              `SELECT max(happened_on)::text AS on FROM life_event WHERE user_id = $1 AND kind = 'home_bought' AND state = 'confirmed' AND happened_on <= current_date`,
              [req.userId],
            )
          ).rows[0]?.on as string | null)
        : null;
    const since = home ? addDays(home as Day, -31) : null;
    const startedSince = (r: (typeof rows)[number]) => !!since && !!r.firstSeen && r.firstSeen >= since;
    const looks = (r: (typeof rows)[number]) =>
      kind === 'mortgage'
        ? looksLikeMortgage(r) || startedSince(r)
        : kind === 'insurance'
          ? (looksLikeInsurance(r) && !looksLikeMortgage(r)) || (startedSince(r) && !looksLikeMortgage(r))
          : looksLikeInvestment(r);
    const item = ({ direction: _d, categoryId, firstSeen: _f, ...r }: (typeof rows)[number]) => ({
      ...r,
      category: categoryId ? categoryLabel(categoryId) : null,
    });
    return {
      kind,
      homeBought: home,
      likely: rows.filter((r) => looks(r)).map(item),
      others: rows.filter((r) => !looks(r)).map(item),
    };
  });

  /** Says what product is behind a pattern, with its facts; or that it is not one, so the app stops asking. */
  app.put('/api/recurring/:id/product', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { kind?: string; facts?: unknown; dismissed?: boolean; example?: boolean };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
    if (b.kind !== 'mortgage' && b.kind !== 'investment' && b.kind !== 'insurance' && b.kind !== 'loan')
      return reply.code(400).send({ error: 'kind must be mortgage, investment, insurance or loan', field: 'kind' });
    const t = today();
    const s = (
      await pool.query(
        `SELECT s.id, s.direction, s.cadence, (SELECT p.facts FROM financial_product p WHERE p.series_id = s.id AND p.kind = 'investment' AND p.status = 'active') AS before
       FROM recurring_series s WHERE s.user_id = $1 AND s.id = $2`,
        [req.userId, id],
      )
    ).rows[0];
    if (!s) return reply.code(404).send({ error: 'Not found' });
    let facts: MortgageFacts | InvestmentFacts | InsuranceFacts | LoanFacts | Record<string, never> = {};
    if (!b.dismissed && b.kind === 'loan') {
      if (s.direction !== 'out') return reply.code(409).send({ error: 'A repayment is money going out' });
      try {
        facts = readLoanFacts(b.facts, t);
      } catch (e) {
        if (e instanceof LoanError) return reply.code(400).send({ error: e.message, field: e.field });
        throw e;
      }
    } else if (!b.dismissed && b.kind === 'insurance') {
      if (s.direction !== 'out') return reply.code(409).send({ error: 'An insurance premium is money going out' });
      try {
        facts = readInsuranceFacts(b.facts, t);
      } catch (e) {
        if (e instanceof InsuranceError) return reply.code(400).send({ error: e.message, field: e.field });
        throw e;
      }
    } else if (!b.dismissed && b.kind === 'investment') {
      if (s.direction !== 'out')
        return reply.code(409).send({ error: 'An investment plan is money going out to the provider' });
      try {
        facts = readInvestmentFacts(b.facts, t, s.before);
      } catch (e) {
        if (e instanceof InvestmentError) return reply.code(400).send({ error: e.message, field: e.field });
        throw e;
      }
    } else if (!b.dismissed) {
      if (s.direction !== 'out' || s.cadence !== 'monthly')
        return reply.code(409).send({ error: 'A mortgage is a monthly payment going out' });
      try {
        facts = readMortgageFacts(b.facts, t);
      } catch (e) {
        if (e instanceof FactsError) return reply.code(400).send({ error: e.message, field: e.field });
        throw e;
      }
    }
    await tx(async (c) => {
      await c.query(
        `INSERT INTO financial_product (user_id, series_id, kind, status, facts, example) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id, series_id) DO UPDATE SET kind = EXCLUDED.kind, status = EXCLUDED.status, facts = EXCLUDED.facts, example = EXCLUDED.example, updated_at = now()`,
        [
          req.userId,
          id,
          b.kind,
          b.dismissed ? 'dismissed' : 'active',
          JSON.stringify(facts),
          !b.dismissed && !!b.example,
        ],
      );
      // The forecast picks up the new amount after the fixed rate; the pattern is then clearly the user's own.
      if (!b.dismissed)
        await c.query(
          `UPDATE recurring_series SET status = 'active', confirmed_by_user = true, updated_at = now() WHERE id = $1 AND status = 'candidate'`,
          [id],
        );
      await recompute(c, req.userId, t, {
        type: 'settings',
        detail: { series: id, product: b.dismissed ? 'dismissed' : b.kind },
      });
      if (!b.dismissed)
        await (b.kind === 'investment'
          ? warnInvestments(c, req.userId, t)
          : b.kind === 'insurance'
            ? warnInsurance(c, req.userId, t)
            : b.kind === 'loan'
              ? warnLoans(c, req.userId, t)
              : warnMortgages(c, req.userId, t));
    });
    return { ok: true };
  });

  /**
   * Shows an extra repayment as processed by the lender, or not: the facts stay as the user filled them in.
   * mode: a lower payment over the same term ('payment'), or the same payment and done sooner ('term').
   */
  app.put('/api/recurring/:id/simulate', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { on?: unknown; mode?: unknown };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
    if (typeof b.on !== 'boolean') return reply.code(400).send({ error: 'on must be true or false', field: 'on' });
    if (b.mode !== undefined && !SIM_MODES.includes(b.mode as SimMode))
      return reply.code(400).send({ error: 'mode must be payment or term', field: 'mode' });
    const n = await tx(async (c) => {
      const cur = (
        await c.query(
          `SELECT simulate FROM financial_product WHERE user_id = $1 AND series_id = $2 AND kind = 'mortgage' AND status = 'active'`,
          [req.userId, id],
        )
      ).rows[0];
      if (!cur) return 0;
      const next = { on: b.on as boolean, mode: (b.mode as SimMode | undefined) ?? readSimulate(cur.simulate).mode };
      // Not updated_at: that is when the facts were filled in, and extra repayments count from then.
      await c.query(`UPDATE financial_product SET simulate = $3 WHERE user_id = $1 AND series_id = $2`, [
        req.userId,
        id,
        JSON.stringify(next),
      ]);
      await recompute(c, req.userId, today(), { type: 'settings', detail: { series: id, simulate: next } });
      return 1;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'No mortgage on this pattern' });
  });

  /** Forgets the product behind a pattern: it is an ordinary recurring payment again, and the app may ask again. */
  app.delete('/api/recurring/:id/product', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown pattern' });
    const n = await tx(async (c) => {
      const r = await c.query(`DELETE FROM financial_product WHERE user_id = $1 AND series_id = $2`, [req.userId, id]);
      if (r.rowCount)
        await recompute(c, req.userId, today(), { type: 'settings', detail: { series: id, product: null } });
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
