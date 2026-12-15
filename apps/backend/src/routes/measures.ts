import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { customWidgets } from '../customwidgets.js';
import { today as todayIs } from '../dates.js';
import { tx, txAnswer } from '../db.js';
import { extraRepayOffer } from '../extra.js';
import { patternWidget } from '../finmonth.js';
import { t } from '../i18n.js';
import { MEASURES, MOVABLE, offerPeriod, visual, REPAYABLE } from '../measures.js';
import { evaluateCondition, normaliseCondition, valueVars, render } from '../nudges.js';
import { windfallOffer } from '../subscriptions.js';
import { transferAccounts, requestTransfer } from '../transfers.js';

export async function measureRoutes(api: FastifyInstance) {
  /** The widgets to show on a screen now: the measures whose rule is active and whose condition holds today. */
  api.get('/api/widgets', async (req) => {
    const screen = String((req.query as { screen?: string }).screen ?? '');
    const keys = MEASURES.filter((m) => m.screens.includes(screen)).map((m) => m.key);
    const pattern = ['home', 'preferences'].includes(screen) ? await tx((c) => patternWidget(c, req.userId)) : null;
    // Extra money that came in: shown for a week, until it is answered.
    const wf = ['home', 'goals'].includes(screen) ? await tx((c) => windfallOffer(c, req.userId)) : null;
    const to = wf ? (await tx((c) => transferAccounts(c, req.userId))).to : null;
    const wfRepay = wf ? await tx((c) => extraRepayOffer(c, req.userId, todayIs(), wf.move)) : null;
    const windfall = wf && {
      key: 'windfall',
      ruleId: wf.ruleId,
      rule: wf.rule,
      movable: true,
      title: wf.title,
      body: wf.body,
      threshold: null,
      data: {
        amount: wf.amount,
        name: wf.name,
        date: wf.date,
        share: wf.share,
        move: wf.move,
        to: to?.name ?? null,
        repay: wfRepay,
      },
    };
    return tx(async (c) => {
      const today = todayIs();
      // The widgets the user made from their own calculations come after the measures.
      const own = await customWidgets(c, req.userId, screen, today);
      if (!keys.length) return [...(pattern ? [pattern] : []), ...(windfall ? [windfall] : []), ...own];
      const rules = (
        await c.query(
          `SELECT r.id, r.name, r.widget, v.condition_graph, v.message FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version
         WHERE r.owner_user_id = $1 AND r.status = 'active' AND r.widget = ANY($2::text[])`,
          [req.userId, keys],
        )
      ).rows;
      const out: ({ key?: string } & Record<string, unknown>)[] = [
        ...(pattern ? [pattern as never] : []),
        ...(windfall ? [windfall] : []),
      ];
      for (const key of keys) {
        const r = rules.find((x) => x.widget === key);
        if (!r) continue;
        if (
          key in MOVABLE &&
          (
            await c.query(`SELECT 1 FROM measure_action WHERE user_id = $1 AND key = $2 AND period = $3`, [
              req.userId,
              key,
              await offerPeriod(c, req.userId, today, key),
            ])
          ).rowCount
        )
          continue;
        const cond = await evaluateCondition(c, req.userId, today, r.condition_graph);
        if (!cond.outcome) continue;
        const threshold = normaliseCondition(r.condition_graph.spec)?.checks[0]?.value;
        const vars = { ...valueVars(cond.values), threshold: threshold !== undefined ? String(threshold) : '' };
        const data = (await visual(c, req.userId, today, key)) as Record<string, unknown>;
        // Money left over can also go to the debt that costs the most interest.
        if (key in REPAYABLE)
          data.repay = await extraRepayOffer(c, req.userId, today, Math.round(Number(data[REPAYABLE[key]] ?? 0)));
        out.push({
          key,
          ruleId: r.id,
          // The measure's own words are shown in the user's language; words the user changed stay as written.
          rule: t(r.name),
          movable: key in MOVABLE,
          title: render(t(r.message.en.title), vars).trim(),
          body: render(t(r.message.en.body), vars).trim(),
          threshold: threshold ?? null,
          data,
        });
      }
      // Below zero is the stronger message: it replaces "below your buffer" instead of standing next to it.
      const shown = out.some((w) => w.key === 'short_ahead') ? out.filter((w) => w.key !== 'low_balance_ahead') : out;
      return [...shown, ...own];
    });
  });

  /**
   * Answers a measure's offer to move money: ask the bank to move it, or leave it for this period.
   * The amount is worked out here from the same numbers the widget shows.
   */
  api.post('/api/measures/:key/answer', async (req, reply) => {
    const { key } = req.params as { key: string };
    const action = (req.body as { action?: unknown } | null)?.action;
    if (!(key in MOVABLE) && key !== 'windfall')
      return reply.code(404).send({ error: 'This measure has nothing to move' });
    if (action !== 'transfer' && action !== 'skip' && action !== 'repay')
      return reply.code(400).send({ error: 'Choose transfer, repay or skip' });
    if (action === 'repay' && key !== 'windfall' && !(key in REPAYABLE))
      return reply.code(400).send({ error: 'This offer can only go to savings' });
    return txAnswer(reply, async (c, reply) => {
      const today = todayIs();
      const wf = key === 'windfall' ? await windfallOffer(c, req.userId) : null;
      if (key === 'windfall' && !wf) return reply.code(409).send({ error: 'You already answered this one' });
      const period = wf ? wf.txId : await offerPeriod(c, req.userId, today, key);
      if (
        (
          await c.query(`SELECT 1 FROM measure_action WHERE user_id = $1 AND key = $2 AND period = $3`, [
            req.userId,
            key,
            period,
          ])
        ).rowCount
      )
        return reply.code(409).send({ error: 'You already answered this one' });
      const d = wf ? {} : ((await visual(c, req.userId, today, key)) as { spare?: number; amount?: number | null });
      const amount = wf
        ? wf.move
        : Math.round(
            (key === 'sweep_spare' ? (d as { spare?: number }).spare : (d as { amount?: number | null }).amount) ?? 0,
          );
      let transferId: string | null = null;
      if (action === 'repay') {
        // The debt and the amount are worked out here again, from the same numbers as the offer; the user pays it.
        const repay = await extraRepayOffer(c, req.userId, today, amount);
        if (!repay) return reply.code(409).send({ error: 'There is no debt to repay extra on now' });
        await c.query(
          `INSERT INTO measure_action (user_id, key, period, action, amount, series_id) VALUES ($1,$2,$3,'repay',$4,$5)`,
          [req.userId, key, period, repay.amount, repay.seriesId],
        );
        return reply.send({
          ok: true,
          amount: repay.amount,
          repay,
          pay: {
            iban: repay.iban,
            name: repay.name,
            amount: repay.amount,
            desc: t('Extra repayment {name}', { name: repay.name }),
          },
        });
      }
      if (action === 'transfer') {
        const r = await requestTransfer(
          c,
          req.userId,
          {
            purpose: key,
            paydayId: null,
            amount,
            description: MOVABLE[key] ? t(MOVABLE[key]) : t('Part of extra money to savings'),
          },
          today,
        );
        if ('error' in r) return reply.code(409).send(r);
        transferId = r.id;
      }
      await c.query(
        `INSERT INTO measure_action (user_id, key, period, action, amount, transfer_id) VALUES ($1,$2,$3,$4,$5,$6)`,
        [req.userId, key, period, action, action === 'transfer' ? amount : 0, transferId],
      );
      const fts = await recompute(c, req.userId, today, { type: 'settings', detail: { measure: key, action } });
      return reply
        .code(action === 'transfer' ? 202 : 200)
        .send({ ok: true, amount: action === 'transfer' ? amount : 0, transferId, freeToSpend: fts.amount });
    });
  });
}
