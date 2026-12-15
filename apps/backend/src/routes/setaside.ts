import { SetAside, type ContractTypes, type TransferView } from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { periodEnd } from '../finmonth.js';
import { today as todayIs } from '../dates.js';
import { pool, tx, txAnswer } from '../db.js';
import { loadGoals, goalStatus, checkMilestones } from '../goals.js';
import { t } from '../i18n.js';
import { changePreferences } from '../preferences.js';
import { latestPayday, loadBills, paydayPlan, settle, smoothingOn, type PlanLine } from '../setaside.js';
import { transferAccounts, loadTransfers, requestTransfer } from '../transfers.js';
import { isUuid } from '../values.js';

// ---- API -----------------------------------------------------------------------------------------

export async function setAsideRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  /** Everything the "set aside" part of the Goals screen shows. */
  api.get('/api/set-aside', { schema: SetAside.overview.schema }, async (req) => {
    const today = todayIs();
    const bills = await loadBills(pool, req.userId, today);
    const smoothing = await smoothingOn(pool, req.userId);
    const last = await latestPayday(pool, req.userId);
    const plan = await paydayPlan(pool, req.userId, today);
    const goals = (await loadGoals(pool, req.userId))
      .map((g) => ({ g, s: goalStatus(g, today) }))
      .filter((x) => x.s.remaining > 0)
      .map(({ g, s }) => ({ id: g.id, name: g.name, monthly: g.monthlyReservation, neededPerMonth: s.neededPerMonth }));
    const { from, to } = await transferAccounts(pool, req.userId);
    return {
      payday: last ?? null,
      transfer: last
        ? (((await loadTransfers(pool, req.userId, last.id))[0] as TransferView | undefined) ?? null)
        : null,
      transferFrom: from?.name ?? null,
      transferTo: to?.name ?? null,
      nextIncome: await periodEnd(pool, req.userId, today),
      plan,
      planTotal: plan.reduce((t, l) => t + l.amount, 0),
      goals,
      bills: {
        smoothing,
        items: bills,
        monthly: bills.reduce((t, b) => t + b.monthly, 0),
        shouldHold: bills.reduce((t, b) => t + b.reserve, 0),
        reserved: smoothing ? bills.filter((b) => !b.dueThisPeriod).reduce((t, b) => t + b.reserve, 0) : 0,
      },
    };
  });

  /** Switches bill smoothing on or off. */
  api.patch('/api/set-aside', { schema: SetAside.smoothing.schema }, async (req) => {
    const { smoothBills } = req.body;
    return tx(async (c) => {
      await changePreferences(c, req.userId, { smoothBills }, todayIs(), recompute);
      const fts = await recompute(c, req.userId, todayIs(), { type: 'settings', detail: { smoothBills } });
      return { ok: true as const, freeToSpend: fts.amount };
    });
  });

  /** Answers an open payday: `done` adds the amounts to the goals (optionally changed per goal), `skip` lets this month pass. */
  api.post('/api/set-aside/payday/:id', { schema: SetAside.payday.schema }, async (req, reply) => {
    const { id } = req.params;
    const b = req.body;
    return txAnswer(reply, async (c, reply) => {
      const p = isUuid(id)
        ? (
            await c.query(`SELECT id, plan FROM payday WHERE user_id = $1 AND id = $2 AND status = 'open' FOR UPDATE`, [
              req.userId,
              id,
            ])
          ).rows[0]
        : null;
      if (!p) return reply.code(404).send({ error: 'This payday is already answered' });
      let plan = p.plan as PlanLine[];
      const amounts = b.amounts;
      if (b.action === 'done' && amounts) plan = plan.map((l) => ({ ...l, amount: amounts[l.goalId] ?? l.amount }));
      const today = todayIs();
      if (b.action === 'transfer') {
        // Ask the bank to move it. The payday stays open until the outcome is known.
        const total = plan.reduce((t, l) => t + l.amount, 0);
        const r = await requestTransfer(
          c,
          req.userId,
          {
            purpose: 'pay_yourself_first',
            paydayId: id,
            amount: total,
            description: t('Savings goals: {goals}', { goals: plan.map((l) => l.name).join(', ') }).slice(0, 140),
          },
          today,
        );
        return r.error !== undefined
          ? reply.code(409).send({ error: r.error })
          : reply.code(202).send({ ok: true as const, transferId: r.id, status: 'requested' as const });
      }
      const busy = (
        await c.query(`SELECT 1 FROM transfer_request WHERE payday_id = $1 AND status IN ('requested','accepted')`, [
          id,
        ])
      ).rowCount;
      if (busy)
        return reply.code(409).send({ error: 'A transfer for this payday is under way. Wait for its outcome.' });
      await settle(c, req.userId, id, plan, b.action === 'done' ? 'done' : 'skipped', 'you');
      const nudges = b.action === 'done' ? await checkMilestones(c, req.userId, today) : 0;
      const fts = await recompute(c, req.userId, today, { type: 'settings', detail: { payday: id, action: b.action } });
      return { ok: true as const, nudges, freeToSpend: fts.amount };
    });
  });
}
