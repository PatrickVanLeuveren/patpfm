/**
 * The whole financial situation over time: what the accounts held at the end of each month, what
 * came in and went out, where it went, and the goals next to it. Numbers and trends only: nothing
 * here says whether a number is good or bad.
 */
import { addMonths, monthStart, toDate, type Day } from './dates.js';
import { type Client } from './db.js';
import { goalStatus, loadGoals } from './goals.js';
import { categoryById, categoryIcon } from './reference.js';
import { money0 } from './values.js';

const monthName = (m: Day) =>
  toDate(m).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const GROUPS: Record<string, 'payment' | 'savings' | 'other'> = {
  current: 'payment',
  savings: 'savings',
  credit_card: 'other',
  cash: 'other',
  other: 'other',
};

export interface Picture {
  today: Day;
  /** Month starts, oldest first; the last one is the current month, which is not complete. */
  months: Day[];
  /** What the accounts held at the end of each month; the last value is today. */
  /** What the accounts held at the end of each month, plus what was put into investments (net, from the bank); the last value is today. */
  worth: { payment: number[]; savings: number[]; other: number[]; invested: number[]; total: number[] };
  /** The latest values the user entered for their investment plans, with the day they read them. */
  investments: { name: string; value: number; valueOn: Day }[];
  income: number[];
  spending: number[];
  /** The part of spending that belongs to a recurring pattern. */
  fixed: number[];
  /** What the savings accounts grew or shrank by. */
  saved: number[];
  categories: { id: string; name: string; icon: string; spending: number[] }[];
  goals: {
    id: string;
    name: string;
    target: number;
    balance: number;
    startDate: Day;
    targetDate: Day;
    progress: number;
    expectedByNow: number;
    neededPerMonth: number;
    daysLeft: number;
  }[];
  goalTotals: { target: number; balance: number; neededPerMonth: number };
  facts: string[];
}

/** "about €85 a month more than" / "less than", from two monthly averages. */
const versus = (now: number, before: number) =>
  `${money0(Math.abs(now - before))} a month ${now >= before ? 'more' : 'less'} than`;

/**
 * Plain observations from the series. `full` is the number of complete months (the current one is
 * left out); the comparisons take the last `n` complete months against the same months a year
 * earlier, or against the `n` before them while there is less than a year more of history.
 */
export function observations(p: Omit<Picture, 'facts'>, sub: { name: string; spending: number[] }[]): string[] {
  const full = p.months.length - 1;
  const out: string[] = [];
  if (full < 2) return ['There is less than two months of history: trends appear once more months are in.'];
  const n = Math.min(6, Math.floor(full / 2));
  // With enough history the same months a year earlier are the fair comparison: holiday pay and holidays fall in the same place.
  const back = full >= n + 12 ? 12 : n;
  const recent = (xs: number[]) => xs.slice(full - n, full),
    before = (xs: number[]) => xs.slice(full - n - back, full - back);
  const span = n === 1 ? 'last month' : `the last ${n} months`,
    prior = back === 12 ? 'the same months a year earlier' : n === 1 ? 'the month before' : `the ${n} months before`;
  const last = p.worth.total.length - 1;

  // What there is
  const yearAgo = last - 12 >= 0 ? last - 12 : 0;
  const since = last - 12 >= 0 ? 'A year ago' : `At the end of ${monthName(p.months[0])}`;
  const dw = p.worth.total[last] - p.worth.total[yearAgo];
  out.push(
    `Together ${p.worth.invested[last] > 0 ? 'your accounts and investments' : 'your accounts'} hold ${money0(p.worth.total[last])} today. ${since} that was ${money0(p.worth.total[yearAgo])}: ${money0(Math.abs(dw))} ${dw >= 0 ? 'more' : 'less'} now.`,
  );
  if (p.worth.invested[last] > 0) {
    const values = p.investments.map(
      (x) =>
        `${x.name} was worth ${money0(x.value)} on ${new Date(`${x.valueOn}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, by your own figure`,
    );
    out.push(
      `You have put ${money0(p.worth.invested[last])} into investments, after what came back; ${since.toLowerCase()} that was ${money0(p.worth.invested[yearAgo])}. What you have counts it at what you put in, because the bank does not show its value${values.length ? `. ${values.join('. ')}` : ''}.`,
    );
  }
  if (p.worth.savings.some((v) => v !== 0)) {
    out.push(
      `Savings went from ${money0(p.worth.savings[yearAgo])} to ${money0(p.worth.savings[last])} in that time; about ${money0(Math.abs(avg(recent(p.saved))))} a month ${avg(recent(p.saved)) >= 0 ? 'went into' : 'came out of'} savings over ${span}.`,
    );
  }

  // What comes in and goes out
  const flow = (label: string, xs: number[], verb: string) => {
    const a = avg(recent(xs)),
      b = avg(before(xs));
    if (!a && !b) return;
    const pct = b ? Math.round(((a - b) / b) * 100) : null;
    out.push(
      pct !== null && Math.abs(pct) < 3
        ? `${label} has been steady: about ${money0(a)} a month ${verb} over ${span}, as in ${prior}.`
        : `About ${money0(a)} a month ${verb} over ${span}, against ${money0(b)} in ${prior}${pct === null ? '' : ` (${pct > 0 ? '+' : ''}${pct}%)`}.`,
    );
  };
  flow('Income', p.income, 'came in');
  flow('Spending', p.spending, 'went out');
  const m = Math.min(12, full);
  const inc = sum(p.income.slice(full - m, full)),
    spent = sum(p.spending.slice(full - m, full));
  const moreIn = p.income.slice(full - m, full).filter((v, i) => v > p.spending[full - m + i]).length;
  if (inc > 0)
    out.push(
      `Over the last ${m} months ${Math.round(((inc - spent) / inc) * 100)}% of what came in was not spent: ${money0((inc - spent) / m)} a month on average. In ${moreIn} of those ${m} months more came in than went out.`,
    );
  const fixed = avg(recent(p.fixed)),
    going = avg(recent(p.spending));
  if (fixed > 0 && going > 0)
    out.push(
      `Payments that return, such as rent, insurance and subscriptions, were about ${money0(fixed)} a month: ${Math.round((fixed / going) * 100)}% of what went out.`,
    );

  // Where it goes: the largest moves
  const moves = sub
    .map((c) => ({
      name: c.name,
      now: avg(recent(c.spending)),
      was: avg(before(c.spending)),
      first: c.spending.findIndex((v) => v > 0),
    }))
    .filter((c) => Math.abs(c.now - c.was) >= 2500)
    .sort((a, b) => Math.abs(b.now - b.was) - Math.abs(a.now - a.was))
    .slice(0, 3);
  for (const c of moves)
    out.push(
      c.was < 500 && c.first >= full - n
        ? `${c.name} first appears in ${monthName(p.months[c.first])} and is now about ${money0(c.now)} a month.`
        : c.now < 500
          ? `${c.name} was about ${money0(c.was)} a month in ${prior} and has all but stopped.`
          : `${c.name} is ${versus(c.now, c.was)} in ${prior}: ${money0(c.now)} against ${money0(c.was)}.`,
    );

  // The months that stand out
  if (full >= 12) {
    const top = p.spending
      .slice(0, full)
      .map((v, i) => ({ v, i }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 2);
    const usual = [...p.spending.slice(0, full)].sort((a, b) => a - b)[Math.floor(full / 2)];
    if (top[0].v > usual * 1.15)
      out.push(
        top[1].v > usual * 1.15
          ? `The months in which most went out were ${monthName(p.months[top[0].i])} (${money0(top[0].v)}) and ${monthName(p.months[top[1].i])} (${money0(top[1].v)}); a usual month is around ${money0(usual)}.`
          : `The month in which most went out was ${monthName(p.months[top[0].i])} (${money0(top[0].v)}); a usual month is around ${money0(usual)}.`,
      );
  }

  // Goals next to it
  if (p.goals.length) {
    const g = p.goalTotals;
    out.push(
      `Your ${p.goals.length === 1 ? 'goal' : `${p.goals.length} goals`} add${p.goals.length === 1 ? 's' : ''} up to ${money0(g.target)}, of which ${money0(g.balance)} is there (${Math.round((g.balance / Math.max(1, g.target)) * 100)}%). ` +
        `Reaching ${p.goals.length === 1 ? 'it' : 'them'} by ${p.goals.length === 1 ? 'its date' : 'their dates'} takes ${money0(g.neededPerMonth)} a month from here; over ${span} about ${money0(avg(recent(p.saved)))} a month went into savings.`,
    );
  }
  return out;
}

export async function loadPicture(c: Pick<Client, 'query'>, userId: string, day: Day, span = 24): Promise<Picture> {
  const thisMonth = monthStart(day);
  const firstTx = (await c.query(`SELECT min(booking_date) AS d FROM transaction WHERE user_id = $1`, [userId])).rows[0]
    .d as Day | null;
  const earliest = addMonths(thisMonth, -(span - 1));
  const start = firstTx && monthStart(firstTx) > earliest ? monthStart(firstTx) : earliest;
  const months: Day[] = [];
  for (let m = start; m <= thisMonth; m = addMonths(m, 1)) months.push(m);
  const at = new Map(months.map((m, i) => [m, i]));
  const zeros = () => months.map(() => 0);

  // Balances: today's balance minus everything booked after the end of each month.
  const worth = { payment: zeros(), savings: zeros(), other: zeros(), invested: zeros(), total: zeros() };
  const saved = zeros();
  const accounts = (
    await c.query(
      `SELECT id, type, coalesce(balance, 0)::float8 AS balance FROM account WHERE user_id = $1 AND status = 'active'`,
      [userId],
    )
  ).rows;
  const flows = (
    await c.query(
      `SELECT t.account_id AS id, date_trunc('month', t.booking_date)::date AS month, sum(t.amount)::float8 AS flow
     FROM transaction t JOIN account a ON a.id = t.account_id AND a.status = 'active' WHERE t.user_id = $1 AND t.booking_date >= $2 GROUP BY 1, 2`,
      [userId, start],
    )
  ).rows;
  for (const a of accounts) {
    const flow = zeros();
    for (const f of flows) if (f.id === a.id && at.has(f.month)) flow[at.get(f.month)!] = f.flow;
    let balance = a.balance;
    for (let i = months.length - 1; i >= 0; i--) {
      worth[GROUPS[a.type] ?? 'other'][i] += balance;
      worth.total[i] += balance;
      if (a.type === 'savings') saved[i] += flow[i];
      balance -= flow[i];
    }
  }

  // Investments: what went to investment providers minus what came back, up to the end of each month.
  // The bank shows the deposits, not the value, so this is what was put in.
  const inv = (
    await c.query(
      `SELECT CASE WHEN t.booking_date < $2 THEN NULL ELSE date_trunc('month', t.booking_date)::date END AS month, -sum(t.amount)::float8 AS net
     FROM transaction t JOIN category k ON k.id = t.category_id AND k.path <@ 'investing'
     WHERE t.user_id = $1 AND t.status = 'booked' GROUP BY 1`,
      [userId, start],
    )
  ).rows;
  let put = inv.find((r) => r.month === null)?.net ?? 0;
  for (let i = 0; i < months.length; i++) {
    put += inv.find((r) => r.month === months[i])?.net ?? 0;
    worth.invested[i] = put;
    worth.total[i] += put;
  }
  const investments = (
    await c.query(
      `SELECT coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Investments') AS name, (p.facts->>'value')::float8 AS value, p.facts->>'valueOn' AS "valueOn"
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'investment' AND p.status = 'active' AND p.facts->>'value' IS NOT NULL ORDER BY 1`,
      [userId],
    )
  ).rows;

  // In and out per month and per category, from the monthly rollup; money between own accounts never counts.
  const income = zeros(),
    spending = zeros(),
    fixed = zeros();
  const l1 = new Map<string, number[]>(),
    l2 = new Map<string, number[]>();
  const rows = (
    await c.query(
      `SELECT s.month, s.direction, s.cat_l1 AS l1, coalesce(s.cat_l2, s.cat_l1) AS l2, sum(s.amount_sum)::float8 AS amount
     FROM spend_monthly s JOIN category k ON k.id = s.category_id AND k.kind <> 'transfer'
     WHERE s.user_id = $1 AND s.month >= $2 GROUP BY 1, 2, 3, 4`,
      [userId, start],
    )
  ).rows;
  for (const r of rows) {
    const i = at.get(r.month);
    if (i === undefined) continue;
    if (r.direction === 'in') {
      income[i] += r.amount;
      continue;
    }
    spending[i] += r.amount;
    for (const [map, id] of [
      [l1, r.l1],
      [l2, r.l2],
    ] as const) {
      if (!map.has(id)) map.set(id, zeros());
      map.get(id)![i] += r.amount;
    }
  }
  for (const r of (
    await c.query(
      `SELECT date_trunc('month', booking_date)::date AS month, -sum(amount)::float8 AS amount FROM transaction
     WHERE user_id = $1 AND booking_date >= $2 AND amount < 0 AND recurring_series_id IS NOT NULL AND NOT is_internal_transfer
       AND NOT EXISTS (SELECT 1 FROM category k WHERE k.id = transaction.category_id AND k.kind = 'transfer') GROUP BY 1`,
      [userId, start],
    )
  ).rows)
    if (at.has(r.month)) fixed[at.get(r.month)!] = r.amount;
  const named = (map: Map<string, number[]>) =>
    [...map]
      .map(([id, series]) => ({
        id,
        name: categoryById(id)?.name ?? 'Other',
        icon: categoryIcon(id),
        spending: series,
      }))
      .sort((a, b) => sum(b.spending) - sum(a.spending));

  const goals = (await loadGoals(c, userId)).map((g) => {
    const s = goalStatus(g, day);
    return {
      id: g.id,
      name: g.name,
      target: g.target,
      balance: g.balance,
      startDate: g.startDate,
      targetDate: g.targetDate,
      progress: Math.round(s.progress * 10) / 10,
      expectedByNow: s.expectedByNow,
      neededPerMonth: s.neededPerMonth,
      daysLeft: s.daysLeft,
    };
  });
  const goalTotals = {
    target: sum(goals.map((g) => g.target)),
    balance: sum(goals.map((g) => g.balance)),
    neededPerMonth: sum(goals.map((g) => g.neededPerMonth)),
  };
  const picture = {
    today: day,
    months,
    worth,
    investments,
    income,
    spending,
    fixed,
    saved,
    categories: named(l1),
    goals,
    goalTotals,
  };
  return { ...picture, facts: observations(picture, named(l2)) };
}
