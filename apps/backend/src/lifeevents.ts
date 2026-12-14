/**
 * Life events: what changes in someone's life and changes their money with it. The first one is
 * buying a home, which leads into adding the mortgage. The user can say it happened, or the app
 * sees signs of it in the bank data and asks.
 */
import type { Client } from './db.js';
import { addDays, type Day } from './dates.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { looksLikeMortgage } from './products.js';
import { ensureRule } from './subscriptions.js';
import { money0 } from './values.js';

export const LIFE_EVENT_KINDS = ['home_bought'] as const;
export type LifeEventKind = (typeof LIFE_EVENT_KINDS)[number];
export const LIFE_EVENT_LABEL: Record<LifeEventKind, string> = { home_bought: 'Bought a home' };

/** How far back the app looks for signs, and the smallest payment to a notary it counts. */
export const LOOK_BACK_DAYS = 120;
export const NOTARY_MIN = 50000;
const NOTARY = /notari|notary/i;

const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * The notary a payment went to: the counterparty, the merchant or the description, whichever names
 * one; null when none does.
 */
export function notaryName(t: { counterparty?: string | null; merchant?: string | null; description?: string | null }) {
  const named = [t.counterparty, t.merchant].find((x) => x && NOTARY.test(x));
  if (named) return named.trim();
  if (!t.description || !NOTARY.test(t.description)) return null;
  return (t.counterparty || t.merchant || 'a notary').trim();
}

/** A sign of a bought home in the bank data, as one sentence. */
export interface HomeSign {
  on: Day;
  ref: string;
  name: string;
  amount: number;
  evidence: string;
}

/**
 * Signs of a bought home in the last four months: a payment to a notary (the transfer of a home goes
 * through one), or a new monthly payment that looks like a mortgage. The earliest sign comes first.
 */
export async function homeSigns(c: Pick<Client, 'query'>, userId: string, t: Day): Promise<HomeSign[]> {
  const from = addDays(t, -LOOK_BACK_DAYS);
  const notary = (
    await c.query(
      `SELECT t.id, t.booking_date::text AS on, -t.amount AS amount,
              t.counterparty_name AS counterparty, nullif(m.display_name, 'Unknown') AS merchant, t.description
       FROM transaction t LEFT JOIN merchant m ON m.id = t.merchant_id
       WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount <= -$4::bigint AND t.status = 'booked'
       ORDER BY t.booking_date, t.id`,
      [userId, from, t, NOTARY_MIN],
    )
  ).rows
    .map((r) => ({ ...r, name: notaryName(r) }))
    .filter((r) => r.name);
  const lender = (
    await c.query(
      `SELECT s.id, s.direction, s.category_id AS "categoryId", coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name,
              abs(s.amount_expected)::float8 AS amount,
              (SELECT min(t.booking_date)::text FROM transaction t WHERE t.user_id = s.user_id AND t.recurring_series_id = s.id) AS on
       FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id
       WHERE s.user_id = $1 AND s.direction = 'out' AND s.cadence = 'monthly' AND s.status IN ('active', 'candidate')
         AND NOT EXISTS (SELECT 1 FROM financial_product p WHERE p.series_id = s.id AND p.status = 'active')`,
      [userId],
    )
  ).rows.filter((r) => looksLikeMortgage(r) && r.on && r.on >= from);
  return [
    ...notary.map((r) => ({
      on: r.on as Day,
      ref: r.id as string,
      name: r.name as string,
      amount: Number(r.amount),
      evidence: `You paid ${money0(Number(r.amount))} to ${r.name}${NOTARY.test(r.name) ? '' : ', a notary,'} on ${day(r.on)}.`,
    })),
    ...lender.map((r) => ({
      on: r.on as Day,
      ref: r.id as string,
      name: r.name as string,
      amount: Number(r.amount),
      evidence: `A new monthly payment of ${money0(Number(r.amount))} to ${r.name} started on ${day(r.on)}.`,
    })),
  ].sort((a, b) => a.on.localeCompare(b.on));
}

export const HOME_BOUGHT_RULE: RuleInput = {
  name: 'Did you buy a home?',
  trigger: { type: 'event', event: 'home_bought_seen' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'Did you buy a home? 🏡',
    body: '{{evidence}} If you bought a home, add your mortgage under Picture: the app then shows what is left to repay and warns you before your payment changes.',
  },
};

/**
 * Asks once whether the user bought a home, when the bank data shows signs of it and there is no
 * mortgage yet, and the user has not answered about a home bought around then. The question is kept
 * as a life event the app asks about, so Picture shows it until it is answered.
 */
export async function detectLifeEvents(c: Client, userId: string, t: Day) {
  if (
    (
      await c.query(
        `SELECT 1 FROM financial_product WHERE user_id = $1 AND kind = 'mortgage' AND status = 'active' LIMIT 1`,
        [userId],
      )
    ).rowCount
  )
    return 0;
  const sign = (await homeSigns(c, userId, t))[0];
  if (!sign) return 0;
  // Already told, answered or asked about a home in this time: no new question.
  const known = await c.query(
    `SELECT 1 FROM life_event WHERE user_id = $1 AND kind = 'home_bought' AND happened_on >= $2 LIMIT 1`,
    [userId, addDays(sign.on, -LOOK_BACK_DAYS)],
  );
  if (known.rowCount) return 0;
  const id = (
    await c.query(
      `INSERT INTO life_event (user_id, kind, happened_on, source, state, evidence) VALUES ($1, 'home_bought', $2, 'detected', 'asked', $3)
       ON CONFLICT (user_id, kind, happened_on) DO NOTHING RETURNING id`,
      [userId, sign.on, sign.evidence],
    )
  ).rows[0]?.id;
  if (!id) return 0;
  await ensureRule(c, userId, 'home_bought_seen', HOME_BOUGHT_RULE);
  return evaluateRules(c, userId, t, 'home_bought_seen', [
    {
      id,
      name: sign.name,
      amount: sign.amount,
      date: sign.on,
      key: `home-${sign.on}`,
      vars: { evidence: sign.evidence },
    },
  ]);
}

/** The life events of a user: the ones the app asks about first, then what happened, newest first. */
export async function lifeEvents(c: Pick<Client, 'query'>, userId: string) {
  return (
    await c.query(
      `SELECT id, kind, happened_on::text AS on, source, state, evidence FROM life_event
       WHERE user_id = $1 AND state <> 'dismissed' ORDER BY state = 'asked' DESC, happened_on DESC, created_at DESC`,
      [userId],
    )
  ).rows.map((r) => ({ ...r, label: LIFE_EVENT_LABEL[r.kind as LifeEventKind] ?? r.kind }));
}
