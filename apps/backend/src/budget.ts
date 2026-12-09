import type { Client } from './db.js';
import { addDays, addMonths, diffDays, monthStart, type Day } from './dates.js';
import { dayToDayPerDay, refreshForecast } from './forecast.js';
import { refreshRecurring } from './recurring.js';

export interface FreeToSpendInput {
  today: Day;
  balance: number;
  periodEnd: Day; // the day the next main income arrives (exclusive)
  items: { date: Day; amount: number; status: string }[]; // signed
  dayToDayPerDay: number;
  goals: number;
  buffer: number;
}

export interface FreeToSpend {
  amount: number;
  perDay: number;
  periodEnd: Day;
  daysLeft: number;
  breakdown: { balance: number; expectedIncome: number; expectedPayments: number; dayToDay: number; dayToDayPerDay: number; goals: number; buffer: number };
}

export function computeFreeToSpend(i: FreeToSpendInput): FreeToSpend {
  const daysLeft = Math.max(1, diffDays(i.periodEnd, i.today));
  const open = i.items.filter((x) => x.status === 'expected' && x.date < i.periodEnd);
  const expectedIncome = open.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0);
  const expectedPayments = -open.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0);
  const dayToDay = i.dayToDayPerDay * daysLeft;
  const amount = i.balance + expectedIncome - expectedPayments - dayToDay - i.goals - i.buffer;
  return {
    amount, perDay: Math.round(amount / daysLeft), periodEnd: i.periodEnd, daysLeft,
    breakdown: { balance: i.balance, expectedIncome, expectedPayments, dayToDay, dayToDayPerDay: i.dayToDayPerDay, goals: i.goals, buffer: i.buffer },
  };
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
  const missed = await refreshForecast(c, userId, today, settings.missed_grace_days);

  const balance = (await c.query(`SELECT coalesce(sum(balance), 0)::bigint AS b FROM account WHERE user_id = $1 AND in_free_to_spend AND status = 'active'`, [userId])).rows[0].b;
  const items = (await c.query(
    `SELECT f.expected_date AS date, f.amount_expected AS amount, f.status FROM forecast_item f
     JOIN account a ON a.id = f.account_id AND a.in_free_to_spend WHERE f.user_id = $1`, [userId])).rows;
  const income = (await c.query(
    `SELECT f.expected_date FROM forecast_item f JOIN recurring_series s ON s.id = f.recurring_series_id
     JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
     WHERE f.user_id = $1 AND f.status = 'expected' AND f.expected_date > $2 AND s.direction = 'in'
       AND s.amount_expected = (SELECT max(amount_expected) FROM recurring_series WHERE user_id = $1 AND direction = 'in' AND status = 'active')
     ORDER BY f.expected_date LIMIT 1`, [userId, today])).rows[0];
  const periodEnd: Day = income?.expected_date ?? addMonths(monthStart(today), 1);
  const goals = (await c.query(`SELECT coalesce(sum(monthly_reservation), 0)::bigint AS g FROM goal WHERE user_id = $1 AND status = 'active'`, [userId])).rows[0].g;
  const fts = computeFreeToSpend({ today, balance, periodEnd, items, dayToDayPerDay: await dayToDayPerDay(c, userId, today), goals, buffer: settings.safety_buffer });

  // Free to spend is the system calculation sys.free_to_spend: its latest value sits in the generic
  // result table and its timeline in calculation_history, like any other calculation.
  const calc = (await c.query(`SELECT id FROM calculation WHERE ref = 'sys.free_to_spend'`)).rows[0].id;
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
