import { pool, tx, type Client } from './db.js';
import { addDays, addMonths, diffDays, monthStart, today, type Day } from './dates.js';
import { incomePattern, loadIncomeSeries } from './finmonth.js';
import { goalStatus, loadGoals } from './goals.js';
import { loadBudgets } from './budgets.js';
import { dayToDayPerDay } from './forecast.js';
import { projectBalance } from './projection.js';
import { balanceHistory, buildTrend, TREND_WINDOW } from './trend.js';

/**
 * How well the app looks after a user. The questions a user has about their money, how the app
 * answers each, and a score for how well that answer is arranged for this particular user.
 * The score is about the app's work, read from data the app already has; it is for the people
 * who improve the app and is not shown to the user.
 */

export interface Question {
  key: string;
  question: string;
  answer: string;
  where: string[];
  weight: number;
  stress: string;
}

export const QUESTIONS: Question[] = [
  {
    key: 'spend',
    weight: 20,
    question: 'Can I spend this?',
    answer:
      'One number: what is free to spend until the next income, also per day. It is the balance plus expected income, minus expected payments, usual day-to-day spending, what is kept apart for goals and bills, and the buffer. It opens up into every step with the data behind it.',
    where: ['Home', 'Free to spend explained', 'Calculations (sys.free_to_spend)'],
    stress: 'Replaces mental arithmetic at the checkout with one number that already has the rent in it.',
  },
  {
    key: 'short',
    weight: 20,
    question: 'Will I make it to payday?',
    answer:
      'The projected balance per day with its lowest point, built from predicted payments and incomes on banking days. When a dip below zero or below the buffer is predicted, a measure says so in advance and offers ways out.',
    where: ['Outlook', 'Measures: predicted dip, balance below buffer', 'Preferences: safety buffer'],
    stress: 'The bad news comes while there is still time to act, with something to do next to it.',
  },
  {
    key: 'where',
    weight: 15,
    question: 'Where does my money go?',
    answer:
      'Every transaction gets a merchant and a category on four levels. Insights shows spending per category and merchant for a period or one chosen month, with the transactions behind every number.',
    where: ['Insights', 'Transactions', 'Merchant pages'],
    stress: 'No sorting by hand, and no guessing what a bank description means.',
  },
  {
    key: 'coming',
    weight: 15,
    question: 'What is coming up?',
    answer:
      'Recurring payments and incomes are recognised and predicted, moved to the right banking day, next to direct debits the bank announced. A payment that does not come is flagged; a subscription that raises its price gives a nudge.',
    where: ['Outlook', 'Recurring and subscriptions', 'Nudges'],
    stress: 'No surprises: the yearly insurance is on the list months before it is collected.',
  },
  {
    key: 'ahead',
    weight: 10,
    question: 'Am I getting ahead or falling behind?',
    answer:
      'The balance without its payday spike as a trend per month, the savings rate against the rate the user aims for, and the whole situation over time in numbers and sentences without a verdict.',
    where: ['Outlook: where your balance is heading', 'Picture', 'Measures: savings rate'],
    stress: 'A slow slide is visible early and stated as a number, not as a judgement.',
  },
  {
    key: 'goals',
    weight: 10,
    question: 'Will I reach what I am saving for?',
    answer:
      'Goals with a target and a date show the pace needed and the pace so far. On payday the app proposes the monthly amounts and can ask the bank to move them.',
    where: ['Goals', 'Pay yourself first', 'Measures: money left before payday, round-ups'],
    stress: 'Saving happens first and by itself, so what is left can be spent without guilt.',
  },
  {
    key: 'grip',
    weight: 10,
    question: 'Do I keep my spending in hand?',
    answer:
      'A budget per category for the financial month, with what is left per week and a mark for the pace; a measure warns when a budget goes fast.',
    where: ['Insights: budgets', 'Measures: budget going fast, spending faster than usual'],
    stress: 'A weekly amount is easier to live with than a monthly total discovered afterwards.',
  },
  {
    key: 'calm',
    weight: 10,
    question: 'Can I stop thinking about it?',
    answer:
      'The app speaks when something needs attention and is quiet otherwise: one nudge per subject, nothing for historical data, every rule can be changed or hidden, and nothing is left open that needs the user.',
    where: ['Nudges', 'Nudge rules', 'Preferences'],
    stress: 'Attention is treated as scarce: fewer, better-timed messages.',
  },
];

/** How the app is built to take financial stress away, independent of any one user. */
export const CALM: { title: string; how: string; where: string }[] = [
  {
    title: 'One honest number',
    how: 'Free to spend already has the coming payments, the goals, the bill reserve and the buffer taken off, so a positive number can be spent without a second thought.',
    where: 'Home',
  },
  {
    title: 'No surprises',
    how: 'Payments and incomes are predicted on the banking day they will really happen; announced direct debits and yearly bills are in the outlook long before they are collected; bill smoothing sets a monthly part aside for them.',
    where: 'Outlook, Recurring',
  },
  {
    title: 'Early, with a way out',
    how: 'A predicted dip is reported days or weeks ahead and comes with options (move from savings, shift a planned payment), not just a warning.',
    where: 'Measures',
  },
  {
    title: 'Everything can be opened',
    how: 'Every number shows how it was worked out and from which transactions. A number you can check is a number you can trust.',
    where: 'Free to spend explained, predictions, calculations',
  },
  {
    title: 'No judgement',
    how: 'The financial picture states numbers and trends without good or bad colours and without verdicts. Spending more is written as a number, never as a failure.',
    where: 'Picture',
  },
  {
    title: 'Quiet by default',
    how: 'A nudge appears once per subject, historical loads raise none, a measure can be hidden for the day and every rule can be changed or switched off.',
    where: 'Nudges',
  },
  {
    title: 'A buffer between you and zero',
    how: 'The safety buffer is kept out of free to spend, so an unexpected bill does not immediately mean a negative balance.',
    where: 'Preferences',
  },
  {
    title: 'Saving without effort',
    how: 'On payday the goal amounts are proposed first; round-ups and money left before payday are offered to move in one tap.',
    where: 'Goals, Measures',
  },
  {
    title: 'The user stays in control',
    how: 'The app never moves money by itself: it asks the bank only after the user says so, and follows the outcome. A correction by the user beats every automatic decision.',
    where: 'Transfers, Transactions',
  },
];

export interface Facts {
  historyDays: number;
  incomeReason: 'one_monthly' | 'none' | 'not_monthly' | 'several';
  incomePerMonth: number;
  spendingPerMonth: number;
  fixedPerMonth: number;
  freeToSpend: number | null;
  buffer: number;
  lowPoint: number | null;
  daysBelowZero: number;
  spent90: number;
  uncategorised90: number;
  unknownMerchant90: number;
  patterns: number;
  certainty: number;
  missed: number;
  trendPerMonth: number | null;
  savingsTarget: number;
  goals: number;
  goalsOnPace: number;
  budgets: number;
  budgetsWithin: number;
  nudges30: number;
  expiredConsents: number;
  rent: number;
  mortgage: number;
  children: number;
  savings: number;
  otherBanks: number;
}

export interface Indicator {
  label: string;
  value: string;
  points: number | null;
}
export interface Part {
  key: string;
  score: number | null;
  indicators: Indicator[];
}
export interface Care {
  total: number;
  label: string;
  parts: Part[];
  traits: Record<string, string>;
}

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
const eur = (cents: number) => `${cents < 0 ? '−' : ''}€${Math.round(Math.abs(cents) / 100).toLocaleString('en-GB')}`;
const pct = (v: number) => `${Math.round(v)}%`;
export const careLabel = (score: number) =>
  score >= 75 ? 'Well arranged' : score >= 50 ? 'Partly arranged' : 'Needs attention';

export const TRAITS: Record<string, string> = {
  income: 'Income',
  level: 'Income per month',
  housing: 'Housing',
  children: 'Children',
  savings: 'Savings',
  fixed: 'Fixed costs',
  history: 'History in the app',
  banks: 'Banks',
};

/** Pure: the score and the characteristics for one user, from facts read out of the database. */
export function scoreFacts(f: Facts): Care {
  const months = f.historyDays / 30;
  const savingsRate = f.incomePerMonth > 0 ? ((f.incomePerMonth - f.spendingPerMonth) / f.incomePerMonth) * 100 : null;
  const ind = (label: string, value: string, points: number | null): Indicator => ({
    label,
    value,
    points: points === null ? null : clamp(points),
  });
  const indicators: Record<string, Indicator[]> = {
    spend: [
      ind(
        'A regular income is recognised',
        {
          one_monthly: 'one monthly income',
          several: 'several incomes of similar size',
          not_monthly: 'income that is not monthly',
          none: 'none found',
        }[f.incomeReason],
        { one_monthly: 100, several: 60, not_monthly: 60, none: 0 }[f.incomeReason],
      ),
      ind(
        'Free to spend is worked out and not negative',
        f.freeToSpend === null ? 'no value' : eur(f.freeToSpend),
        f.freeToSpend === null ? 0 : f.freeToSpend >= 0 ? 100 : 30,
      ),
    ],
    short: [
      ind(
        'Lowest predicted balance in the next 60 days',
        f.lowPoint === null ? 'no prediction' : `${eur(f.lowPoint)} (buffer ${eur(f.buffer)})`,
        f.lowPoint === null ? 0 : f.lowPoint >= Math.max(f.buffer, 0) ? 100 : f.lowPoint >= 0 ? 60 : 0,
      ),
      ind(
        'Days below zero in the last 90',
        String(f.daysBelowZero),
        f.historyDays < 14
          ? null
          : f.daysBelowZero === 0
            ? 100
            : f.daysBelowZero <= 3
              ? 60
              : f.daysBelowZero <= 10
                ? 30
                : 0,
      ),
      ind('A safety buffer is set', f.buffer > 0 ? eur(f.buffer) : 'not set', f.buffer > 0 ? 100 : 0),
    ],
    where: [
      ind(
        'Spending with a category',
        f.spent90 > 0 ? pct(100 - (f.uncategorised90 / f.spent90) * 100) : 'no spending yet',
        f.spent90 > 0 ? (0.5 - f.uncategorised90 / f.spent90) * 200 : null,
      ),
      ind(
        'Spending at a recognised merchant',
        f.spent90 > 0 ? pct(100 - (f.unknownMerchant90 / f.spent90) * 100) : 'no spending yet',
        f.spent90 > 0 ? (0.5 - f.unknownMerchant90 / f.spent90) * 200 : null,
      ),
    ],
    coming: [
      ind(
        'Recurring payments and incomes found',
        String(f.patterns),
        f.historyDays < 60 ? null : f.patterns >= 3 ? 100 : f.patterns > 0 ? 50 : 0,
      ),
      ind(
        'Certainty of those patterns',
        f.patterns ? pct(f.certainty * 100) : '—',
        f.patterns ? f.certainty * 100 : null,
      ),
      ind(
        'Expected payments that did not come',
        String(f.missed),
        !f.patterns && !f.missed ? null : f.missed === 0 ? 100 : f.missed === 1 ? 50 : 0,
      ),
    ],
    ahead: [
      ind(
        'Trend of the balance per month',
        f.trendPerMonth === null ? 'not enough history' : eur(f.trendPerMonth),
        f.trendPerMonth === null
          ? null
          : f.trendPerMonth >= 0
            ? 100
            : 100 + (f.trendPerMonth / Math.max(20_000, f.incomePerMonth * 0.1)) * 100,
      ),
      ind(
        'Savings rate against the rate aimed for',
        savingsRate === null ? 'no income' : `${pct(savingsRate)} (aim ${pct(f.savingsTarget)})`,
        savingsRate === null || months < 2
          ? null
          : savingsRate >= f.savingsTarget
            ? 100
            : savingsRate >= 0
              ? 50 + (f.savingsTarget > 0 ? (savingsRate / f.savingsTarget) * 50 : 50)
              : 50 + savingsRate * 5,
      ),
    ],
    goals: [
      ind('Has a savings goal', f.goals ? String(f.goals) : 'none', f.goals ? 100 : 0),
      ind(
        'Goals on pace',
        f.goals ? `${f.goalsOnPace} of ${f.goals}` : '—',
        f.goals ? (f.goalsOnPace / f.goals) * 100 : null,
      ),
    ],
    grip: [
      ind('Has a budget for a category', f.budgets ? String(f.budgets) : 'none', f.budgets ? 100 : 0),
      ind(
        'Budgets not exceeded this month',
        f.budgets ? `${f.budgetsWithin} of ${f.budgets}` : '—',
        f.budgets ? (f.budgetsWithin / f.budgets) * 100 : null,
      ),
    ],
    calm: [
      ind(
        'Nudges in the last 30 days',
        `${f.nudges30} (${(f.nudges30 / 4.3).toFixed(1)} a week)`,
        f.nudges30 <= 13 ? 100 : f.nudges30 <= 26 ? 60 : 20,
      ),
      ind(
        'Nothing left open that needs the user',
        f.missed + f.expiredConsents === 0
          ? 'nothing open'
          : `${f.missed} missed payment${f.missed === 1 ? '' : 's'}, ${f.expiredConsents} ended bank permission${f.expiredConsents === 1 ? '' : 's'}`,
        f.missed + f.expiredConsents === 0 ? 100 : f.missed + f.expiredConsents === 1 ? 50 : 0,
      ),
    ],
  };
  const parts: Part[] = QUESTIONS.map((q) => {
    const list = indicators[q.key],
      scored = list.filter((i) => i.points !== null);
    return {
      key: q.key,
      indicators: list,
      score: scored.length ? Math.round(scored.reduce((s, i) => s + i.points!, 0) / scored.length) : null,
    };
  });
  const counted = QUESTIONS.map((q, i) => ({ w: q.weight, s: parts[i].score })).filter((x) => x.s !== null);
  const total = counted.length
    ? Math.round(counted.reduce((s, x) => s + x.w * x.s!, 0) / counted.reduce((s, x) => s + x.w, 0))
    : 0;
  const fixedShare = f.incomePerMonth > 0 ? f.fixedPerMonth / f.incomePerMonth : null;
  const traits: Record<string, string> = {
    income: {
      one_monthly: 'One monthly income',
      several: 'Several incomes',
      not_monthly: 'Income that is not monthly',
      none: 'No regular income seen',
    }[f.incomeReason],
    level:
      f.incomePerMonth <= 0
        ? 'No income seen'
        : f.incomePerMonth < 100_000
          ? 'Under €1,000'
          : f.incomePerMonth <= 250_000
            ? '€1,000 to €2,500'
            : 'Over €2,500',
    housing: f.mortgage > 0 ? 'Pays a mortgage' : f.rent > 0 ? 'Pays rent' : 'No housing costs',
    children: f.children > 0 ? 'Has costs for children' : 'No costs for children',
    savings: f.savings > 0 ? 'Has savings' : 'No savings',
    fixed:
      fixedShare === null
        ? 'Not known without income'
        : fixedShare > 0.6
          ? 'Over 60% of income'
          : fixedShare >= 0.4
            ? '40 to 60% of income'
            : 'Under 40% of income',
    history: f.historyDays < 183 ? 'Under 6 months' : '6 months or more',
    banks: f.otherBanks > 0 ? 'Also accounts at other banks' : 'All accounts here',
  };
  return { total, label: careLabel(total), parts, traits };
}

type Db = Pick<Client, 'query'>;
const one = async (c: Db, sql: string, args: unknown[]) => (await c.query(sql, args)).rows[0];

/** Reads what the score needs for one user. Nothing here is new data: it is what the screens already show. */
export async function loadFacts(c: Db, userId: string, day: Day): Promise<Facts> {
  const from90 = addDays(day, -89),
    m0 = monthStart(day);
  const first = (await one(c, `SELECT min(booking_date) AS d FROM transaction WHERE user_id = $1`, [userId]))
    .d as Day | null;
  const months = Math.max(1, Math.min(3, first ? Math.floor(diffDays(m0, first) / 30) : 0));
  const flow = await one(
    c,
    `SELECT coalesce(sum(s.amount_sum) FILTER (WHERE s.direction = 'in'), 0)::float8 AS income, coalesce(sum(s.amount_sum) FILTER (WHERE s.direction = 'out'), 0)::float8 AS spending
     FROM spend_monthly s JOIN category k ON k.id = s.category_id WHERE s.user_id = $1 AND s.month >= $2 AND s.month < $3 AND k.kind <> 'transfer'`,
    [userId, addMonths(m0, -months), m0],
  );
  const spent = await one(
    c,
    `SELECT coalesce(sum(-t.amount), 0)::float8 AS total, coalesce(sum(-t.amount) FILTER (WHERE k.path::text = 'other.uncategorised'), 0)::float8 AS uncategorised,
            coalesce(sum(-t.amount) FILTER (WHERE t.merchant_id = '00000000-0000-0000-0000-000000000000'), 0)::float8 AS unknown,
            coalesce(sum(-t.amount) FILTER (WHERE k.path::text LIKE 'living.housing.rent%'), 0)::float8 AS rent,
            coalesce(sum(-t.amount) FILTER (WHERE k.path::text LIKE 'living.housing.mortgage%'), 0)::float8 AS mortgage,
            coalesce(sum(-t.amount) FILTER (WHERE k.path::text LIKE 'living.children%'), 0)::float8 AS children
     FROM transaction t JOIN category k ON k.id = t.category_id
     WHERE t.user_id = $1 AND t.booking_date >= $2 AND t.amount < 0 AND k.kind <> 'transfer' AND NOT t.is_internal_transfer`,
    [userId, from90],
  );
  const series = await one(
    c,
    `SELECT count(*)::int AS n, coalesce(avg(confidence), 0)::float8 AS certainty,
            coalesce(sum(amount_expected * CASE cadence WHEN 'weekly' THEN 52.0/12 WHEN 'four_weekly' THEN 13.0/12 WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 1.0/3 WHEN 'half_yearly' THEN 1.0/6 ELSE 1.0/12 END)
              FILTER (WHERE direction = 'out'), 0)::float8 AS fixed
     FROM recurring_series WHERE user_id = $1 AND status = 'active'`,
    [userId],
  );
  const settings = (await one(
    c,
    `SELECT coalesce(safety_buffer, 0)::float8 AS buffer, coalesce(savings_rate_target, 10)::float8 AS target FROM budget_settings WHERE user_id = $1`,
    [userId],
  )) ?? { buffer: 0, target: 10 };
  const fts = await one(
    c,
    `SELECT r.value FROM calculation_result r JOIN calculation k ON k.id = r.calculation_id WHERE r.user_id = $1 AND k.ref = 'sys.free_to_spend'`,
    [userId],
  );
  const accounts = await one(
    c,
    `SELECT coalesce(sum(balance) FILTER (WHERE in_free_to_spend), 0)::float8 AS spendable, coalesce(sum(balance) FILTER (WHERE type = 'savings'), 0)::float8 AS savings,
            count(*) FILTER (WHERE source = 'psd2')::int AS other, count(*) FILTER (WHERE source = 'psd2' AND consent_expires_at < now())::int AS expired
     FROM account WHERE user_id = $1 AND status = 'active'`,
    [userId],
  );
  const items = (
    await c.query(
      `SELECT f.expected_date AS date, f.amount_expected::float8 AS amount, f.status FROM forecast_item f JOIN account a ON a.id = f.account_id AND a.in_free_to_spend
     WHERE f.user_id = $1 AND f.expected_date <= $2`,
      [userId, addDays(day, 60)],
    )
  ).rows as { date: Day; amount: number; status: string }[];
  const history = await balanceHistory(c, userId, day, 4 * TREND_WINDOW);
  const projection = projectBalance(day, accounts.spendable, items, await dayToDayPerDay(c, userId, day), 60);
  const goals = await loadGoals(c, userId);
  const budgets = (await loadBudgets(c, userId, day)).budgets;
  const nudges = await one(
    c,
    `SELECT count(*)::int AS n FROM nudge WHERE user_id = $1 AND created_at > now() - interval '30 days'`,
    [userId],
  );
  const ftsAmount = fts?.value && typeof fts.value.amount === 'number' ? fts.value.amount : null;
  return {
    historyDays: first ? diffDays(day, first) + 1 : 0,
    incomeReason: incomePattern(await loadIncomeSeries(c, userId)).reason,
    incomePerMonth: flow.income / months,
    spendingPerMonth: flow.spending / months,
    fixedPerMonth: series.fixed,
    freeToSpend: ftsAmount,
    buffer: settings.buffer,
    lowPoint: first ? Math.min(...projection.map((p) => p.balance)) : null,
    daysBelowZero: history.filter((h) => h.date >= from90 && h.balance < 0).length,
    spent90: spent.total,
    uncategorised90: spent.uncategorised,
    unknownMerchant90: spent.unknown,
    patterns: series.n,
    certainty: series.certainty,
    missed: items.filter((i) => i.status === 'missed').length,
    trendPerMonth: first && diffDays(day, first) >= 2 * TREND_WINDOW ? buildTrend(history, []).perMonth : null,
    savingsTarget: settings.target,
    goals: goals.length,
    goalsOnPace: goals.filter((g) => ['reached', 'ahead', 'on_track'].includes(goalStatus(g, day).state)).length,
    budgets: budgets.length,
    budgetsWithin: budgets.filter((b) => b.status !== 'over').length,
    nudges30: nudges.n,
    expiredConsents: accounts.expired,
    rent: spent.rent,
    mortgage: spent.mortgage,
    children: spent.children,
    savings: accounts.savings,
    otherBanks: accounts.other,
  };
}

/** Works out today's score for a user and keeps it, so the scores can be followed over time. */
export async function storeCare(c: Db, userId: string, day: Day): Promise<Care> {
  const care = scoreFacts(await loadFacts(c, userId, day));
  await c.query(
    `INSERT INTO care_score (user_id, day, total, parts, traits) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (user_id, day) DO UPDATE SET total = EXCLUDED.total, parts = EXCLUDED.parts, traits = EXCLUDED.traits, computed_at = now()`,
    [userId, day, care.total, JSON.stringify(care.parts), JSON.stringify(care.traits)],
  );
  return care;
}

export interface Bucket {
  trait: string;
  traitName: string;
  value: string;
  users: number;
  share: number;
  score: number;
  difference: number;
  weakest: string | null;
  strongest: string | null;
}

/** Pure: per characteristic, how many users have it and how they score against everyone. */
export function buckets(
  users: { total: number; parts: { key: string; score: number | null }[]; traits: Record<string, string> }[],
): { average: number; all: Bucket[]; well: Bucket[]; improve: Bucket[] } {
  const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);
  const average = mean(users.map((u) => u.total));
  const partScores = (list: typeof users, key: string) =>
    list.flatMap((u) => {
      const v = u.parts.find((p) => p.key === key)?.score;
      return v == null ? [] : [v];
    });
  const all: Bucket[] = [];
  for (const trait of Object.keys(TRAITS)) {
    const values = [...new Set(users.map((u) => u.traits[trait]).filter(Boolean))];
    for (const value of values) {
      const group = users.filter((u) => u.traits[trait] === value);
      // Per question: how this group does against all users on the same question.
      const perPart = QUESTIONS.flatMap((q) => {
        const g = partScores(group, q.key),
          everyone = partScores(users, q.key);
        return g.length ? [{ q, gap: mean(g) - mean(everyone) }] : [];
      }).sort((x, y) => x.gap - y.gap);
      const score = mean(group.map((u) => u.total));
      all.push({
        trait,
        traitName: TRAITS[trait],
        value,
        users: group.length,
        share: Math.round((group.length / users.length) * 100),
        score,
        difference: score - average,
        weakest: perPart[0] && perPart[0].gap < 0 ? perPart[0].q.question : null,
        strongest:
          perPart.length && perPart[perPart.length - 1].gap > 0 ? perPart[perPart.length - 1].q.question : null,
      });
    }
  }
  // A characteristic everyone shares says nothing about a difference.
  const contrast = all.filter((b) => b.users < users.length);
  return {
    average,
    all,
    well: contrast.filter((b) => b.difference >= 3).sort((a, b) => b.difference - a.difference),
    improve: contrast.filter((b) => b.difference <= -3).sort((a, b) => a.difference - b.difference),
  };
}

export async function overview(refresh: boolean) {
  const day = today();
  const users = (
    await pool.query(`SELECT id, display_name AS name FROM app_user WHERE status = 'active' ORDER BY created_at`)
  ).rows as { id: string; name: string }[];
  const stored = new Map<string, Care>(
    (await pool.query(`SELECT user_id, total, parts, traits FROM care_score WHERE day = $1`, [day])).rows.map((r) => [
      r.user_id,
      { total: r.total, label: careLabel(r.total), parts: r.parts, traits: r.traits },
    ]),
  );
  const rows: (Care & { id: string; name: string })[] = [];
  for (const u of users)
    rows.push({
      id: u.id,
      name: u.name,
      ...((!refresh && stored.get(u.id)) || (await tx((c) => storeCare(c, u.id, day)))),
    });
  const perQuestion = QUESTIONS.map((q) => {
    const scores = rows.flatMap((r) => {
      const s = r.parts.find((p) => p.key === q.key)?.score;
      return s == null ? [] : [s];
    });
    return {
      ...q,
      score: scores.length ? Math.round(scores.reduce((s, x) => s + x, 0) / scores.length) : null,
      users: scores.length,
      low: scores.filter((s) => s < 50).length,
    };
  });
  const history = (
    await pool.query(
      `SELECT day, round(avg(total))::int AS score, count(*)::int AS users FROM care_score WHERE day > $1 GROUP BY 1 ORDER BY 1`,
      [addDays(day, -90)],
    )
  ).rows;
  const b = buckets(rows);
  const bands = ['Well arranged', 'Partly arranged', 'Needs attention'].map((label) => ({
    label,
    users: rows.filter((r) => r.label === label).length,
    share: rows.length ? Math.round((rows.filter((r) => r.label === label).length / rows.length) * 100) : 0,
  }));
  return {
    today: day,
    users: rows,
    questions: perQuestion,
    calm: CALM,
    average: b.average,
    label: careLabel(b.average),
    bands,
    well: b.well,
    improve: b.improve,
    buckets: b.all,
    history,
    traits: TRAITS,
  };
}
