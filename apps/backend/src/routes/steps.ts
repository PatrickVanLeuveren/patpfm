import type { FastifyInstance } from 'fastify';
import { Budgets, Income, OutlookStep, type ContractTypes } from '@patpfm/api-contract';
import { proposedBudgets, setProposedBudgets } from '../budgets.js';
import { today } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { incomeMonths, incomeRhythm } from '../income.js';
import { nextStep } from '../nextstep.js';
import { recompute, storedFreeToSpend } from '../recompute.js';
import { yearAhead } from '../yearahead.js';

/** What the app proposes to do: budgets from the usual spending, one step when the balance slides, and a careful month when income varies. */
export async function stepRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();

  api.get('/api/budgets/proposal', { schema: Budgets.proposal.schema }, async (req) => ({
    budgets: await proposedBudgets(pool, req.userId, today()),
  }));
  api.post('/api/budgets/proposal', { schema: Budgets.acceptProposal.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      const t = today();
      const set = await setProposedBudgets(c, req.userId, t);
      if (set) await recompute(c, req.userId, t, { type: 'settings', detail: { budgets: 'proposal', set } });
      return reply.send({ ok: true as const, set });
    }),
  );

  api.get('/api/outlook/step', { schema: OutlookStep.get.schema }, async (req) => {
    const s = await nextStep(pool, req.userId, today());
    return { ...s, perMonth: s.perMonth === null ? null : Math.round(s.perMonth) };
  });

  api.get('/api/income/rhythm', { schema: Income.rhythm.schema }, async (req) => {
    const t = today();
    const usual = (await yearAhead(pool, req.userId, t)).months[0];
    const fts = await storedFreeToSpend(pool, req.userId);
    return incomeRhythm(
      await incomeMonths(pool, req.userId, t),
      usual ? usual.fixedCosts + usual.dayToDay : 0,
      Math.round(fts?.breakdown.buffer ?? 0),
    );
  });
}
