/**
 * The whole financial situation over time: what the accounts held at the end of each month, what
 * came in and went out, where it went, and the goals next to it. Numbers and trends only: nothing
 * here says whether a number is good or bad.
 */
import { addMonths, monthStart, toDate, type Day } from './dates.js';
import { type Client } from './db.js';
import { goalStatus, loadGoals } from './goals.js';
import { t } from './i18n.js';
import { locale } from './language.js';
import { categoryById, categoryIcon, categoryName } from './reference.js';
import { money0 } from './values.js';

const monthName = (m: Day) =>
  toDate(m).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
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

/**
 * Plain observations from the series. `full` is the number of complete months (the current one is
 * left out); the comparisons take the last `n` complete months against the same months a year
 * earlier, or against the `n` before them while there is less than a year more of history.
 */
export function observations(p: Omit<Picture, 'facts'>, sub: { name: string; spending: number[] }[]): string[] {
  const full = p.months.length - 1;
  const out: string[] = [];
  if (full < 2) return [t('There is less than two months of history: trends appear once more months are in.')];
  const n = Math.min(6, Math.floor(full / 2));
  // With enough history the same months a year earlier are the fair comparison: holiday pay and holidays fall in the same place.
  const back = full >= n + 12 ? 12 : n;
  const recent = (xs: number[]) => xs.slice(full - n, full),
    before = (xs: number[]) => xs.slice(full - n - back, full - back);
  // The stretches a sentence names, in the user's language.
  const span = n === 1 ? t('last month') : t('the last {n} months', { n }),
    prior =
      back === 12
        ? t('the same months a year earlier')
        : n === 1
          ? t('the month before')
          : t('the {n} months before', { n });
  const last = p.worth.total.length - 1;

  // What there is
  const yearAgo = last - 12 >= 0 ? last - 12 : 0;
  const since = last - 12 >= 0 ? t('A year ago') : t('At the end of {month}', { month: monthName(p.months[0]) });
  const dw = p.worth.total[last] - p.worth.total[yearAgo];
  const hold = { amount: money0(p.worth.total[last]) };
  const was = { since, amount: money0(p.worth.total[yearAgo]), difference: money0(Math.abs(dw)) };
  out.push(
    `${
      p.worth.invested[last] > 0
        ? t('Together your accounts and investments hold {amount} today.', hold)
        : t('Together your accounts hold {amount} today.', hold)
    } ${
      dw >= 0
        ? t('{since} that was {amount}: {difference} more now.', was)
        : t('{since} that was {amount}: {difference} less now.', was)
    }`,
  );
  if (p.worth.invested[last] > 0) {
    const values = p.investments.map((x) =>
      t('{name} was worth {value} on {day}, by your own figure.', {
        name: x.name,
        value: money0(x.value),
        day: new Date(`${x.valueOn}T00:00:00Z`).toLocaleDateString(locale(), {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }),
      }),
    );
    out.push(
      [
        t('You have put {amount} into investments, after what came back; {since} that was {before}.', {
          amount: money0(p.worth.invested[last]),
          since: since.toLowerCase(),
          before: money0(p.worth.invested[yearAgo]),
        }),
        t('What you have counts it at what you put in, because the bank does not show its value.'),
        ...values,
      ].join(' '),
    );
  }
  if (p.worth.savings.some((v) => v !== 0)) {
    const vars = {
      from: money0(p.worth.savings[yearAgo]),
      to: money0(p.worth.savings[last]),
      amount: money0(Math.abs(avg(recent(p.saved)))),
      span,
    };
    out.push(
      avg(recent(p.saved)) >= 0
        ? t(
            'Savings went from {from} to {to} in that time; about {amount} a month went into savings over {span}.',
            vars,
          )
        : t(
            'Savings went from {from} to {to} in that time; about {amount} a month came out of savings over {span}.',
            vars,
          ),
    );
  }

  // What comes in and goes out
  const flow = (xs: number[], income: boolean) => {
    const a = avg(recent(xs)),
      b = avg(before(xs));
    if (!a && !b) return;
    const pct = b ? Math.round(((a - b) / b) * 100) : null;
    const vars = {
      amount: money0(a),
      before: money0(b),
      span,
      prior,
      pct: pct === null ? '' : `${pct > 0 ? '+' : ''}${pct}%`,
    };
    out.push(
      pct !== null && Math.abs(pct) < 3
        ? income
          ? t('Income has been steady: about {amount} a month came in over {span}, as in {prior}.', vars)
          : t('Spending has been steady: about {amount} a month went out over {span}, as in {prior}.', vars)
        : pct === null
          ? income
            ? t('About {amount} a month came in over {span}, against {before} in {prior}.', vars)
            : t('About {amount} a month went out over {span}, against {before} in {prior}.', vars)
          : income
            ? t('About {amount} a month came in over {span}, against {before} in {prior} ({pct}).', vars)
            : t('About {amount} a month went out over {span}, against {before} in {prior} ({pct}).', vars),
    );
  };
  flow(p.income, true);
  flow(p.spending, false);
  const m = Math.min(12, full);
  const inc = sum(p.income.slice(full - m, full)),
    spent = sum(p.spending.slice(full - m, full));
  const moreIn = p.income.slice(full - m, full).filter((v, i) => v > p.spending[full - m + i]).length;
  if (inc > 0)
    out.push(
      t(
        'Over the last {months} months {pct}% of what came in was not spent: {amount} a month on average. In {more} of those {months} months more came in than went out.',
        {
          months: m,
          pct: Math.round(((inc - spent) / inc) * 100),
          amount: money0((inc - spent) / m),
          more: moreIn,
        },
      ),
    );
  const fixed = avg(recent(p.fixed)),
    going = avg(recent(p.spending));
  if (fixed > 0 && going > 0)
    out.push(
      t(
        'Payments that return, such as rent, insurance and subscriptions, were about {amount} a month: {pct}% of what went out.',
        { amount: money0(fixed), pct: Math.round((fixed / going) * 100) },
      ),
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
  for (const c of moves) {
    const vars = {
      name: c.name,
      month: c.first >= 0 ? monthName(p.months[c.first]) : '',
      now: money0(c.now),
      was: money0(c.was),
      difference: money0(Math.abs(c.now - c.was)),
      prior,
    };
    out.push(
      c.was < 500 && c.first >= full - n
        ? t('{name} first appears in {month} and is now about {now} a month.', vars)
        : c.now < 500
          ? t('{name} was about {was} a month in {prior} and has all but stopped.', vars)
          : c.now >= c.was
            ? t('{name} is {difference} a month more than in {prior}: {now} against {was}.', vars)
            : t('{name} is {difference} a month less than in {prior}: {now} against {was}.', vars),
    );
  }

  // The months that stand out
  if (full >= 12) {
    const top = p.spending
      .slice(0, full)
      .map((v, i) => ({ v, i }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 2);
    const usual = [...p.spending.slice(0, full)].sort((a, b) => a - b)[Math.floor(full / 2)];
    const vars = {
      first: monthName(p.months[top[0].i]),
      firstAmount: money0(top[0].v),
      second: monthName(p.months[top[1].i]),
      secondAmount: money0(top[1].v),
      usual: money0(usual),
    };
    if (top[0].v > usual * 1.15)
      out.push(
        top[1].v > usual * 1.15
          ? t(
              'The months in which most went out were {first} ({firstAmount}) and {second} ({secondAmount}); a usual month is around {usual}.',
              vars,
            )
          : t('The month in which most went out was {first} ({firstAmount}); a usual month is around {usual}.', vars),
      );
  }

  // Goals next to it
  if (p.goals.length) {
    const g = p.goalTotals;
    const vars = {
      n: p.goals.length,
      target: money0(g.target),
      balance: money0(g.balance),
      pct: Math.round((g.balance / Math.max(1, g.target)) * 100),
      needed: money0(g.neededPerMonth),
      span,
      saved: money0(avg(recent(p.saved))),
    };
    out.push(
      p.goals.length === 1
        ? t(
            'Your goal adds up to {target}, of which {balance} is there ({pct}%). Reaching it by its date takes {needed} a month from here; over {span} about {saved} a month went into savings.',
            vars,
          )
        : t(
            'Your {n} goals add up to {target}, of which {balance} is there ({pct}%). Reaching them by their dates takes {needed} a month from here; over {span} about {saved} a month went into savings.',
            vars,
          ),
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
        name: ((k) => (k ? categoryName(k) : t('Other')))(categoryById(id)),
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
