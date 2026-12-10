import { applyCommitments, settleCommitments } from './commitments.js';
import type { Client } from './db.js';
import { evaluateGraph } from './calc.js';
import { dataResolver, periodEnd } from './calcdata.js';
import { addDays, diffDays, type Day } from './dates.js';
import { refreshForecast } from './forecast.js';
import { ensureDefaultRules, evaluateRules } from './nudges.js';
import { checkGoals } from './goals.js';
import { ensureSetAsideExample, trackPayday } from './setaside.js';
import { expireTransfers } from './transfers.js';
import { ensureMeasures } from './measures.js';
import { trackIncomePattern } from './finmonth.js';
import { refreshRecurring } from './recurring.js';

export interface FreeToSpend {
  amount: number;
  perDay: number;
  periodEnd: Day;
  daysLeft: number;
  breakdown: { balance: number; expectedIncome: number; expectedPayments: number; dayToDay: number; dayToDayPerDay: number; goals: number; bills: number; buffer: number };
}

export interface Cause {
  type: 'transaction' | 'recurring_detected' | 'forecast_missed' | 'day_passed' | 'settings' | 'initial';
  detail?: Record<string, unknown>;
}

/**
 * Brings everything derived up to date after the ledger or the calendar moved:
 * recurring series → forecast → free to spend (with history when the value changed).
 */
export async function recompute(c: Client, userId: string, today: Day, cause: Cause): Promise<FreeToSpend> {
  await c.query(`INSERT INTO budget_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [userId]);
  const settings = (await c.query(`SELECT safety_buffer, missed_grace_days FROM budget_settings WHERE user_id = $1`, [userId])).rows[0];
  const changes = await refreshRecurring(c, userId, today);
  await settleCommitments(c, userId, today);
  const missed = await refreshForecast(c, userId, today, settings.missed_grace_days);
  await applyCommitments(c, userId, today, settings.missed_grace_days);
  const payday = cause.detail?.historical ? null : await trackPayday(c, userId, today);
  if (cause.type === 'day_passed' || cause.type === 'initial') await expireTransfers(c, userId, today);

  // Free to spend is the system calculation sys.free_to_spend: the same kind of graph the editor builds,
  // evaluated by the same engine. Its intermediate blocks are the build-up the app shows.
  const calcRow = (await c.query(
    `SELECT k.id, v.graph FROM calculation k JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version WHERE k.ref = 'sys.free_to_spend'`)).rows[0];
  const run = await evaluateGraph(calcRow.graph, dataResolver(c, userId, today));
  const n = (id: string) => (run.nodes[id]?.value?.value as number | null) ?? 0;
  if (!run.result.value) throw new Error(`sys.free_to_spend cannot be evaluated: ${run.result.error}`);
  const daysLeft = n('daysLeft');
  const fts: FreeToSpend = {
    amount: n('result'), perDay: Math.round(n('result') / daysLeft), periodEnd: await periodEnd(c, userId, today), daysLeft,
    breakdown: { balance: n('balance'), expectedIncome: n('expectedIncome'), expectedPayments: n('expectedPayments'), dayToDay: n('dayToDay'), dayToDayPerDay: n('dayToDayPerDay'), goals: n('goals'), bills: n('bills'), buffer: n('buffer') },
  };

  // Free to spend is the system calculation sys.free_to_spend: its latest value sits in the generic
  // result table and its timeline in calculation_history, like any other calculation.
  const calc = calcRow.id;
  const prevRow = (await c.query(`SELECT value FROM calculation_result WHERE user_id = $1 AND calculation_id = $2 AND version = 1`, [userId, calc])).rows[0];
  const prev = prevRow ? { amount: prevRow.value.amount as number } : undefined;
  await c.query(
    `INSERT INTO calculation_result (user_id, calculation_id, version, value, data_version, valid_until)
     SELECT $1, $2, 1, $3, data_version, ($4::date + 1)::timestamptz FROM app_user WHERE id = $1
     ON CONFLICT (user_id, calculation_id, version, params_hash) DO UPDATE
       SET value = EXCLUDED.value, data_version = EXCLUDED.data_version, valid_until = EXCLUDED.valid_until, is_stale = false, computed_at = now()`,
    [userId, calc, JSON.stringify({ type: 'money', currency: 'EUR', ...fts }), today],
  );
  if (!prev || prev.amount !== fts.amount) {
    // The most specific cause wins: a missed payment or a new pattern explains more than "a day passed".
    const why: Cause = missed.length ? { type: 'forecast_missed', detail: { missed } }
      : changes.detected && cause.type !== 'initial' ? { type: 'recurring_detected', detail: changes } : cause;
    await c.query(
      `INSERT INTO calculation_history (user_id, calculation_id, previous_value, value, cause_type, cause_detail)
       SELECT $1, id, $2, $3, $4, $5 FROM calculation WHERE ref = 'sys.free_to_spend'`,
      [userId, prev ? JSON.stringify(prev.amount) : null, JSON.stringify(fts.amount), why.type, JSON.stringify(why.detail ?? {})],
    );
  }
  // Nudge rules run last, on the fresh numbers. A historical load never triggers event nudges.
  await ensureDefaultRules(c, userId);
  if (missed.length) {
    const names = new Map((await c.query(
      `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'A payment') AS name FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id WHERE s.user_id = $1`, [userId])).rows.map((r) => [r.id, r.name]));
    await evaluateRules(c, userId, today, 'payment_missed', missed.map((m) => ({ id: m.seriesId, name: names.get(m.seriesId) ?? 'A payment', amount: m.amount, date: m.date })));
  }
  if (payday) { await ensureSetAsideExample(c, userId); await evaluateRules(c, userId, today, 'income_received', [payday]); }
  if (cause.type === 'transaction' && !cause.detail?.historical) await evaluateRules(c, userId, today, 'transaction_received');
  if (!cause.detail?.historical) await trackIncomePattern(c, userId, today);
  if (cause.type === 'day_passed' || cause.type === 'initial') { await ensureMeasures(c, userId); await evaluateRules(c, userId, today, 'schedule'); await checkGoals(c, userId, today); }
  return fts;
}

/** Day-by-day balance for the outlook chart: expected items on their date, day-to-day spending every day. */
export function projectBalance(today: Day, balance: number, items: { date: Day; amount: number; status: string }[], perDay: number, days: number) {
  const out: { date: Day; balance: number }[] = [];
  let b = balance;
  for (let i = 0; i <= days; i++) {
    const d = addDays(today, i);
    for (const it of items) if (it.status === 'expected' && (it.date === d || (i === 0 && it.date < d))) b += it.amount;
    if (i > 0) b -= perDay;
    out.push({ date: d, balance: b });
  }
  return out;
}
