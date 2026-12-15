import type { FastifyInstance } from 'fastify';
import { loadFinancialMonths, periodEnd } from '../finmonth.js';
import { today as todayIs, addDays } from '../dates.js';
import { txAnswer } from '../db.js';
import { SERIES } from '../explain.js';
import { SEEN_TWICE_SQL, givenName } from '../recurring.js';
import { t } from '../i18n.js';
import { dayToDayMonths } from '../forecast.js';
import { categoryIcon } from '../reference.js';
import { latestPayday, loadBills } from '../setaside.js';

export async function explainRoutes(api: FastifyInstance) {
  api.get('/api/free-to-spend/explain', async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      const today = todayIs();
      const row = (
        await c.query(
          `SELECT r.value, r.computed_at AS at, k.id FROM calculation_result r JOIN calculation k ON k.id = r.calculation_id
         WHERE r.user_id = $1 AND k.ref = 'sys.free_to_spend'`,
          [req.userId],
        )
      ).rows[0];
      if (!row) return reply.code(404).send({ error: 'Free to spend has not been calculated yet' });
      const f = row.value as {
        amount: number;
        perDay: number;
        periodEnd: string;
        daysLeft: number;
        breakdown: Record<string, number>;
      };
      const end = await periodEnd(c, req.userId, today);

      const accounts = (
        await c.query(
          `SELECT id, name, type, balance::float8 AS balance, in_free_to_spend AS counted, source, brand_name AS "brandName", logo_url AS "logoUrl", external_ref AS ref
         FROM account WHERE user_id = $1 AND status = 'active' ORDER BY in_free_to_spend DESC, type, created_at`,
          [req.userId],
        )
      ).rows;

      // The same selection as the blocks "Expected income" and "Expected payments" until the next income.
      const items = (
        await c.query(
          `SELECT f.expected_date AS date, f.amount_expected::float8 AS amount, f.source, f.nominal_date AS nominal, f.category_id AS "categoryId", s.id AS "seriesId", coalesce(${SEEN_TWICE_SQL}, false) AS "seenTwice",
                CASE WHEN s.id IS NULL OR f.commitment_id IS NOT NULL THEN coalesce(f.label, 'Planned') ELSE ${SERIES} END AS name
         FROM forecast_item f JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
         LEFT JOIN recurring_series s ON s.id = f.recurring_series_id LEFT JOIN merchant m ON m.id = s.merchant_id
         WHERE f.user_id = $1 AND f.status = 'expected' AND f.expected_date < $2 AND f.source <> 'payment_request' ORDER BY f.expected_date, f.amount_expected`,
          [req.userId, end],
        )
      ).rows.map((r) => ({ ...r, name: givenName(r.name), icon: categoryIcon(r.categoryId) }));

      const months = await dayToDayMonths(c, req.userId, today);
      const fin = await loadFinancialMonths(c, req.userId, today, 1);
      const settings = (
        await c.query(`SELECT smooth_bills AS smooth FROM budget_settings WHERE user_id = $1`, [req.userId])
      ).rows[0];
      const goals = (
        await c.query(
          `SELECT id, name, monthly_reservation::float8 AS monthly FROM goal WHERE user_id = $1 AND status = 'active' AND monthly_reservation > 0 ORDER BY monthly_reservation DESC`,
          [req.userId],
        )
      ).rows;
      const payday = await latestPayday(c, req.userId);
      const bills = settings?.smooth
        ? (await loadBills(c, req.userId, today)).map((b) => ({
            id: b.id,
            name: b.name,
            amount: b.amount,
            cadence: b.cadence,
            next: b.next,
            reserve: b.reserve,
            dueThisPeriod: b.dueThisPeriod,
          }))
        : [];

      return {
        today,
        computedAt: row.at,
        calculationId: row.id,
        amount: f.amount,
        perDay: f.perDay,
        daysLeft: f.daysLeft,
        breakdown: f.breakdown,
        period: {
          end,
          lastDay: addDays(end, -1),
          mode: fin.mode,
          effectiveMode: fin.effectiveMode,
          why:
            fin.mode === 'income'
              ? t('Until your next main income arrives.')
              : fin.mode === 'calendar'
                ? t('Until the end of the calendar month.')
                : t('Until the end of your financial month.'),
        },
        accounts,
        income: items.filter((i) => i.amount > 0),
        payments: items.filter((i) => i.amount < 0),
        dayToDay: { perDay: f.breakdown.dayToDayPerDay, days: f.daysLeft, months },
        goals: { items: goals, payday: payday ? { date: payday.payDate, status: payday.status } : null },
        bills: { smoothing: !!settings?.smooth, items: bills },
        buffer: f.breakdown.buffer,
      };
    }),
  );
}
