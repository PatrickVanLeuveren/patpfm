/**
 * Calculation engine: a calculation is a typed, acyclic graph of nodes.
 * Data nodes read the rollups, the forecast or settings; math and logic nodes combine them.
 * The same engine evaluates system calculations (free to spend) and the ones built in the editor.
 */
import { isUuid } from './values.js';

export type ValueType = 'money' | 'number' | 'percentage' | 'boolean';
export interface Value {
  type: ValueType;
  /** null = no value: too little bank data, a division by zero, nothing to read. */
  value: number | boolean | null;
  /** Why there is no value, in a sentence for the user. Only with a null value. */
  why?: string;
}
export interface GraphNode {
  id: string;
  type: string;
  params?: Record<string, unknown>;
  x?: number;
  y?: number;
}
export interface GraphEdge {
  from: string;
  to: string;
  port: string;
}
/** A named output: one block whose value the calculation also offers under a name. */
export interface GraphOutput {
  name: string;
  node: string;
}
/** What a calculation shows when its guard is not met: nothing, a sentence, or another calculation. */
export const GUARD_OTHERWISE = ['nothing', 'sentence', 'calculation'] as const;
export type GuardOtherwise = (typeof GUARD_OTHERWISE)[number];
/**
 * A guard: what a calculation needs before its outcome counts. When it is not met, the result and the
 * named outputs have no value (with the sentence as the reason), or come from another calculation.
 */
export interface GraphGuard {
  /** At least this many full calendar months of bank data (1 to 24). */
  months?: number;
  /** A regular income found in the bank data. */
  income?: boolean;
  otherwise: GuardOtherwise;
  /** With `sentence`: what the user sees instead. Without one, the reason the guard is not met. */
  sentence?: string;
  /** With `calculation`: the calculation whose result and outputs are used instead. */
  calculation?: string;
}
export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  output: string | null;
  outputs?: GraphOutput[];
  guard?: GraphGuard;
}
/** The guard as evaluated: whether it is met and, when not, why and what is shown instead. */
export interface GuardResult {
  met: boolean;
  why: string | null;
  otherwise: GuardOtherwise;
}
/** The type the source resolver reads a guard with; not a block in the palette. */
export const GUARD_SOURCE = 'guard';
/** Names of outputs: lower case, digits and underscores. "result" is the calculation's own result. */
export const FIELD_NAME = /^[a-z][a-z0-9_]{0,29}$/;
export interface NodeResult {
  value?: Value;
  error?: string;
}

type ParamKind =
  | 'period'
  | 'window'
  | 'category'
  | 'number'
  | 'unit'
  | 'op'
  | 'scope'
  | 'calculation'
  | 'goal'
  | 'merchant'
  | 'tag'
  | 'account'
  | 'necessity'
  | 'calendar'
  | 'preference'
  | 'income_fact'
  | 'round_step'
  | 'months_back'
  | 'measure'
  | 'spending_kind'
  | 'cover_outcome';
export interface NodeDef {
  type: string;
  group: 'Your money' | 'Your habits' | 'What is coming' | 'Your goals' | 'Numbers' | 'Math' | 'Logic' | 'Calculations';
  label: string;
  hint: string;
  /** How the value is worked out, for the palette's tooltip. Left out where that is plain, as with A + B. */
  how?: string;
  inputs: { port: string; label: string }[];
  params: { name: string; label: string; kind: ParamKind; default?: unknown; optional?: boolean; multiple?: boolean }[];
  source?: boolean;
}

export const PERIODS: Record<string, string> = {
  this_financial_month: 'This financial month',
  last_financial_month: 'Last financial month',
  same_days_last_financial_month: 'Last financial month, same number of days',
  this_month: 'This month so far',
  last_month: 'Last month',
  same_days_last_month: 'Same days last month',
  today: 'Today',
  yesterday: 'Yesterday',
  this_week: 'This week so far',
  last_week: 'Last week',
  last_7_days: 'Last 7 days',
  previous_7_days: '7 days before that',
  last_30_days: 'Last 30 days',
  previous_30_days: '30 days before that',
  last_90_days: 'Last 90 days',
  this_quarter: 'This quarter so far',
  last_quarter: 'Last quarter',
  avg_3_months: 'Average of last 3 months',
  avg_6_months: 'Average of last 6 months',
  avg_12_months: 'Average of last 12 months',
  same_month_last_year: 'Same month last year',
  this_year: 'This year so far',
  same_days_last_year: 'Last year up to this date',
  last_year: 'Last year',
  last_12_months: 'Last 12 months',
};
export const WINDOWS: Record<string, string> = {
  until_income: 'Until next income',
  next_7_days: 'Next 7 days',
  next_14_days: 'Next 14 days',
  next_30_days: 'Next 30 days',
  next_90_days: 'Next 90 days',
  month_end: 'Until the end of this month',
};
/** Days a forward window covers, counted from today; until_income is resolved from the forecast. */
export const WINDOW_DAYS: Record<string, number> = {
  next_7_days: 7,
  next_14_days: 14,
  next_30_days: 30,
  next_90_days: 90,
};
export const OPS: Record<string, string> = {
  gt: 'is more than',
  gte: 'is at least',
  lt: 'is less than',
  lte: 'is at most',
  eq: 'equals',
  neq: 'is not',
};
export const COVER_OUTCOMES: Record<string, string> = {
  any: 'Every time a bill did not fit',
  covered: 'Covered from another account',
  not_possible: 'Could not be covered',
};
export const NECESSITY: Record<string, string> = {
  essential: 'Essentials',
  non_essential: 'Everything else',
};
export const CALENDAR: Record<string, string> = {
  day_of_month: 'Day of the month',
  days_in_month: 'Days in this month',
  days_left_in_month: 'Days left in this month',
  day_of_financial_month: 'Day of your financial month',
  days_in_financial_month: 'Days in your financial month',
  days_left_in_financial_month: 'Days left in your financial month',
  weekday: 'Day of the week (1 = Monday)',
  month: 'Month (1 to 12)',
  day_of_year: 'Day of the year',
  days_left_in_year: 'Days left in this year',
};
export const INCOME_FACTS: Record<string, string> = {
  follows_month: 'One clear monthly income (yes / no)',
  regular_incomes: 'Number of regular incomes',
  main_income: 'Main income: expected amount',
  main_income_day: 'Main income: day of the month',
  days_since_income: 'Days since the main income arrived',
  second_income_share: 'Second income as % of the main one',
};
/** The settings of *Usual spending per day*. */
export const MONTHS_BACK: Record<string, string> = {
  '3': 'Last 3 months',
  '6': 'Last 6 months',
  '12': 'Last 12 months',
};
export const MEASURES: Record<string, string> = {
  median: 'Typical month (median)',
  average: 'Average of all days',
};
export const SPENDING_KINDS: Record<string, string> = {
  day_to_day: 'Day-to-day, no fixed costs',
  fixed: 'Fixed costs only',
  all: 'All spending',
  essential: 'Essentials',
  non_essential: 'Everything but essentials',
};
/** What a payment is rounded up to, in cents. */
export const ROUND_STEPS: Record<string, string> = { '100': 'The next €1', '200': 'The next €2', '500': 'The next €5' };
/** The difference between a payment and the next whole step above it; nothing when it is already round. */
export const roundUp = (cents: number, step: number) => (step - (Math.abs(cents) % step)) % step;
export const UNITS: Record<string, string> = { money: 'Amount (€)', number: 'Number', percentage: 'Percentage (%)' };

const ab = [
  { port: 'a', label: 'A' },
  { port: 'b', label: 'B' },
];
const period = { name: 'period', label: 'Period', kind: 'period' as const, default: 'this_month' };
/** One category, or several: the value is an id or a list of ids. A category counts with everything below it. */
const category = { name: 'category', label: 'Categories', kind: 'category' as const, optional: true, multiple: true };
const goal = { name: 'goal', label: 'Goal', kind: 'goal' as const, optional: true };
const window = { name: 'window', label: 'When', kind: 'window' as const, default: 'until_income' };

export const CATALOG: NodeDef[] = [
  {
    type: 'spending',
    group: 'Your money',
    label: 'Spending',
    how: "Adds up the payments booked in the period. Transfers between your own accounts do not count, and when someone pays you back part of a payment only your own share counts. With categories chosen: only those and everything below them. With an 'average of the last months' period: the total divided by the number of months.",
    hint: 'What you spent in a period, for all categories or the ones you choose',
    inputs: [],
    params: [period, category],
    source: true,
  },
  {
    type: 'income',
    group: 'Your money',
    label: 'Income',
    how: "Adds up the money that came in during the period, without transfers from your own accounts. With categories chosen: only those. With an 'average of the last months' period: the total divided by the number of months.",
    hint: 'What came in during a period',
    inputs: [],
    params: [period, category],
    source: true,
  },
  {
    type: 'transaction_count',
    group: 'Your money',
    label: 'Number of payments',
    how: 'Counts the payments going out in the period, without transfers between your own accounts. Money coming in is not counted.',
    hint: 'How many payments in a period',
    inputs: [],
    params: [period, category],
    source: true,
  },
  {
    type: 'net_cashflow',
    group: 'Your money',
    label: 'Left over',
    how: 'Income minus spending in the same period, each counted as in the Income and Spending blocks.',
    hint: 'Income minus spending in a period; negative when you spent more than came in',
    inputs: [],
    params: [period],
    source: true,
  },
  {
    type: 'savings_rate',
    group: 'Your money',
    label: 'Savings rate',
    how: '(Income − spending) ÷ income × 100, over the period. Empty when nothing came in.',
    hint: 'The share of your income you did not spend, in percent',
    inputs: [],
    params: [period],
    source: true,
  },
  {
    type: 'necessity_spending',
    group: 'Your money',
    label: 'Essentials or the rest',
    how: 'Spending in the period on the categories marked as essential (such as housing, groceries and insurance), or on all the other categories. Transfers between your own accounts do not count.',
    hint: 'Spending on essentials, or on everything that is not essential',
    inputs: [],
    params: [period, { name: 'necessity', label: 'Kind of spending', kind: 'necessity', default: 'essential' }],
    source: true,
  },
  {
    type: 'merchant_spending',
    group: 'Your money',
    label: 'Spending at a merchant',
    how: 'Adds up your payments to the chosen merchant in the period, your own share only.',
    hint: 'What you paid one merchant in a period',
    inputs: [],
    params: [period, { name: 'merchant', label: 'Merchant', kind: 'merchant' }],
    source: true,
  },
  {
    type: 'tag_spending',
    group: 'Your money',
    label: 'Spending with a tag',
    how: 'Adds up the payments in the period that carry the tag, your own share only. Transfers between your own accounts do not count.',
    hint: 'Payments you gave a tag, such as #holiday',
    inputs: [],
    params: [period, { name: 'tag', label: 'Tag', kind: 'tag' }],
    source: true,
  },
  {
    type: 'balance',
    group: 'Your money',
    label: 'Balance',
    how: 'The current balances of your active accounts added up: the accounts that count in free to spend, or all of them.',
    hint: 'What is in your accounts now',
    inputs: [],
    params: [{ name: 'scope', label: 'Accounts', kind: 'scope', default: 'free_to_spend' }],
    source: true,
  },
  {
    type: 'average_balance',
    group: 'Your money',
    label: 'Average balance',
    how: 'The balance of the chosen accounts on each of the last 30 days, averaged. Because a whole month is averaged, payday and the rent do not make it jump. With less than 30 days of bank data: no value. By default the accounts in free to spend; with all accounts, savings count too.',
    hint: 'Your balance averaged over the last 30 days: the level without the jump on payday. For the accounts in free to spend, or all of them',
    inputs: [],
    params: [{ name: 'scope', label: 'Accounts', kind: 'scope', default: 'free_to_spend' }],
    source: true,
  },
  {
    type: 'balance_trend',
    group: 'Your money',
    label: 'Balance trend per month',
    how: 'The 30-day average balance today minus the one 3, 6 or 12 months ago, divided by that number of months. With a shorter history: as far back as there is a 30-day average, in whole months, at least one; with less than 60 days of bank data, no value. By default the accounts in free to spend; with all accounts, savings count too.',
    hint: 'How much your average balance went up or down per month over the last months; negative when it is going down',
    inputs: [],
    params: [
      { name: 'scope', label: 'Accounts', kind: 'scope', default: 'free_to_spend' },
      { name: 'months', label: 'Over', kind: 'months_back', default: '3' },
    ],
    source: true,
  },
  {
    type: 'bill_covers',
    group: 'Your money',
    label: 'Bills that did not fit',
    how: 'Counts the times in the period a payment was more than the balance of its account, with the outcome you choose: covered from another account, not covered, or either.',
    hint: 'How often a payment did not fit your balance in a period: covered from another account, not covered, or both',
    inputs: [],
    params: [
      { ...period, default: 'last_30_days' },
      { name: 'outcome', label: 'What happened', kind: 'cover_outcome', default: 'any' },
    ],
    source: true,
  },
  {
    type: 'account_balance',
    group: 'Your money',
    label: 'Balance of one account',
    how: 'The current balance of the account you choose, as last received from the bank.',
    hint: 'What is in one account now, for example your savings account',
    inputs: [],
    params: [{ name: 'account', label: 'Account', kind: 'account' }],
    source: true,
  },
  {
    type: 'day_to_day',
    group: 'Your money',
    label: 'Usual spending per day',
    how: 'For each full month: the spending of the kind you choose, divided by the days in that month. A typical month is the median of those numbers, so one expensive month does not count heavily; the average adds up all the spending and divides it by all the days. Fixed costs are payments that belong to a recurring pattern, and payments in the categories of fixed costs (housing, phone, health insurance, childcare, car insurance and road tax, subscriptions, loans and taxes) or to a merchant marked as a subscription, also before they are a pattern; essentials are the categories marked as essential. Only the accounts in free to spend count, and never transfers between them. A month counts when the bank data covers at least nine tenths of it: the month the data starts in is left out when it starts later, so a few days are never spread over a whole month. Without a full month of bank data: no value, with the reason.',
    hint: 'Your usual spending per day over the last full months; by default day-to-day spending without fixed costs, in a typical month',
    inputs: [],
    params: [
      { name: 'months', label: 'Over', kind: 'months_back', default: '6' },
      { name: 'measure', label: 'Worked out as', kind: 'measure', default: 'median' },
      { name: 'spending', label: 'Which spending', kind: 'spending_kind', default: 'day_to_day' },
    ],
    source: true,
  },
  {
    type: 'round_ups',
    group: 'Your habits',
    label: 'Round-ups',
    how: 'For every everyday payment in the period: the difference to the next whole €1, €2 or €5, added up. A payment that is already round adds nothing. Recurring payments (such as the rent) and transfers between your own accounts are left out.',
    hint: 'What rounding every everyday payment up would have set aside in a period; fixed costs are left out',
    inputs: [],
    params: [period, { name: 'step', label: 'Round up to', kind: 'round_step', default: '100' }, category],
    source: true,
  },
  {
    type: 'average_per_day',
    group: 'Your habits',
    label: 'Spending per day',
    how: 'Spending in the period divided by the number of days in it, so periods of different length compare fairly.',
    hint: 'Average spending per day in a period; compares periods of different length fairly',
    inputs: [],
    params: [period, category],
    source: true,
  },
  {
    type: 'average_payment',
    group: 'Your habits',
    label: 'Average payment',
    how: 'Spending in the period divided by the number of payments. Empty when there were none.',
    hint: 'The average size of a payment in a period',
    inputs: [],
    params: [period, category],
    source: true,
  },
  {
    type: 'largest_payment',
    group: 'Your habits',
    label: 'Largest payment',
    how: 'The biggest single payment booked in the period. Transfers between your own accounts do not count.',
    hint: 'Your biggest single payment in a period',
    inputs: [],
    params: [period, category],
    source: true,
  },
  {
    type: 'latest_payment',
    group: 'Your habits',
    label: 'Latest payment',
    how: 'The amount of the most recent payment up to today, in the chosen categories. Transfers between your own accounts do not count. Empty when there is none.',
    hint: 'The amount of your most recent payment; handy with "a transaction comes in"',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'days_since_payment',
    group: 'Your habits',
    label: 'Days since last payment',
    how: 'Today minus the date of the most recent payment in the chosen categories. Empty when there is none.',
    hint: 'How long ago you last paid in a category',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'no_spend_days',
    group: 'Your habits',
    label: 'Days without spending',
    how: 'The days in the period minus the days with at least one payment (in the chosen categories). Transfers between your own accounts do not count as spending.',
    hint: 'Days in a period on which you spent nothing',
    inputs: [],
    params: [period, category],
    source: true,
  },
  {
    type: 'fixed_costs',
    group: 'Your habits',
    label: 'Fixed costs per month',
    how: 'All active recurring payments from the accounts in free to spend, each turned into an amount per month: weekly × 52 ÷ 12, every four weeks × 13 ÷ 12, quarterly ÷ 3, yearly ÷ 12, and so on. With categories chosen: only the patterns in those categories, such as housing or insurance.',
    hint: 'All your recurring payments together, per month',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'regular_income',
    group: 'Your habits',
    label: 'Regular income per month',
    how: 'All active recurring incomes on the accounts in free to spend, each turned into an amount per month: weekly × 52 ÷ 12, every four weeks × 13 ÷ 12, quarterly ÷ 3, yearly ÷ 12, and so on. With categories chosen: only the incomes in those categories.',
    hint: 'All your recurring income together, per month',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'income_pattern',
    group: 'Your habits',
    label: 'Your income pattern',
    how: 'Read from your recurring incomes, leaving out yearly and half-yearly ones. The main income is the one that sets your financial month; there is one clear monthly income when one income clearly leads and arrives every month.',
    hint: 'What your regular income looks like: whether there is one clear monthly income, how much, on which day. Handy for rules about your financial month',
    inputs: [],
    params: [{ name: 'what', label: 'What', kind: 'income_fact', default: 'follows_month' }],
    source: true,
  },
  {
    type: 'projected_spending',
    group: 'What is coming',
    label: 'Spending by month end',
    how: "What you spent this month so far, divided by the share of a month's spending you have usually done by this day of the month (the middle one of the last 12 months). So the rent on the 1st does not make the month look expensive. With less than three months of history: the spending per day so far × the days in the month. No value when your bank data starts after this month did.",
    hint: "Where this month ends, going by how far into a month's spending you usually are on this day (with little history: at the pace so far)",
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'seasonal_expected',
    group: 'What is coming',
    label: 'Normal for this month',
    how: "From up to three years of your monthly spending: the recent level (the middle of the last six months, plus a trend when there is a clear one) times a factor for this month of the year. A month's factor counts only as far as that month stands out the same way year after year; with less than 13 months of history there is no factor. Without a full month of bank data: no value.",
    hint: 'What you usually spend in this month of the year, from your own history',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'seasonal_high',
    group: 'What is coming',
    label: 'Normal for this month: upper limit',
    how: 'Normal for this month plus a margin. The margin comes from how far your months usually are from what was expected: about 8 in 10 months fall between the lower and the upper limit. A short or irregular history makes it wider.',
    hint: 'Spending above this is unusual for the time of year. Wider when your history is irregular',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'seasonal_low',
    group: 'What is coming',
    label: 'Normal for this month: lower limit',
    how: 'Normal for this month minus the same margin as the upper limit, never below zero: about 8 in 10 months fall between the two limits.',
    hint: 'Spending below this is unusually low for the time of year',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'projected_balance',
    group: 'What is coming',
    label: 'Balance later',
    how: 'Day by day from today: the balance of the accounts in free to spend, plus the expected incomes and minus the expected payments on their dates, minus your usual day-to-day spending for each day. The balance on the last day.',
    hint: 'Your predicted balance at the end of a period',
    inputs: [],
    params: [window],
    source: true,
  },
  {
    type: 'lowest_balance',
    group: 'What is coming',
    label: 'Lowest balance ahead',
    how: 'The same day-by-day prediction as Balance later, and the lowest point along the way.',
    hint: 'The lowest point your balance is predicted to reach',
    inputs: [],
    params: [window],
    source: true,
  },
  {
    type: 'expected_payments',
    group: 'What is coming',
    label: 'Expected payments',
    how: 'Adds up the payments predicted from the accounts in free to spend before the end of the window: recurring payments, announced direct debits, scheduled transfers, one-off payments you added and payment requests you still have to pay. Day-to-day spending is not in it. With categories chosen: only the payments in those categories.',
    hint: 'Predicted recurring payments',
    inputs: [],
    params: [window, category],
    source: true,
  },
  {
    type: 'expected_income',
    group: 'What is coming',
    label: 'Expected income',
    how: 'Adds up the incomes predicted on the accounts in free to spend before the end of the window: recurring incomes and one-off amounts you added. Money others still owe you from a payment request is not counted. With categories chosen: only the incomes in those categories.',
    hint: 'Predicted income',
    inputs: [],
    params: [window, category],
    source: true,
  },
  {
    type: 'days_left',
    group: 'What is coming',
    label: 'Days until income',
    how: 'From today to the expected day of your main income (the largest recurring income). With a financial month on a fixed day or the calendar month: to the start of the next financial month. At least 1.',
    hint: 'Days until your next main income',
    inputs: [],
    params: [],
    source: true,
  },
  {
    type: 'safety_buffer',
    group: 'What is coming',
    label: 'Safety buffer',
    how: 'The amount you set as your safety buffer in your preferences.',
    hint: 'The amount you always want to keep',
    inputs: [],
    params: [],
    source: true,
  },
  {
    type: 'goal_reservations',
    group: 'What is coming',
    label: 'Set aside for goals',
    how: "The monthly amounts of your active goals added up. Once this payday's amounts are moved (or skipped) it is 0: the money is no longer in the account.",
    hint: 'The monthly amounts of your goals, until you have moved them after payday',
    inputs: [],
    params: [],
    source: true,
  },
  {
    type: 'budget_amount',
    group: 'Your goals',
    label: 'Budget',
    how: 'The budgets you set per financial month, for the chosen categories (including budgets on anything below them) or all together.',
    hint: 'The budget you set per financial month, for the categories you choose or all budgets together',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'budget_left',
    group: 'Your goals',
    label: 'Left in budget',
    how: 'Budget minus what is spent in its categories this financial month.',
    hint: 'Budget minus what is spent this financial month; below zero when you went over',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'budget_weekly',
    group: 'Your goals',
    label: 'Budget per week',
    how: 'What is left in the budget ÷ the days left in the financial month × 7. Never more than what is left, and 0 when nothing is.',
    hint: 'What is left in the budget, spread over the rest of the financial month, per week',
    inputs: [],
    params: [category],
    source: true,
  },
  {
    type: 'budgets_fast',
    group: 'Your goals',
    label: 'Budgets going fast',
    how: 'Counts the budgets that are used up, or that are more than 10% (and at least €5) ahead of what an even spread over the financial month would have used by today.',
    hint: 'How many budgets are clearly ahead of an even pace or already used up',
    inputs: [],
    params: [],
    source: true,
  },
  {
    type: 'goal_balance',
    group: 'Your goals',
    label: 'Saved for a goal',
    how: 'What is in the goal now; without a goal chosen, all goals together.',
    hint: 'What is in a savings goal now. Without a goal chosen: all goals together, or in a goal nudge the goal it is about',
    inputs: [],
    params: [goal],
    source: true,
  },
  {
    type: 'goal_target',
    group: 'Your goals',
    label: 'Goal target',
    hint: 'The amount you want to save',
    inputs: [],
    params: [goal],
    source: true,
  },
  {
    type: 'goal_remaining',
    group: 'Your goals',
    label: 'Still to save',
    how: 'Target minus what is saved, never below 0.',
    hint: 'Target minus what is saved',
    inputs: [],
    params: [goal],
    source: true,
  },
  {
    type: 'goal_progress',
    group: 'Your goals',
    label: 'Goal progress',
    how: 'What is saved ÷ the target × 100.',
    hint: 'What is saved as a percentage of the target',
    inputs: [],
    params: [goal],
    source: true,
  },
  {
    type: 'goal_pace',
    group: 'Your goals',
    label: 'Goal pace',
    how: 'What is saved ÷ what should be saved by now × 100.',
    hint: 'What is saved as a percentage of where a steady saver would be by now. 100% is on schedule, lower is behind',
    inputs: [],
    params: [goal],
    source: true,
  },
  {
    type: 'goal_expected',
    group: 'Your goals',
    label: 'Should be saved by now',
    how: 'A straight line from what was in the goal on its start date to the target on its target date: where that line is today.',
    hint: 'Where a steady saver would be today, on a straight line from the start date to the target date',
    inputs: [],
    params: [goal],
    source: true,
  },
  {
    type: 'goal_needed_per_month',
    group: 'Your goals',
    label: 'Needed per month',
    how: 'Still to save ÷ the months left until the target date (days ÷ 30.44), rounded up. The whole amount when the date has passed.',
    hint: 'What to set aside each month from now to reach the target in time',
    inputs: [],
    params: [goal],
    source: true,
  },
  {
    type: 'goal_days_left',
    group: 'Your goals',
    label: 'Days to the target date',
    how: 'The target date minus today. With several goals: the nearest target date of the goals not reached yet; empty when all are reached.',
    hint: 'With several goals: the nearest date',
    inputs: [],
    params: [goal],
    source: true,
  },
  {
    type: 'bill_reserve',
    group: 'What is coming',
    label: 'Set aside for yearly bills',
    how: 'For each quarterly, half-yearly or yearly bill that is not due before your next income: the bill × the part of its cycle that has passed. A €600 yearly bill due in three months has €450 put aside. 0 while bill smoothing is off.',
    hint: 'What is kept apart for quarterly, half-yearly and yearly bills that are not due yet; 0 while bill smoothing is off',
    inputs: [],
    params: [],
    source: true,
  },
  {
    type: 'irregular_bills_monthly',
    group: 'Your habits',
    label: 'Yearly bills per month',
    how: 'Each quarterly, half-yearly or yearly bill × how often it comes in a year ÷ 12, added up.',
    hint: 'Your quarterly, half-yearly and yearly bills, spread over the months',
    inputs: [],
    params: [],
    source: true,
  },
  {
    type: 'payday_set_aside',
    group: 'Your goals',
    label: 'To move on payday',
    how: "Each goal's monthly amount, never more than the goal still needs, added up.",
    hint: 'The monthly amounts of your goals together: what pay yourself first asks you to move when your income arrives',
    inputs: [],
    params: [],
    source: true,
  },
  {
    type: 'constant',
    group: 'Numbers',
    label: 'Fixed value',
    hint: 'A number you type in',
    inputs: [],
    params: [
      { name: 'value', label: 'Value', kind: 'number', default: 0 },
      { name: 'unit', label: 'Kind', kind: 'unit', default: 'number' },
    ],
  },
  {
    type: 'preference',
    group: 'Numbers',
    label: 'Your preference',
    hint: 'A value from your preferences, such as your safety buffer or the savings rate you aim for',
    inputs: [],
    params: [{ name: 'preference', label: 'Preference', kind: 'preference', default: 'safetyBuffer' }],
    source: true,
  },
  {
    type: 'calendar',
    group: 'Numbers',
    label: 'Today in the calendar',
    how: "From today's date in the app's time zone. The financial-month numbers follow the financial month set in your preferences.",
    hint: 'A number from the date, such as the day of the month or the days left in it. Handy for "am I on pace?"',
    inputs: [],
    params: [{ name: 'what', label: 'What', kind: 'calendar', default: 'day_of_month' }],
    source: true,
  },
  {
    type: 'bank_data_months',
    group: 'Numbers',
    label: 'Months of bank data',
    how: 'The full calendar months before this one that your bank data covers, from the first transaction on any of your accounts: the month the data starts in only counts when it starts on the first, and this month never counts. 0 without a full month or without bank data. It is counted the same way as in What it needs, below the editor, so the two always agree.',
    hint: 'How many full months of bank data there are. With Compare and If … then … else: work it out another way while there is little history',
    inputs: [],
    params: [],
    source: true,
  },
  { type: 'add', group: 'Math', label: 'A + B', hint: 'Add', inputs: ab, params: [] },
  { type: 'subtract', group: 'Math', label: 'A − B', hint: 'Subtract', inputs: ab, params: [] },
  { type: 'multiply', group: 'Math', label: 'A × B', hint: 'Multiply', inputs: ab, params: [] },
  { type: 'divide', group: 'Math', label: 'A ÷ B', hint: 'Divide; no value when B is zero', inputs: ab, params: [] },
  {
    type: 'percent_change',
    group: 'Math',
    label: 'Change in %',
    hint: 'How much A differs from B, in percent',
    inputs: [
      { port: 'a', label: 'Now' },
      { port: 'b', label: 'Before' },
    ],
    params: [],
  },
  { type: 'percent_of', group: 'Math', label: 'A as % of B', hint: 'Share of A in B', inputs: ab, params: [] },
  { type: 'min', group: 'Math', label: 'Smallest', hint: 'The smaller of A and B', inputs: ab, params: [] },
  { type: 'max', group: 'Math', label: 'Largest', hint: 'The larger of A and B', inputs: ab, params: [] },
  {
    type: 'abs',
    group: 'Math',
    label: 'Without sign',
    hint: 'Turns a negative value into a positive one',
    inputs: [{ port: 'a', label: 'Value' }],
    params: [],
  },
  {
    type: 'fallback',
    group: 'Math',
    label: 'A, or else B',
    hint: 'A when it has a value, otherwise B. For results that can be empty, such as a division by zero',
    inputs: [
      { port: 'a', label: 'Value' },
      { port: 'b', label: 'Otherwise' },
    ],
    params: [],
  },
  {
    type: 'round',
    group: 'Math',
    label: 'Round',
    hint: 'Round to whole euros or whole numbers',
    inputs: [{ port: 'a', label: 'Value' }],
    params: [],
  },
  {
    type: 'compare',
    group: 'Logic',
    label: 'Compare',
    hint: 'True or false: A compared with B',
    inputs: ab,
    params: [{ name: 'op', label: 'Check', kind: 'op', default: 'gt' }],
  },
  {
    type: 'between',
    group: 'Logic',
    label: 'Is between',
    hint: 'True when the value is at least Low and at most High',
    inputs: [
      { port: 'a', label: 'Value' },
      { port: 'b', label: 'Low' },
      { port: 'cond', label: 'High' },
    ],
    params: [],
  },
  {
    type: 'has_value',
    group: 'Logic',
    label: 'Has a value',
    hint: 'False when a result is empty, for example with no payments in the period',
    inputs: [{ port: 'a', label: 'Value' }],
    params: [],
  },
  { type: 'and', group: 'Logic', label: 'Both true', hint: 'True when A and B are true', inputs: ab, params: [] },
  { type: 'or', group: 'Logic', label: 'Either true', hint: 'True when A or B is true', inputs: ab, params: [] },
  {
    type: 'not',
    group: 'Logic',
    label: 'Not',
    hint: 'Turns true into false',
    inputs: [{ port: 'a', label: 'Value' }],
    params: [],
  },
  {
    type: 'if',
    group: 'Logic',
    label: 'If … then … else',
    hint: 'Pick one of two values',
    inputs: [
      { port: 'cond', label: 'If' },
      { port: 'a', label: 'Then' },
      { port: 'b', label: 'Else' },
    ],
    params: [],
  },
  {
    type: 'calculation',
    group: 'Calculations',
    label: 'Calculation',
    hint: 'The result of another calculation, or one of its named outputs',
    inputs: [],
    params: [{ name: 'calculation', label: 'Calculation', kind: 'calculation' }],
    source: true,
  },
];
const DEFS = new Map(CATALOG.map((d) => [d.type, d]));

export class CalcError extends Error {}

const num = (v: Value) => v.value as number | null;
const isNum = (t: ValueType) => t !== 'boolean';
const fail = (m: string): never => {
  throw new CalcError(m);
};

function combine(type: string, params: Record<string, unknown>, i: Record<string, Value>): Value {
  const { a, b, cond } = i;
  const both = () => (num(a) === null || num(b) === null ? null : [num(a)!, num(b)!]);
  const sameKind = () => {
    if (!isNum(a.type) || !isNum(b.type)) fail('Needs numbers, not true/false');
    if (a.type !== b.type) fail(`Cannot combine ${a.type} with ${b.type}`);
  };
  switch (type) {
    case 'add':
    case 'subtract':
    case 'min':
    case 'max': {
      sameKind();
      const v = both();
      return {
        type: a.type,
        value:
          v &&
          (type === 'add'
            ? v[0] + v[1]
            : type === 'subtract'
              ? v[0] - v[1]
              : type === 'min'
                ? Math.min(...v)
                : Math.max(...v)),
      };
    }
    case 'multiply': {
      if (!isNum(a.type) || !isNum(b.type)) fail('Needs numbers, not true/false');
      if (a.type === 'money' && b.type === 'money') fail('Cannot multiply two amounts');
      const v = both();
      const pct = (a.type === 'percentage' ? 1 : 0) + (b.type === 'percentage' ? 1 : 0);
      const type2: ValueType =
        a.type === 'money' || b.type === 'money' ? 'money' : pct === 2 ? 'percentage' : pct === 1 ? 'number' : 'number';
      return { type: type2, value: v && (v[0] * v[1]) / (pct ? 100 : 1) };
    }
    case 'divide': {
      if (!isNum(a.type) || !isNum(b.type)) fail('Needs numbers, not true/false');
      if (a.type !== 'money' && b.type === 'money') fail('Cannot divide a number by an amount');
      const v = both();
      const t: ValueType = a.type === 'money' && b.type === 'money' ? 'number' : a.type;
      if (v && v[1] === 0) return { type: t, value: null, why: 'Divided by zero' };
      return { type: t, value: v && (b.type === 'percentage' ? (v[0] / v[1]) * 100 : v[0] / v[1]) };
    }
    case 'percent_change':
    case 'percent_of': {
      sameKind();
      const v = both();
      if (v && v[1] === 0)
        return {
          type: 'percentage',
          value: null,
          why: type === 'percent_change' ? 'Compared with zero' : 'A share of zero',
        };
      return {
        type: 'percentage',
        value: v && (type === 'percent_change' ? ((v[0] - v[1]) / Math.abs(v[1])) * 100 : (v[0] / v[1]) * 100),
      };
    }
    case 'round': {
      if (!isNum(a.type)) fail('Needs a number');
      const n = num(a);
      return {
        type: a.type,
        value: n === null ? null : a.type === 'money' ? Math.round(n / 100) * 100 : Math.round(n),
      };
    }
    case 'abs': {
      if (!isNum(a.type)) fail('Needs a number');
      return { type: a.type, value: num(a) === null ? null : Math.abs(num(a)!) };
    }
    case 'fallback':
      if (a.type !== b.type) fail('Both must be the same kind');
      return a.value === null ? b : a;
    case 'has_value':
      return { type: 'boolean', value: a.value !== null };
    case 'between': {
      if (!isNum(a.type) || a.type !== b.type || a.type !== cond.type)
        fail('Value, low and high must be the same kind of number');
      if (num(a) === null || num(b) === null || num(cond) === null) return { type: 'boolean', value: null };
      return { type: 'boolean', value: num(a)! >= num(b)! && num(a)! <= num(cond)! };
    }
    case 'compare': {
      sameKind();
      const v = both();
      const op = String(params.op ?? 'gt');
      if (!(op in OPS)) fail('Unknown comparison');
      return {
        type: 'boolean',
        value:
          v &&
          (op === 'gt'
            ? v[0] > v[1]
            : op === 'gte'
              ? v[0] >= v[1]
              : op === 'lt'
                ? v[0] < v[1]
                : op === 'lte'
                  ? v[0] <= v[1]
                  : op === 'neq'
                    ? v[0] !== v[1]
                    : v[0] === v[1]),
      };
    }
    case 'and':
    case 'or': {
      if (a.type !== 'boolean' || b.type !== 'boolean') fail('Needs two true/false values');
      if (a.value === null || b.value === null) return { type: 'boolean', value: null };
      return { type: 'boolean', value: type === 'and' ? !!a.value && !!b.value : !!a.value || !!b.value };
    }
    case 'not':
      if (a.type !== 'boolean') fail('Needs a true/false value');
      return { type: 'boolean', value: a.value === null ? null : !a.value };
    case 'if':
      if (cond.type !== 'boolean') fail('"If" needs a true/false value');
      if (a.type !== b.type) fail('"Then" and "else" must be the same kind');
      return cond.value === null ? { type: a.type, value: null } : cond.value ? a : b;
    case 'constant': {
      const unit = String(params.unit ?? 'number') as ValueType;
      const v = Number(params.value);
      if (!(unit in UNITS) || !Number.isFinite(v)) fail('Type a number');
      return { type: unit, value: unit === 'money' ? Math.round(v * 100) : v };
    }
  }
  return fail(`Unknown block "${type}"`);
}

export type SourceResolver = (node: GraphNode) => Promise<Value>;

/** Structural checks that do not need data. Returns problems per node id ('' = the graph as a whole). */
export function validateGraph(g: Graph): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return { '': 'Not a calculation' };
  if (g.nodes.length > 200) return { '': 'Too many blocks (200 at most)' };
  const ids = new Set<string>();
  for (const n of g.nodes) {
    if (typeof n.id !== 'string' || ids.has(n.id)) return { '': 'Blocks need unique ids' };
    ids.add(n.id);
    const def = DEFS.get(n.type);
    if (!def) {
      errors[n.id] = 'Unknown block';
      continue;
    }
    for (const i of def.inputs)
      if (g.edges.filter((e) => e.to === n.id && e.port === i.port).length !== 1) errors[n.id] = `Connect "${i.label}"`;
  }
  for (const e of g.edges)
    if (!ids.has(e.from) || !ids.has(e.to)) return { '': 'A connection points to a missing block' };
  if (g.outputs !== undefined) {
    if (!Array.isArray(g.outputs) || g.outputs.length > 12) return { '': 'A calculation has 12 named outputs at most' };
    const names = new Set<string>();
    for (const o of g.outputs) {
      if (!o || typeof o.name !== 'string' || !FIELD_NAME.test(o.name) || o.name === 'result')
        return { '': 'Name an output with lower-case letters, digits and _ (not "result")' };
      if (names.has(o.name)) return { '': `Two outputs are called "${o.name}"` };
      if (!ids.has(o.node)) return { '': `Output "${o.name}" points to a missing block` };
      names.add(o.name);
    }
  }
  if (!g.nodes.length) errors[''] = 'Add a block to start';
  else if (!g.output || !ids.has(g.output)) errors[''] = 'Choose which block is the result';
  else if (g.guard !== undefined && g.guard !== null) {
    const problem = guardProblem(g.guard);
    if (problem) errors[''] = problem;
  }
  return errors;
}

/** What is wrong with a guard, as a sentence, or null. */
export function guardProblem(guard: GraphGuard): string | null {
  if (typeof guard !== 'object' || Array.isArray(guard)) return 'Not a guard';
  const { months, income, otherwise, sentence, calculation } = guard;
  if (months !== undefined && (!Number.isInteger(months) || months < 1 || months > 24))
    return 'Needs: choose 1 to 24 months of bank data';
  if (income !== undefined && typeof income !== 'boolean') return 'Needs: a regular income is yes or no';
  if (!months && !income) return 'Needs: choose months of bank data or a regular income';
  if (!GUARD_OTHERWISE.includes(otherwise)) return 'Choose what to show when it is not met';
  if (sentence !== undefined && (typeof sentence !== 'string' || sentence.length > 160))
    return 'The sentence is 160 characters at most';
  if (otherwise === 'calculation' && !isUuid(calculation)) return 'Choose the calculation to use instead';
  return null;
}

/** Evaluates every node (so the editor can show intermediate values) and returns the output. */
export async function evaluateGraph(
  g: Graph,
  source: SourceResolver,
): Promise<{
  result: NodeResult;
  nodes: Record<string, NodeResult>;
  fields: Record<string, NodeResult>;
  /** The guard, when the calculation has one. */
  guard?: GuardResult;
}> {
  const structural = validateGraph(g);
  const nodes: Record<string, NodeResult> = {};
  if (structural[''] && !g?.nodes?.length) return { result: { error: structural[''] }, nodes, fields: {} };
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const visiting = new Set<string>();
  const run = async (id: string): Promise<NodeResult> => {
    if (nodes[id]) return nodes[id];
    if (visiting.has(id)) return { error: 'Blocks are connected in a circle' };
    visiting.add(id);
    const n = byId.get(id)!;
    const def = DEFS.get(n.type);
    let out: NodeResult;
    try {
      if (!def) fail('Unknown block');
      if (structural[id]) fail(structural[id]);
      const inputs: Record<string, Value> = {};
      for (const i of def!.inputs) {
        const r = await run(g.edges.find((e) => e.to === id && e.port === i.port)!.from);
        if (!r.value) fail(r.error === 'Blocks are connected in a circle' ? r.error : `Fix "${i.label}" first`);
        inputs[i.port] = r.value!;
      }
      out = { value: def!.source ? await source(n) : combine(n.type, n.params ?? {}, inputs) };
      // A block without a value says why: its own reason, or that of the input it got none from.
      if (out.value!.value === null && !out.value!.why) {
        const from = Object.values(inputs).find((v) => v.value === null && v.why);
        if (from) out.value = { ...out.value!, why: from.why };
      }
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      out = { error: e.message };
    }
    visiting.delete(id);
    return (nodes[id] = out);
  };
  for (const n of g.nodes) await run(n.id);
  let result = structural[''] ? { error: structural[''] } : nodes[g.output!];
  let fields = Object.fromEntries((structural[''] ? [] : (g.outputs ?? [])).map((o) => [o.name, nodes[o.node]]));
  if (structural[''] || !g.guard) return { result, nodes, fields };

  // The guard: when it is not met, the blocks still show their values, but the result and the named
  // outputs have none (with the reason or the sentence), or come from the other calculation.
  const read = async (n: GraphNode): Promise<NodeResult> => {
    try {
      return { value: await source(n) };
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      return { error: e.message };
    }
  };
  const check = await read({ id: '', type: GUARD_SOURCE, params: { ...g.guard } });
  const met = check.value?.value === true;
  const guard: GuardResult = {
    met,
    why: met ? null : (check.value?.why ?? check.error ?? 'What it needs is not there'),
    otherwise: g.guard.otherwise,
  };
  if (met) return { result, nodes, fields, guard };
  if (g.guard.otherwise === 'calculation') {
    const instead = (field?: string) =>
      read({ id: '', type: 'calculation', params: { calculation: g.guard!.calculation, ...(field ? { field } : {}) } });
    result = await instead();
    for (const name of Object.keys(fields)) fields[name] = await instead(name);
    return { result, nodes, fields, guard };
  }
  const shown = (g.guard.otherwise === 'sentence' && g.guard.sentence?.trim()) || guard.why!;
  const blank = (r: NodeResult): NodeResult =>
    r.value ? { value: { type: r.value.type, value: null, why: shown } } : r;
  result = blank(result);
  fields = Object.fromEntries(Object.entries(fields).map(([k, r]) => [k, blank(r)]));
  return { result, nodes, fields, guard };
}

/** Other calculations a graph refers to. */
export const referencedCalculations = (g: Graph) => [
  ...g.nodes
    .filter((n) => n.type === 'calculation' && typeof n.params?.calculation === 'string')
    .map((n) => n.params!.calculation as string),
  // The calculation its guard falls back on.
  ...(g.guard?.otherwise === 'calculation' && typeof g.guard.calculation === 'string' ? [g.guard.calculation] : []),
];

/** The system definition of free to spend, as the same kind of graph the editor builds. */
export const FREE_TO_SPEND_GRAPH: Graph = {
  output: 'result',
  nodes: [
    { id: 'balance', type: 'balance', params: { scope: 'free_to_spend' }, x: 0, y: 0 },
    { id: 'expectedIncome', type: 'expected_income', params: { window: 'until_income' }, x: 0, y: 130 },
    { id: 'available', type: 'add', x: 300, y: 50 },
    { id: 'expectedPayments', type: 'expected_payments', params: { window: 'until_income' }, x: 0, y: 270 },
    { id: 'afterPayments', type: 'subtract', x: 560, y: 120 },
    // Usual spending per day has no value before a full month of bank data: it then counts as €0, as
    // it did before the block said so.
    { id: 'usualPerDay', type: 'day_to_day', x: 0, y: 410 },
    { id: 'noHistory', type: 'constant', params: { unit: 'money', value: 0 }, x: 0, y: 520 },
    { id: 'dayToDayPerDay', type: 'fallback', x: 300, y: 450 },
    { id: 'daysLeft', type: 'days_left', x: 0, y: 630 },
    { id: 'dayToDay', type: 'multiply', x: 560, y: 480 },
    { id: 'afterDayToDay', type: 'subtract', x: 820, y: 220 },
    { id: 'goals', type: 'goal_reservations', x: 300, y: 620 },
    { id: 'buffer', type: 'safety_buffer', x: 300, y: 730 },
    { id: 'reserved', type: 'add', x: 560, y: 660 },
    { id: 'bills', type: 'bill_reserve', x: 560, y: 800 },
    { id: 'reservedAll', type: 'add', x: 820, y: 720 },
    { id: 'result', type: 'subtract', x: 1080, y: 330 },
  ],
  edges: [
    { from: 'balance', to: 'available', port: 'a' },
    { from: 'expectedIncome', to: 'available', port: 'b' },
    { from: 'available', to: 'afterPayments', port: 'a' },
    { from: 'expectedPayments', to: 'afterPayments', port: 'b' },
    { from: 'usualPerDay', to: 'dayToDayPerDay', port: 'a' },
    { from: 'noHistory', to: 'dayToDayPerDay', port: 'b' },
    { from: 'dayToDayPerDay', to: 'dayToDay', port: 'a' },
    { from: 'daysLeft', to: 'dayToDay', port: 'b' },
    { from: 'afterPayments', to: 'afterDayToDay', port: 'a' },
    { from: 'dayToDay', to: 'afterDayToDay', port: 'b' },
    { from: 'goals', to: 'reserved', port: 'a' },
    { from: 'buffer', to: 'reserved', port: 'b' },
    { from: 'reserved', to: 'reservedAll', port: 'a' },
    { from: 'bills', to: 'reservedAll', port: 'b' },
    { from: 'afterDayToDay', to: 'result', port: 'a' },
    { from: 'reservedAll', to: 'result', port: 'b' },
  ],
};
