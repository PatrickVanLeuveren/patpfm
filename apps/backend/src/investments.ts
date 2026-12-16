/**
 * Investing, as the bank sees it: money going to an investment provider. Bank data (PSD2) shows the
 * deposits, not what the investments are worth. A recurring deposit becomes an investment plan on
 * its pattern; the app counts it as setting money aside (category Investing, not spending), adds
 * up what was put in from the transactions, and shows the value only as the user reads it in the
 * provider's app. No prices, no returns forecast, no advice.
 */
import type { Client } from './db.js';
import { addDays, diffDays, monthStart, type Day } from './dates.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { categoryById, UNKNOWN_MERCHANT } from './reference.js';
import { isDay, money0 } from './values.js';
import { locale } from './language.js';
import { t } from './i18n.js';

export interface InvestmentFacts {
  /** What it was worth, in cents, as the user read it in the provider's app; null when not given. */
  value: number | null;
  valueOn: Day | null;
  /** Earlier values, newest first, at most 24. */
  history: { on: Day; value: number }[];
  /** How each deposit is split over index funds (the Investments page); kept when the value changes. */
  funds?: { fund: string; weight: number }[] | null;
}
export class InvestmentError extends Error {
  constructor(
    message: string,
    public field: string,
  ) {
    super(message);
  }
}

const MAX = 100_000_000_00;
/** A value older than this asks to be looked up again. */
export const STALE_DAYS = 92;

/** A pattern that looks like money going to an investment provider. */
export const looksLikeInvestment = (s: { direction: string; categoryId?: string | null; name?: string | null }) =>
  s.direction === 'out' &&
  ((!!s.categoryId && (categoryById(s.categoryId)?.path ?? '').startsWith('investing')) ||
    /belegg|invest|indexfonds|broker/i.test(s.name ?? ''));

/** Reads the facts: a value with the day it was read, or neither. The earlier value goes into the history. */
export function readInvestmentFacts(v: unknown, today: Day, before?: InvestmentFacts | null): InvestmentFacts {
  const f = (v ?? {}) as Record<string, unknown>;
  const history = [...(before?.history ?? [])];
  if (before?.value != null && before.valueOn) history.unshift({ on: before.valueOn, value: before.value });
  const keep = (h: { on: Day; value: number }[]) =>
    h.filter((x, i, a) => a.findIndex((y) => y.on === x.on) === i).slice(0, 24);
  const funds = before?.funds ? { funds: before.funds } : {};
  if (f.value == null || f.value === '') return { value: null, valueOn: null, history: keep(history), ...funds };
  if (!Number.isInteger(f.value) || (f.value as number) < 0 || (f.value as number) > MAX)
    throw new InvestmentError(t('Fill in what it is worth, in whole cents, from €0'), 'value');
  if (!isDay(f.valueOn)) throw new InvestmentError(t('Fill in the day you read the value'), 'valueOn');
  if (f.valueOn > today) throw new InvestmentError(t("The day you read the value can't be in the future"), 'valueOn');
  if (diffDays(today, f.valueOn) > 5 * 366)
    throw new InvestmentError(t('Use a value of the last five years'), 'valueOn');
  return {
    value: f.value as number,
    valueOn: f.valueOn,
    history: keep(history.filter((h) => h.on !== f.valueOn)),
    ...funds,
  };
}

export interface InvestmentView {
  /** Everything that went to the provider from this account, from the bank: the pattern and any extra deposits. */
  putIn: number;
  takenOut: number;
  deposits: number;
  firstOn: Day | null;
  value: number | null;
  valueOn: Day | null;
  /** Put in minus taken out up to the day of the value, and the value minus that. */
  netAtValue: number | null;
  difference: number | null;
  /** Put in since the day of the value: not in the value yet. */
  sinceValue: number;
  stale: boolean;
}

/** Adds up the deposits to the provider of a pattern (same account, same merchant or counterparty) and puts the user's value next to them. */
/** The deposits to the provider of a pattern (negative) and what came back (positive), oldest first. */
export async function investmentDeposits(c: Pick<Client, 'query'>, userId: string, seriesId: string) {
  return (
    await c.query(
      `SELECT t.booking_date AS date, t.amount::float8 AS amount FROM recurring_series s
       JOIN transaction t ON t.user_id = s.user_id AND t.account_id = s.account_id AND t.status = 'booked'
        AND ((s.merchant_id <> $3 AND t.merchant_id = s.merchant_id) OR t.recurring_series_id = s.id
             OR (s.merchant_id = $3 AND upper(regexp_replace(t.counterparty_name, '[0-9]+', '', 'g')) = upper(s.label)))
     WHERE s.user_id = $1 AND s.id = $2 ORDER BY t.booking_date`,
      [userId, seriesId, UNKNOWN_MERCHANT],
    )
  ).rows as { date: Day; amount: number }[];
}

export async function investmentView(
  c: Pick<Client, 'query'>,
  userId: string,
  seriesId: string,
  f: InvestmentFacts | null,
  today: Day,
): Promise<InvestmentView> {
  const rows = await investmentDeposits(c, userId, seriesId);
  const out = rows.filter((r) => r.amount < 0),
    back = rows.filter((r) => r.amount > 0);
  const sum = (xs: { amount: number }[]) => xs.reduce((s, r) => s + Math.abs(r.amount), 0);
  const value = f?.value ?? null,
    valueOn = f?.valueOn ?? null;
  const netAtValue = valueOn
    ? sum(out.filter((r) => r.date <= valueOn)) - sum(back.filter((r) => r.date <= valueOn))
    : null;
  return {
    putIn: sum(out),
    takenOut: sum(back),
    deposits: out.length,
    firstOn: out[0]?.date ?? null,
    value,
    valueOn,
    netAtValue,
    difference: value != null && netAtValue != null ? value - netAtValue : null,
    sinceValue: valueOn ? sum(out.filter((r) => r.date > valueOn)) - sum(back.filter((r) => r.date > valueOn)) : 0,
    stale: !!valueOn && diffDays(today, valueOn) > STALE_DAYS,
  };
}

/** Example facts for someone without the provider's app at hand: read on the first of this month, 8% more than was put in up to then. */
export async function exampleInvestment(
  c: Pick<Client, 'query'>,
  userId: string,
  seriesId: string,
  today: Day,
): Promise<InvestmentFacts> {
  const on = monthStart(today),
    v = await investmentView(c, userId, seriesId, { value: 0, valueOn: on, history: [] }, today);
  return exampleFrom(v.netAtValue ?? 0, on);
}
export const exampleFrom = (net: number, on: Day): InvestmentFacts => ({
  value: Math.round((Math.max(0, net) * 1.08) / 1000) * 1000,
  valueOn: on,
  history: [],
});

export const INVESTMENT_STALE_RULE: RuleInput = {
  name: 'Your investment value is old',
  trigger: { type: 'event', event: 'investment_value_old' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'What is {{name}} worth now? 📈',
    body: "You entered {{value}} on {{value_on}}, {{months}} months ago. Look it up in your provider's app and update it, so your picture stays right.",
  },
};
export const INVESTMENT_NEW_YEAR_RULE: RuleInput = {
  name: 'Note the value of your investments on 1 January',
  trigger: { type: 'event', event: 'investment_new_year' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'Note what {{name}} was worth on 1 January 🗓️',
    body: "Your tax return asks what your investments were worth on 1 January. Look it up in your provider's app and add it to the plan, with that date.",
  },
};

/**
 * Two nudges, each once: a value older than three months (once per value), and in the first two
 * weeks of January the value on 1 January (once per year, for a plan without a value of that day).
 */
export async function warnInvestments(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT p.series_id, p.facts, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'investment' AND p.status = 'active' AND s.status IN ('active','paused')`,
      [userId],
    )
  ).rows;
  if (!rows.length) return 0;
  const old = [],
    year = [];
  const jan1 = `${today.slice(0, 4)}-01-01` as Day;
  for (const r of rows) {
    const f = r.facts as InvestmentFacts;
    r.name ??= t('Your investment plan');
    if (f.value != null && f.valueOn && diffDays(today, f.valueOn) > STALE_DAYS)
      old.push({
        id: r.series_id,
        name: r.name,
        amount: f.value,
        date: f.valueOn,
        key: `old-${f.valueOn}`,
        vars: {
          value: money0(f.value),
          value_on: new Date(`${f.valueOn}T00:00:00Z`).toLocaleDateString(locale(), {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }),
          months: String(Math.floor(diffDays(today, f.valueOn) / 30.4)),
        },
      });
    if (today <= addDays(jan1, 13) && f.valueOn !== jan1 && !(f.history ?? []).some((h) => h.on === jan1))
      year.push({
        id: r.series_id,
        name: r.name,
        amount: f.value ?? 0,
        date: jan1,
        key: `jan-${today.slice(0, 4)}`,
        vars: {},
      });
  }
  let n = 0;
  if (old.length) {
    await ensureRule(c, userId, 'investment_value_old', INVESTMENT_STALE_RULE);
    n += await evaluateRules(c, userId, today, 'investment_value_old', old);
  }
  if (year.length) {
    await ensureRule(c, userId, 'investment_new_year', INVESTMENT_NEW_YEAR_RULE);
    n += await evaluateRules(c, userId, today, 'investment_new_year', year);
  }
  return n;
}
