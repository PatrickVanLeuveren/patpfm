import type { FastifyInstance } from 'fastify';
import { today as todayIs, diffDays } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { loadFinancialMonths, ordinal, type Review } from '../finmonth.js';
import { t } from '../i18n.js';
import { changePreferences } from '../preferences.js';
import { recompute } from '../recompute.js';

export async function financialMonthRoutes(api: FastifyInstance) {
  /** The financial months with what was spent and received in each. `?months=` how far back (default 12). */
  api.get('/api/financial-months', async (req) => {
    const today = todayIs();
    const back = Math.min(36, Math.max(1, Number((req.query as { months?: string }).months) || 12));
    const f = await loadFinancialMonths(pool, req.userId, today, back);
    const sums = (
      await pool.query(
        `SELECT s.day, s.direction, sum(s.amount_sum)::float8 AS amount FROM spend_daily s JOIN category k ON k.id = s.category_id
       WHERE s.user_id = $1 AND s.day >= $2 AND k.kind <> 'transfer' GROUP BY 1, 2`,
        [req.userId, f.months[0].start],
      )
    ).rows;
    const months = f.months.map((m) => {
      const inside = sums.filter((r) => r.day >= m.start && r.day <= m.end);
      const total = (dir: string) => inside.filter((r) => r.direction === dir).reduce((sum, r) => sum + r.amount, 0);
      return { ...m, days: diffDays(m.end, m.start) + 1, spent: total('out'), income: total('in') };
    });
    return {
      today,
      mode: f.mode,
      effectiveMode: f.effectiveMode,
      day: f.day,
      shift: f.shift,
      pattern: { determinable: f.pattern.determinable, description: f.pattern.description },
      months,
      // By income was asked for but is not possible now: say why the fixed day is used.
      fallback:
        f.mode === 'income' && f.effectiveMode !== 'income'
          ? t('Your financial month cannot follow your income now: {why}. It starts on the {day} instead.', {
              why: f.pattern.description,
              day: ordinal(f.day),
            })
          : null,
    };
  });

  /** Answers the note about a changed income pattern: `apply` takes over the suggestion, `dismiss` only hides it. */
  api.post('/api/financial-months/review', async (req, reply) => {
    const action = (req.body as { action?: string } | null)?.action;
    if (action !== 'apply' && action !== 'dismiss') return reply.code(400).send({ error: 'Choose apply or dismiss' });
    return txAnswer(reply, async (c, reply) => {
      const review = (
        await c.query(`SELECT fin_month_review AS r FROM budget_settings WHERE user_id = $1 FOR UPDATE`, [req.userId])
      ).rows[0]?.r as Review | null;
      if (!review) return reply.code(404).send({ error: 'There is nothing to answer' });
      if (action === 'apply' && review.suggest) {
        const r = await changePreferences(c, req.userId, review.suggest, todayIs(), recompute);
        if ('error' in r) return reply.code(400).send(r);
      }
      await c.query(`UPDATE budget_settings SET fin_month_review = NULL WHERE user_id = $1`, [req.userId]);
      return { ok: true };
    });
  });
}
