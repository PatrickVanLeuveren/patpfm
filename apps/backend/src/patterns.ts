import type { Client } from './db.js';
import { addMonths, diffDays, type Day } from './dates.js';
import { msg, t } from './i18n.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { isDay, money } from './values.js';

/**
 * What the user adds to a recurring pattern: what it is for, in their own words, and the last
 * payment. Bank data shows neither. A payment order of the bank brings its own end date; the
 * user's date wins over it.
 */
export interface PatternDetails {
  purpose?: string | null;
  endDate?: Day | null;
}
export class DetailsError extends Error {
  constructor(
    message: string,
    public field: string,
  ) {
    super(message);
  }
}

/** Reads the details from a request: only the fields that are sent; null clears one. */
export function readDetails(b: Record<string, unknown>, today: Day): PatternDetails {
  const out: PatternDetails = {};
  if (b.purpose !== undefined) {
    if (b.purpose !== null && typeof b.purpose !== 'string')
      throw new DetailsError(t('What it is for must be text'), 'purpose');
    const p = (b.purpose ?? '').trim().replace(/\s+/g, ' ');
    if (p.length > 60) throw new DetailsError(t('What it is for can be at most 60 characters'), 'purpose');
    out.purpose = p || null;
  }
  if (b.endDate !== undefined) {
    if (b.endDate !== null && (!isDay(b.endDate) || b.endDate < today || b.endDate > addMonths(today, 480)))
      throw new DetailsError(
        t('The last payment must be a date from today up to 40 years ahead, or empty'),
        'endDate',
      );
    out.endDate = (b.endDate as Day | null) ?? null;
  }
  return out;
}

/** Stores the details. Clearing the end date gives the bank's end date back, if there is one, at the next recompute. */
export async function saveDetails(c: Client, userId: string, id: string, d: PatternDetails) {
  if (d.purpose !== undefined)
    await c.query(`UPDATE recurring_series SET purpose = $3, updated_at = now() WHERE user_id = $1 AND id = $2`, [
      userId,
      id,
      d.purpose,
    ]);
  if (d.endDate !== undefined)
    await c.query(
      `UPDATE recurring_series SET end_date = $3, end_source = CASE WHEN $3::date IS NULL THEN NULL ELSE 'user' END, updated_at = now() WHERE user_id = $1 AND id = $2`,
      [userId, id, d.endDate],
    );
}

export const PATTERN_ENDING_RULE: RuleInput = {
  name: 'A recurring payment comes for the last time',
  trigger: { type: 'event', event: 'pattern_ending' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: '{{headline}} 🏁', body: '{{what}} {{after}}' },
};
const PER: Record<string, string> = {
  weekly: msg('a week'),
  four_weekly: msg('every four weeks'),
  monthly: msg('a month'),
  quarterly: msg('a quarter'),
  half_yearly: msg('every half year'),
  yearly: msg('a year'),
};

/** A nudge in the month before the last payment of a pattern (or the last income), once. */
export async function warnEndingPatterns(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT s.id, s.direction, s.cadence, s.amount_expected::float8 AS amount, s.end_date, s.end_source, s.purpose,
            coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'A recurring payment') AS name
     FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE s.user_id = $1 AND s.status = 'active' AND s.end_date IS NOT NULL AND s.end_date >= $2 AND s.end_date <= $2::date + 31`,
      [userId, today],
    )
  ).rows;
  if (!rows.length) return 0;
  const subjects = rows.map((r) => {
    // The name the query gives a pattern without one is a text of the app; the nudge is written in the user's language.
    const name = r.name === 'A recurring payment' ? t('A recurring payment') : r.name;
    const who = r.purpose ? `${r.purpose} (${name})` : name,
      amount = money(r.amount),
      days = diffDays(r.end_date, today);
    return {
      id: r.id,
      name: who,
      amount: r.amount,
      date: r.end_date as Day,
      key: 'last',
      vars:
        r.direction === 'out'
          ? {
              headline:
                days === 0
                  ? t('Your last payment for {who} is today', { who })
                  : days === 1
                    ? t('Your last payment for {who} is tomorrow', { who })
                    : t('Your last payment for {who} is in {days} days', { who, days }),
              what:
                r.end_source === 'bank'
                  ? t('{amount}, the last date of the payment order at your bank.', { amount })
                  : `${amount}.`,
              after: t('After that {amount} {per} stays with you; your outlook already counts with it.', {
                amount,
                per: PER[r.cadence] ? t(PER[r.cadence]) : '',
              }),
            }
          : {
              headline:
                days === 0
                  ? t('{who} comes for the last time today', { who })
                  : days === 1
                    ? t('{who} comes for the last time tomorrow', { who })
                    : t('{who} comes for the last time in {days} days', { who, days }),
              what: `${amount}.`,
              after: t('After that it no longer comes in; your outlook already counts with it.'),
            },
    };
  });
  await ensureRule(c, userId, 'pattern_ending', PATTERN_ENDING_RULE);
  return evaluateRules(c, userId, today, 'pattern_ending', subjects);
}
