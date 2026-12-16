/**
 * Room to invest: whether there is money in savings that the user is unlikely to need for years,
 * after a buffer and the goals. The usual order: first a buffer for setbacks, then expensive debt
 * paid off, then what is left over can be invested for the long run. The app does the sums; it does
 * not say what to invest in or whether to.
 */
import type { Client } from './db.js';
import { msg, t } from './i18n.js';
import { addMonths, monthStart, type Day } from './dates.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { ensureRule } from './subscriptions.js';
import { money0 } from './values.js';

/** The buffer: this many months of spending. */
export const BUFFER_MONTHS = 3;
/** The least room worth a nudge, in cents. */
export const MIN_ROOM = 100_000;
/** Months of history the averages look at. */
const MONTHS = 6;
/** Debts with a high rate, best paid off before investing. Study debt, energy-saving and family loans are cheap. */
const EXPENSIVE = ['personal', 'revolving', 'other'];

export interface RoomFigures {
  savings: number;
  goals: number;
  monthlySpending: number;
  keptPerMonth: number;
  months: number;
  debts: string[];
  investing: boolean;
}

/** The sums, apart from the database: what is left after the buffer and the goals, and whether it is time. */
export function roomFrom(f: RoomFigures) {
  const buffer = f.monthlySpending * BUFFER_MONTHS;
  const room = f.savings - f.goals - buffer;
  const reasons: ('history' | 'debt' | 'room' | 'kept')[] = [];
  if (f.months < 3) reasons.push('history');
  if (f.debts.length) reasons.push('debt');
  if (room < MIN_ROOM) reasons.push('room');
  if (f.keptPerMonth <= 0) reasons.push('kept');
  return { ...f, bufferMonths: BUFFER_MONTHS, buffer, room, reasons, ready: !f.investing && !reasons.length };
}

/** The figures from the user's accounts, goals, spending of the last six full months and loans. */
export async function investRoom(c: Pick<Client, 'query'>, userId: string, t: Day) {
  const to = monthStart(t),
    from = addMonths(to, -MONTHS);
  const q = async (sql: string, args: unknown[]) => (await c.query(sql, args)).rows[0];
  const savings = Number(
    (
      await q(`SELECT coalesce(sum(balance), 0)::bigint AS v FROM account WHERE user_id = $1 AND type = 'savings'`, [
        userId,
      ])
    ).v,
  );
  const goals = Number(
    (
      await q(`SELECT coalesce(sum(balance), 0)::bigint AS v FROM goal WHERE user_id = $1 AND status = 'active'`, [
        userId,
      ])
    ).v,
  );
  const flow = await q(
    `SELECT count(DISTINCT s.month)::int AS months,
            coalesce(sum(s.amount_sum) FILTER (WHERE s.direction = 'out'), 0)::bigint AS spent,
            coalesce(sum(s.amount_sum) FILTER (WHERE s.direction = 'in'), 0)::bigint AS earned
     FROM spend_monthly s JOIN category k ON k.id = s.category_id
     WHERE s.user_id = $1 AND s.month >= $2 AND s.month < $3 AND k.kind <> 'transfer'`,
    [userId, from, to],
  );
  const months = Number(flow.months);
  const per = (v: unknown) => (months ? Math.round(Number(v) / months) : 0);
  const debts = (
    await c.query(
      `SELECT coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'A loan') AS name
       FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
       WHERE p.user_id = $1 AND p.kind = 'loan' AND p.status = 'active' AND p.facts->>'kind' = ANY($2)
       ORDER BY 1`,
      [userId, EXPENSIVE],
    )
  ).rows.map((r) => r.name as string);
  const investing = !!(
    await c.query(
      `SELECT 1 FROM financial_product WHERE user_id = $1 AND kind = 'investment' AND status = 'active' LIMIT 1`,
      [userId],
    )
  ).rowCount;
  return roomFrom({
    savings,
    goals,
    monthlySpending: per(flow.spent),
    keptPerMonth: per(flow.earned) - per(flow.spent),
    months,
    debts,
    investing,
  });
}

export const READY_TO_INVEST_RULE: RuleInput = {
  name: 'Room to start investing',
  trigger: { type: 'event', event: 'ready_to_invest' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: msg('You could start investing 📈'),
    body: msg(
      'Your savings are {{savings}}. Keeping {{buffer}} for setbacks (three months of spending) and {{goals}} for your goals, {{room}} is left that you may not need for years. Money like that can grow in an index fund. It is your choice: the app only does the sums.',
    ),
  },
};

/** Once every half year at most, while there is room to invest and no investment plan yet. */
export async function nudgeRoomToInvest(c: Client, userId: string, today: Day) {
  const r = await investRoom(c, userId, today);
  if (!r.ready) return 0;
  await ensureRule(c, userId, 'ready_to_invest', READY_TO_INVEST_RULE);
  // The nudge is kept apart per half year: the same day and key, so the second time the same half year does nothing.
  const half = `${today.slice(0, 4)}-${Number(today.slice(5, 7)) <= 6 ? '01' : '07'}-01` as Day;
  return evaluateRules(c, userId, today, 'ready_to_invest', [
    {
      id: userId,
      name: t('Room to invest'),
      amount: r.room,
      date: half,
      key: 'invest',
      vars: { savings: money0(r.savings), buffer: money0(r.buffer), goals: money0(r.goals), room: money0(r.room) },
    },
  ]);
}
