import { CalcError, PERIODS, WINDOWS, evaluateGraph, referencedCalculations, type Graph, type GraphNode, type SourceResolver, type Value } from './calc.js';
import { addDays, addMonths, diffDays, monthStart, type Day } from './dates.js';
import type { Client } from './db.js';
import { dayToDayPerDay } from './forecast.js';
import { categoryById } from './reference.js';

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

/** [from, to] inclusive, plus a divisor for averages. */
export function periodRange(period: string, today: Day): { from: Day; to: Day; divide: number } {
  const m = monthStart(today);
  switch (period) {
    case 'this_month': return { from: m, to: today, divide: 1 };
    case 'last_month': return { from: addMonths(m, -1), to: addDays(m, -1), divide: 1 };
    case 'same_days_last_month': return { from: addMonths(m, -1), to: addMonths(today, -1), divide: 1 };
    case 'last_30_days': return { from: addDays(today, -29), to: today, divide: 1 };
    case 'previous_30_days': return { from: addDays(today, -59), to: addDays(today, -30), divide: 1 };
    case 'avg_3_months': return { from: addMonths(m, -3), to: addDays(m, -1), divide: 3 };
    case 'this_year': return { from: today.slice(0, 4) + '-01-01', to: today, divide: 1 };
  }
  throw new CalcError('Choose a period');
}

/** The day the next main income is expected; the end of the free-to-spend period. */
export async function periodEnd(c: Client, userId: string, today: Day): Promise<Day> {
  const r = await c.query(
    `SELECT f.expected_date FROM forecast_item f JOIN recurring_series s ON s.id = f.recurring_series_id
     JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
     WHERE f.user_id = $1 AND f.status = 'expected' AND f.expected_date > $2 AND s.direction = 'in'
       AND s.amount_expected = (SELECT max(amount_expected) FROM recurring_series WHERE user_id = $1 AND direction = 'in' AND status = 'active')
     ORDER BY f.expected_date LIMIT 1`, [userId, today]);
  return r.rows[0]?.expected_date ?? addMonths(monthStart(today), 1);
}

/** Reads the data blocks from the database. Calculation blocks evaluate the referenced graph. */
export function dataResolver(c: Client, userId: string, today: Day, stack: string[] = []): SourceResolver {
  const money = (v: unknown): Value => ({ type: 'money', value: Number(v) });
  let end: Promise<Day> | undefined;
  const untilIncome = () => (end ??= periodEnd(c, userId, today));
  const rollup = async (n: GraphNode, direction: 'in' | 'out', column: 'amount_sum' | 'txn_count') => {
    const p = String(n.params?.period ?? '');
    if (!(p in PERIODS)) throw new CalcError('Choose a period');
    const { from, to, divide } = periodRange(p, today);
    const args: unknown[] = [userId, from, to, direction];
    let scope = '';
    if (n.params?.category) {
      const cat = isUuid(n.params.category) ? categoryById(n.params.category) : undefined;
      if (!cat) throw new CalcError('Unknown category');
      args.push(cat.id);
      scope = `AND s.cat_l${cat.level} = $5`;
    }
    const r = await c.query(
      `SELECT coalesce(sum(s.${column}), 0)::bigint AS v FROM spend_daily s JOIN category k ON k.id = s.category_id
       WHERE s.user_id = $1 AND s.day BETWEEN $2 AND $3 AND s.direction = $4 AND k.kind <> 'transfer' ${scope}`, args);
    return Math.round(r.rows[0].v / divide);
  };
  const expected = async (n: GraphNode, sign: 1 | -1) => {
    const w = String(n.params?.window ?? '');
    if (!(w in WINDOWS)) throw new CalcError('Choose when');
    // "Until next income" stops the day before it arrives; the others include their last day.
    const before = w === 'until_income' ? await untilIncome() : addDays(today, w === 'next_7_days' ? 8 : 31);
    const r = await c.query(
      `SELECT coalesce(sum(abs(f.amount_expected)), 0)::bigint AS v FROM forecast_item f JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
       WHERE f.user_id = $1 AND f.status = 'expected' AND f.expected_date < $2 AND sign(f.amount_expected) = $3`, [userId, before, sign]);
    return money(r.rows[0].v);
  };
  return async (n) => {
    switch (n.type) {
      case 'spending': return money(await rollup(n, 'out', 'amount_sum'));
      case 'income': return money(await rollup(n, 'in', 'amount_sum'));
      case 'transaction_count': return { type: 'number', value: await rollup(n, 'out', 'txn_count') };
      case 'balance': {
        const all = n.params?.scope === 'all';
        const r = await c.query(`SELECT coalesce(sum(balance), 0)::bigint AS v FROM account WHERE user_id = $1 AND status = 'active' AND (in_free_to_spend OR $2)`, [userId, all]);
        return money(r.rows[0].v);
      }
      case 'day_to_day': return money(await dayToDayPerDay(c, userId, today));
      case 'expected_payments': return expected(n, -1);
      case 'expected_income': return expected(n, 1);
      case 'days_left': return { type: 'number', value: Math.max(1, diffDays(await untilIncome(), today)) };
      case 'safety_buffer': return money((await c.query(`SELECT coalesce((SELECT safety_buffer FROM budget_settings WHERE user_id = $1), 0)::bigint AS v`, [userId])).rows[0].v);
      case 'goal_reservations': return money((await c.query(`SELECT coalesce(sum(monthly_reservation), 0)::bigint AS v FROM goal WHERE user_id = $1 AND status = 'active'`, [userId])).rows[0].v);
      case 'calculation': {
        const id = n.params?.calculation;
        if (!isUuid(id)) throw new CalcError('Choose a calculation');
        if (stack.includes(id)) throw new CalcError('This calculation would use itself');
        if (stack.length > 8) throw new CalcError('Calculations are nested too deep');
        const g = await loadGraph(c, userId, id);
        if (!g) throw new CalcError('That calculation no longer exists');
        const r = await evaluateGraph(g, dataResolver(c, userId, today, [...stack, id]));
        if (!r.result.value) throw new CalcError('The calculation it uses has a problem');
        return r.result.value;
      }
    }
    throw new CalcError('Unknown block');
  };
}

export async function loadGraph(c: Client, userId: string, calculationId: string): Promise<Graph | null> {
  const r = await c.query(
    `SELECT v.graph FROM calculation k JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version
     WHERE k.id = $1 AND k.status = 'active' AND (k.owner_user_id IS NULL OR k.owner_user_id = $2)`, [calculationId, userId]);
  return r.rows[0]?.graph ?? null;
}

/** True when saving `graph` as calculation `selfId` would make a calculation depend on itself. */
export async function wouldCycle(c: Client, userId: string, selfId: string, graph: Graph): Promise<boolean> {
  const seen = new Set<string>();
  const walk = async (g: Graph): Promise<boolean> => {
    for (const ref of referencedCalculations(g)) {
      if (ref === selfId) return true;
      if (seen.has(ref)) continue;
      seen.add(ref);
      const next = await loadGraph(c, userId, ref);
      if (next && (await walk(next))) return true;
    }
    return false;
  };
  return walk(graph);
}
