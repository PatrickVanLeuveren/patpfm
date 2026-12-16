/**
 * Preferences: the parameters a user sets about their own money, such as the safety buffer.
 * One registry describes every field. From it follow the screen, the validation, the calculation
 * block "Your preference" and the history: every change is kept, and rules on the event
 * "you change a preference" can react to it.
 *
 * The texts of the registry are English and marked; `shownPreference` gives a field in the user's
 * language for the screen. The calculation block keeps the English label (the admin side).
 */
import { createHash } from 'node:crypto';
import type { Recompute } from './recompute-types.js';
import type { Value } from './calc.js';
import { type Day } from './dates.js';
import { type Client } from './db.js';
import { evaluateRules } from './nudges.js';
import { msg, t } from './i18n.js';
import { money } from './values.js';

export interface PreferenceDef {
  key: string;
  /** Column in budget_settings. */
  column: string;
  group: string;
  label: string;
  hint: string;
  /** rate: a percentage with up to two decimals that may be left empty (null), such as an interest rate. */
  kind: 'money' | 'number' | 'percentage' | 'rate' | 'boolean' | 'choice';
  min?: number;
  max?: number;
  options?: Record<string, string>;
  /** Shown only when another preference has one of these values. */
  when?: { key: string; in: unknown[] };
}

export const PREFERENCES: PreferenceDef[] = [
  {
    key: 'safetyBuffer',
    column: 'safety_buffer',
    group: msg('Free to spend'),
    label: msg('Safety buffer'),
    kind: 'money',
    min: 0,
    max: 100_000_00,
    hint: msg(
      'The amount you always want to keep. It is left out of free to spend, and you are warned when your balance is heading below it.',
    ),
  },
  {
    key: 'smoothBills',
    column: 'smooth_bills',
    group: msg('Free to spend'),
    label: msg('Smooth yearly bills'),
    kind: 'boolean',
    hint: msg('Set a part of your quarterly to yearly bills aside each month, inside free to spend.'),
  },
  {
    key: 'savingsRateTarget',
    column: 'savings_rate_target',
    group: msg('Saving'),
    label: msg('Savings rate you aim for'),
    kind: 'percentage',
    min: 0,
    max: 90,
    hint: msg(
      'The share of your income you want to keep. Calculations and nudges can compare your real savings rate with it.',
    ),
  },
  {
    key: 'windfallShare',
    column: 'windfall_share',
    group: msg('Saving'),
    label: msg('Share of extra money to set aside'),
    kind: 'percentage',
    min: 0,
    max: 100,
    hint: msg(
      'When clearly more than usual comes in, such as a bonus or a tax refund, the app offers to move this share to savings.',
    ),
  },
  {
    key: 'savingsInterestPct',
    column: 'savings_interest_pct',
    group: msg('Saving'),
    label: msg('Interest your savings earn'),
    kind: 'rate',
    min: 0,
    max: 10,
    hint: msg(
      'The yearly rate on your savings account, from your bank. Extra repayment offers compare a debt with it. Left empty, the app works it out from the interest your bank paid, or assumes 1.5%.',
    ),
  },
  {
    key: 'offerExtraRepay',
    column: 'offer_extra_repay',
    group: msg('Saving'),
    label: msg('Offer extra repayments on debts'),
    kind: 'boolean',
    hint: msg(
      'When extra money comes in or is left over before payday, also offer to repay it on the debt that costs the most interest, when that costs clearly more than savings earn.',
    ),
  },
  {
    key: 'financialMonth',
    column: 'fin_month_mode',
    group: msg('Your financial month'),
    label: msg('When your month starts'),
    kind: 'choice',
    options: {
      income: msg('The day my income arrives'),
      fixed_day: msg('A fixed day of the month'),
      calendar: msg('The 1st (calendar month)'),
    },
    hint: msg(
      'Your financial month runs from money in to the next money in. Insights and free to spend follow it. By income needs one clear monthly income; otherwise the fixed day below is used.',
    ),
  },
  {
    key: 'financialMonthDay',
    column: 'fin_month_day',
    group: msg('Your financial month'),
    label: msg('Day of the month'),
    kind: 'number',
    min: 1,
    max: 28,
    when: { key: 'financialMonth', in: ['fixed_day', 'income'] },
    hint: msg('The day your financial month starts when you choose a fixed day, or when it cannot follow your income.'),
  },
  {
    key: 'financialMonthShift',
    column: 'fin_month_shift',
    group: msg('Your financial month'),
    label: msg('Follow banking days'),
    kind: 'boolean',
    when: { key: 'financialMonth', in: ['fixed_day', 'income'] },
    hint: msg(
      'When the day falls in a weekend or on a bank holiday, start on the last banking day before it. A salary that is paid early then still counts for the month it is meant for.',
    ),
  },
  {
    key: 'missedGraceDays',
    column: 'missed_grace_days',
    group: msg('Predictions'),
    label: msg('Days to wait for an expected payment'),
    kind: 'number',
    min: 0,
    max: 14,
    hint: msg(
      'How many days after the expected date a payment still counts as coming, before it is reported as missed.',
    ),
  },
];

/** Rules keep their state per subject, and a subject is a uuid: a fixed one per preference. */
const subjectId = (key: string) =>
  createHash('md5')
    .update(`preference:${key}`)
    .digest('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

export const preferenceByKey = (key: unknown) => PREFERENCES.find((p) => p.key === key);

/** A value as the user reads it. */
export function showPreference(d: PreferenceDef, v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (d.kind === 'money') return money(Number(v));
  if (d.kind === 'percentage' || d.kind === 'rate') return `${Number(v)}%`;
  if (d.kind === 'boolean') return v ? t('on') : t('off');
  if (d.kind === 'choice') return d.options?.[String(v)] ? t(d.options[String(v)]) : String(v);
  return String(v);
}

/** A field as the screen shows it: its texts in the user's language. */
export const shownPreference = (d: PreferenceDef) => ({
  ...d,
  group: t(d.group),
  label: t(d.label),
  hint: t(d.hint),
  options: d.options && Object.fromEntries(Object.entries(d.options).map(([value, text]) => [value, t(text)])),
});

/** Pure: the cleaned value, or a message for the user. */
export function checkPreference(d: PreferenceDef, v: unknown): { value: unknown } | { error: string } {
  const label = t(d.label);
  if (d.kind === 'boolean')
    return typeof v === 'boolean' ? { value: v } : { error: t('{label}: choose on or off', { label }) };
  if (d.kind === 'choice')
    return typeof v === 'string' && d.options && v in d.options
      ? { value: v }
      : { error: t('{label}: choose one of the options', { label }) };
  if (d.kind === 'rate') {
    if (v === null) return { value: null };
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.round(v * 100) / 100 !== v)
      return {
        error: t('{label}: a percentage with at most two decimals, for example 2.25, or empty', { label }),
      };
    if ((d.min !== undefined && v < d.min) || (d.max !== undefined && v > d.max))
      return { error: t('{label}: between {min}% and {max}%', { label, min: String(d.min), max: String(d.max) }) };
    return { value: v };
  }
  if (!Number.isInteger(v))
    return {
      error:
        d.kind === 'money'
          ? t('{label}: fill in a whole amount in cents', { label })
          : t('{label}: fill in a whole number', { label }),
    };
  const n = v as number;
  if ((d.min !== undefined && n < d.min) || (d.max !== undefined && n > d.max)) {
    const lim = (x: number) => showPreference(d, x);
    return { error: t('{label}: between {min} and {max}', { label, min: lim(d.min ?? 0), max: lim(d.max ?? 0) }) };
  }
  return { value: n };
}

const COLS = PREFERENCES.map(
  (p) => `${p.column}${p.kind === 'money' || p.kind === 'rate' ? '::float8' : ''} AS "${p.key}"`,
).join(', ');
export async function loadPreferences(c: Pick<Client, 'query'>, userId: string): Promise<Record<string, unknown>> {
  await c.query(`INSERT INTO budget_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [userId]);
  return (await c.query(`SELECT ${COLS} FROM budget_settings WHERE user_id = $1`, [userId])).rows[0];
}

/** The value of one preference for a calculation. */
export async function preferenceValue(c: Pick<Client, 'query'>, userId: string, key: unknown): Promise<Value | null> {
  const d = preferenceByKey(key);
  if (!d) return null;
  const v = (await loadPreferences(c, userId))[d.key];
  if (d.kind === 'boolean') return { type: 'boolean', value: v === true };
  if (d.kind === 'choice') return null;
  return {
    type: d.kind === 'money' ? 'money' : d.kind === 'percentage' || d.kind === 'rate' ? 'percentage' : 'number',
    value: v === null ? null : Number(v),
  };
}
/** Preferences a calculation can read: everything with a number or a yes/no. */
export const PREFERENCE_BLOCKS = () =>
  Object.fromEntries(PREFERENCES.filter((p) => p.kind !== 'choice').map((p) => [p.key, p.label]));

/**
 * Applies changes. Each one is written to the history and offered to rules on "you change a preference".
 * `by` says who did it: the user, or the app itself (for example after a suggestion the user accepted).
 */
export async function changePreferences(
  c: Client,
  userId: string,
  changes: Record<string, unknown>,
  today: Day,
  recompute: Recompute,
  by = msg('you'),
): Promise<{ changed: string[] } | { error: string }> {
  const before = await loadPreferences(c, userId);
  const done: { d: PreferenceDef; from: unknown; to: unknown }[] = [];
  for (const [key, raw] of Object.entries(changes)) {
    const d = preferenceByKey(key);
    if (!d) return { error: t('Unknown preference: {key}', { key }) };
    const r = checkPreference(d, raw);
    if ('error' in r) return r;
    if (r.value === before[key]) continue;
    await c.query(`UPDATE budget_settings SET ${d.column} = $2 WHERE user_id = $1`, [userId, r.value]);
    await c.query(
      `INSERT INTO preference_change (user_id, key, old_value, new_value, changed_by) VALUES ($1,$2,$3,$4,$5)`,
      [userId, key, JSON.stringify(before[key] ?? null), JSON.stringify(r.value), by],
    );
    done.push({ d, from: before[key], to: r.value });
  }
  if (done.length) {
    await recompute(c, userId, today, { type: 'settings', detail: { preferences: done.map((x) => x.d.key) } });
    await evaluateRules(
      c,
      userId,
      today,
      'preference_changed',
      done.map((x) => ({
        id: subjectId(x.d.key),
        name: t(x.d.label),
        amount: 0,
        date: today,
        key: String(Date.now()),
        vars: {
          setting: t(x.d.label),
          from: showPreference(x.d, x.from),
          to: showPreference(x.d, x.to),
          changed_by: t(by),
        },
      })),
    );
  }
  return { changed: done.map((x) => x.d.key) };
}
