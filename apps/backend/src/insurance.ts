/**
 * Insurance, as the bank sees it: a premium going to an insurer. Bank data (PSD2) shows the premium,
 * not the policy. A recurring premium becomes an insurance on its pattern: the user says what it
 * covers, and the app shows the premium per year and how it changed (from the transactions), the
 * deductible used this year (the insurer's deductible bills), the renewal, and the new premium from
 * the insurer's letter in the outlook. It does not judge whether a cover is needed: that is advice.
 */
import type { Client } from './db.js';
import { addMonths, diffDays, monthStart, type Day } from './dates.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { categoryById, UNKNOWN_MERCHANT } from './reference.js';
import { isDay, money } from './values.js';
import { locale } from './language.js';
import { t } from './i18n.js';

export const COVERS = [
  'health',
  'liability',
  'contents',
  'home',
  'car',
  'travel',
  'legal',
  'life',
  'funeral',
  'other',
] as const;
export type Cover = (typeof COVERS)[number];

export interface InsuranceFacts {
  /** What it covers; a package can cover several. */
  covers: Cover[];
  /** A day the policy renews (rolled forward a year at a time). Health insurance renews on 1 January. */
  renewsOn: Day | null;
  /** The deductible for a calendar year, in cents (health: the compulsory one plus any voluntary). */
  deductible: number | null;
  /** The premium per payment from the insurer's letter, in cents, and from when. */
  newPremium: number | null;
  newFrom: Day | null;
}
export class InsuranceError extends Error {
  constructor(
    message: string,
    public field: string,
  ) {
    super(message);
  }
}

const longDate = (d: Day) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const MAX = 10_000_00;
const PER_YEAR: Record<string, number> = {
  weekly: 52,
  four_weekly: 13,
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  yearly: 1,
};

/** A pattern that looks like an insurance premium: an insurance category, or an insurer by name. */
export const looksLikeInsurance = (s: { direction: string; categoryId?: string | null; name?: string | null }) => {
  if (s.direction !== 'out') return false;
  const path = s.categoryId ? (categoryById(s.categoryId)?.path ?? '') : '';
  return (
    path === 'finance.insurance' ||
    path.startsWith('finance.insurance.') ||
    path.endsWith('.insurance') ||
    /verzeker|insur|assur|polis/i.test(s.name ?? '')
  );
};

/** What it probably covers, from its category and name, to tick in advance. */
export function guessCovers(s: {
  categoryId?: string | null;
  name?: string | null;
  description?: string | null;
}): Cover[] {
  const path = s.categoryId ? (categoryById(s.categoryId)?.path ?? '') : '',
    text = `${s.name ?? ''} ${s.description ?? ''}`;
  if (path === 'living.health.insurance' || /zorg|health/i.test(text)) return ['health'];
  if (path === 'transport.car.insurance' || /auto|car\b/i.test(text)) return ['car'];
  const out: Cover[] = [];
  if (/aansprakelijk|liabil|woonpakket/i.test(text)) out.push('liability');
  if (/inboedel|contents|woonpakket/i.test(text)) out.push('contents');
  if (/opstal|home|building/i.test(text)) out.push('home');
  if (/reis|travel/i.test(text)) out.push('travel');
  if (/rechtsbijstand|legal/i.test(text)) out.push('legal');
  if (/overlijden|leven|life/i.test(text)) out.push('life');
  if (/uitvaart|funeral/i.test(text)) out.push('funeral');
  return out;
}

/** Reads the facts; each wrong one gives an error naming its field. */
export function readInsuranceFacts(v: unknown, today: Day): InsuranceFacts {
  const f = (v ?? {}) as Record<string, unknown>;
  const covers = Array.isArray(f.covers) ? [...new Set(f.covers)] : [];
  if (!covers.length || covers.some((c) => !COVERS.includes(c as Cover)))
    throw new InsuranceError(t('Tick what it covers: {list}', { list: COVERS.join(', ') }), 'covers');
  const renewsOn = f.renewsOn == null || f.renewsOn === '' ? null : f.renewsOn;
  if (renewsOn !== null && (!isDay(renewsOn) || Math.abs(diffDays(renewsOn, today)) > 10 * 366))
    throw new InsuranceError(t('Fill in the day it renews, or leave it empty'), 'renewsOn');
  const deductible = f.deductible == null || f.deductible === '' ? null : f.deductible;
  if (
    deductible !== null &&
    (!Number.isInteger(deductible) || (deductible as number) < 0 || (deductible as number) > MAX)
  )
    throw new InsuranceError(t('The deductible is an amount in whole cents, up to €10,000'), 'deductible');
  const newPremium = f.newPremium == null || f.newPremium === '' ? null : f.newPremium;
  if (
    newPremium !== null &&
    (!Number.isInteger(newPremium) || (newPremium as number) < 1 || (newPremium as number) > MAX)
  )
    throw new InsuranceError(t('The new premium is an amount in whole cents, up to €10,000'), 'newPremium');
  let newFrom: Day | null = null;
  if (newPremium !== null) {
    if (!isDay(f.newFrom)) throw new InsuranceError(t('Fill in from when the new premium applies'), 'newFrom');
    if (Math.abs(diffDays(f.newFrom, today)) > 366)
      throw new InsuranceError(t('The new premium applies within a year from today'), 'newFrom');
    newFrom = f.newFrom;
  }
  return {
    covers: covers as Cover[],
    renewsOn: renewsOn as Day | null,
    deductible: deductible as number | null,
    newPremium: newPremium as number | null,
    newFrom,
  };
}

/** The next 1 January after a day. */
export const nextNewYear = (today: Day): Day => `${Number(today.slice(0, 4)) + 1}-01-01` as Day;
/** A renewal day rolled forward a year at a time to today or later. */
export function nextRenewal(renewsOn: Day, today: Day): Day {
  let d = renewsOn;
  while (d < today) d = addMonths(d, 12);
  while (addMonths(d, -12) >= today) d = addMonths(d, -12);
  return d;
}

export interface PremiumChange {
  on: Day;
  before: number;
  after: number;
  pct: number;
}
/** Where a premium changed, from its own payments: a new amount that the next payment kept. The last three. */
export function premiumChanges(payments: { date: Day; amount: number }[]): PremiumChange[] {
  const out: PremiumChange[] = [];
  for (let i = 1; i < payments.length; i++) {
    const before = Math.abs(payments[i - 1].amount),
      after = Math.abs(payments[i].amount);
    const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, b * 0.005);
    // The new amount stayed for the next payment, and the old one had been there for the payment before.
    const kept = i + 1 >= payments.length || same(Math.abs(payments[i + 1].amount), after);
    const was = i < 2 || same(Math.abs(payments[i - 2].amount), before);
    if (!same(after, before) && kept && was)
      out.push({ on: payments[i].date, before, after, pct: Math.round(((after - before) / before) * 1000) / 10 });
  }
  return out.slice(-3);
}

export interface InsuranceView {
  covers: Cover[];
  amount: number;
  perYear: number;
  history: PremiumChange[];
  next: { amount: number; from: Day; change: number; perYearChange: number } | null;
  deductible: {
    year: string;
    amount: number;
    used: number;
    left: number;
    bills: { date: Day; amount: number }[];
  } | null;
  renewal: { date: Day; health: boolean; switchUntil: Day | null } | null;
}

/** How the insurer names a deductible bill. */
const BILL = '(eigen ?risico|deductible|own risk|eigen bijdrage)';

/** The premium, its changes, the deductible used this year and the renewal of an insurance on a pattern. */
export async function insuranceView(
  c: Pick<Client, 'query'>,
  userId: string,
  s: { id: string; amount: number; cadence: string },
  f: InsuranceFacts,
  today: Day,
): Promise<InsuranceView> {
  const amount = Number(s.amount),
    perYear = Math.round(amount * (PER_YEAR[s.cadence] ?? 12));
  const own = (
    await c.query(
      `SELECT booking_date AS date, amount::float8 AS amount FROM transaction WHERE user_id = $1 AND recurring_series_id = $2 AND status = 'booked'
       AND coalesce(description, '') !~* '${BILL}' ORDER BY booking_date`,
      [userId, s.id],
    )
  ).rows;
  const health = f.covers.includes('health');
  let deductible: InsuranceView['deductible'] = null;
  if (f.deductible !== null) {
    // The insurer's deductible bills this year: same account, same insurer, named as such (they may have been taken into the premium's pattern).
    const year = today.slice(0, 4);
    const bills = (
      await c.query(
        `SELECT t.booking_date AS date, -t.amount::float8 AS amount FROM recurring_series s
         JOIN transaction t ON t.user_id = s.user_id AND t.account_id = s.account_id AND t.status = 'booked' AND t.amount < 0
          AND t.booking_date >= $3::date AND t.booking_date <= $4::date
          AND ((s.merchant_id <> $5 AND t.merchant_id = s.merchant_id) OR (s.merchant_id = $5 AND upper(regexp_replace(t.counterparty_name, '[0-9]+', '', 'g')) = upper(s.label)))
          AND t.description ~* '${BILL}'
       WHERE s.user_id = $1 AND s.id = $2 ORDER BY t.booking_date`,
        [userId, s.id, `${year}-01-01`, today, UNKNOWN_MERCHANT],
      )
    ).rows as { date: Day; amount: number }[];
    const used = bills.reduce((x, b) => x + b.amount, 0);
    deductible = { year, amount: f.deductible, used, left: Math.max(0, f.deductible - used), bills };
  }
  const next =
    f.newPremium !== null && f.newFrom && f.newPremium !== amount
      ? {
          amount: f.newPremium,
          from: f.newFrom,
          change: f.newPremium - amount,
          perYearChange: Math.round((f.newPremium - amount) * (PER_YEAR[s.cadence] ?? 12)),
        }
      : null;
  const renewal = health
    ? { date: nextNewYear(today), health: true, switchUntil: `${today.slice(0, 4)}-12-31` as Day }
    : f.renewsOn
      ? { date: nextRenewal(f.renewsOn, today), health: false, switchUntil: null }
      : null;
  return { covers: f.covers, amount, perYear, history: premiumChanges(own), next, deductible, renewal };
}

/** Example facts that fit the pattern: what it probably covers; for health the compulsory deductible and a premium 4.5% higher from 1 January. */
export function exampleInsurance(
  s: { categoryId?: string | null; name?: string | null; amount: number },
  today: Day,
): InsuranceFacts {
  const guess = guessCovers(s),
    covers: Cover[] = guess.length ? guess : ['other'];
  if (covers.includes('health'))
    return {
      covers,
      renewsOn: null,
      deductible: 38500,
      newPremium: Math.round((Number(s.amount) * 1.045) / 5) * 5,
      newFrom: nextNewYear(today),
    };
  return { covers, renewsOn: addMonths(monthStart(today), 3), deductible: null, newPremium: null, newFrom: null };
}

export const INSURANCE_HEALTH_RULE: RuleInput = {
  name: 'Health insurance for next year',
  trigger: { type: 'event', event: 'insurance_health_switch' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: '{{headline}} 🩺', body: '{{detail}} You can switch health insurer until 31 December.' },
};
export const INSURANCE_RENEWAL_RULE: RuleInput = {
  name: 'An insurance renews',
  trigger: { type: 'event', event: 'insurance_renewal' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: '{{name}} renews on {{date_text}} 🛡️',
    body: "Still the cover you want? Your policy terms say how to change or cancel it. After the first year, most insurance can be cancelled at any time with a month's notice.",
  },
};

/**
 * Two nudges: from 15 November to 31 December, once a year for each health insurance, about next year's
 * premium and the chance to switch; and within 30 days of a renewal day of another insurance, once for each.
 */
export async function warnInsurance(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT p.series_id, p.facts, s.amount_expected::float8 AS amount, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name
     FROM financial_product p JOIN recurring_series s ON s.id = p.series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE p.user_id = $1 AND p.kind = 'insurance' AND p.status = 'active' AND s.status = 'active'`,
      [userId],
    )
  ).rows;
  if (!rows.length) return 0;
  const health = [],
    renew = [];
  const season = today.slice(5) >= '11-15';
  for (const r of rows) {
    const f = r.facts as InsuranceFacts;
    r.name ??= t('Your insurance');
    if (f.covers?.includes('health')) {
      if (!season) continue;
      const jan = nextNewYear(today),
        known = f.newPremium !== null && f.newFrom === jan;
      const change = known ? f.newPremium! - r.amount : 0;
      health.push({
        id: r.series_id,
        name: r.name,
        amount: known ? f.newPremium! : r.amount,
        date: jan,
        key: `switch-${today.slice(0, 4)}`,
        vars: known
          ? {
              headline: t('{name} costs {amount} from 1 January', { name: r.name, amount: money(f.newPremium!) }),
              detail: t('That is {change} a month; your outlook counts with it.', {
                change: `${change >= 0 ? '+' : '−'}${money(Math.abs(change))}`,
              }),
            }
          : {
              headline: t('What does {name} cost next year?', { name: r.name }),
              detail: t(
                "Your insurer sends next year's premium in November. Fill it in on the pattern, so your outlook counts with it.",
              ),
            },
      });
    } else if (f.renewsOn) {
      const d = nextRenewal(f.renewsOn, today),
        days = diffDays(d, today);
      if (days > 0 && days <= 30)
        renew.push({
          id: r.series_id,
          name: r.name,
          amount: r.amount,
          date: d,
          key: `renew-${d}`,
          vars: { date_text: longDate(d) },
        });
    }
  }
  let n = 0;
  if (health.length) {
    await ensureRule(c, userId, 'insurance_health_switch', INSURANCE_HEALTH_RULE);
    n += await evaluateRules(c, userId, today, 'insurance_health_switch', health);
  }
  if (renew.length) {
    await ensureRule(c, userId, 'insurance_renewal', INSURANCE_RENEWAL_RULE);
    n += await evaluateRules(c, userId, today, 'insurance_renewal', renew);
  }
  return n;
}
