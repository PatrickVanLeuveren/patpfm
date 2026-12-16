/**
 * Life events: what changes in someone's life and changes their money with it, such as moving in
 * together, buying a home, getting married or a baby on the way. The user adds them, planned or past,
 * and each comes with a plan: what to save for and what to arrange. The app also sees signs of a
 * bought home in the bank data and asks about it.
 */
import type { Client } from './db.js';
import { addDays, type Day } from './dates.js';
import { PER_MONTH } from './finmonth.js';
import { msg, t } from './i18n.js';
import { locale } from './language.js';
import { workOutPurchase, type PurchaseInput } from './homebuy.js';
import { goalDate, LIFE_EVENT_KINDS, LIFE_PLANS, resolveChanges, type LifeEventKind } from './lifeplans.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { looksLikeMortgage } from './products.js';
import { categoryByPath } from './reference.js';
import { ensureRule } from './subscriptions.js';
import { money0 } from './values.js';

export { LIFE_EVENT_KINDS, type LifeEventKind };

/** How far back the app looks for signs, and the smallest payment to a notary it counts. */
export const LOOK_BACK_DAYS = 120;
export const NOTARY_MIN = 50000;
const NOTARY = /notari|notary/i;

const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(), { day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * The notary a payment went to: the counterparty, the merchant or the description, whichever names
 * one; null when none does.
 */
export function notaryName(p: { counterparty?: string | null; merchant?: string | null; description?: string | null }) {
  const named = [p.counterparty, p.merchant].find((x) => x && NOTARY.test(x));
  if (named) return named.trim();
  if (!p.description || !NOTARY.test(p.description)) return null;
  return (p.counterparty || p.merchant || t('a notary')).trim();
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
export async function homeSigns(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<HomeSign[]> {
  const from = addDays(today, -LOOK_BACK_DAYS);
  const notary = (
    await c.query(
      `SELECT t.id, t.booking_date::text AS on, -t.amount AS amount,
              t.counterparty_name AS counterparty, nullif(m.display_name, 'Unknown') AS merchant, t.description
       FROM transaction t LEFT JOIN merchant m ON m.id = t.merchant_id
       WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount <= -$4::bigint AND t.status = 'booked'
       ORDER BY t.booking_date, t.id`,
      [userId, from, today, NOTARY_MIN],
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
      // Written once, in the language of that moment, and kept with the question.
      evidence: t(
        NOTARY.test(r.name)
          ? 'You paid {amount} to {name} on {day}.'
          : 'You paid {amount} to {name}, a notary, on {day}.',
        { amount: money0(Number(r.amount)), name: r.name, day: day(r.on) },
      ),
    })),
    ...lender.map((r) => ({
      on: r.on as Day,
      ref: r.id as string,
      name: r.name as string,
      amount: Number(r.amount),
      evidence: t('A new monthly payment of {amount} to {name} started on {day}.', {
        amount: money0(Number(r.amount)),
        name: r.name,
        day: day(r.on),
      }),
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
    title: msg('Did you buy a home? 🏡'),
    body: msg(
      '{{evidence}} If you bought a home, say so under Goals and add your mortgage: the app then shows what is left to repay and warns you before your payment changes.',
    ),
  },
};

/**
 * Asks once whether the user bought a home, when the bank data shows signs of it and there is no
 * mortgage yet, and the user has not answered about a home bought around then. The question is kept
 * as a life event the app asks about, so Picture shows it until it is answered.
 */
export async function detectLifeEvents(c: Client, userId: string, today: Day) {
  if (
    (
      await c.query(
        `SELECT 1 FROM financial_product WHERE user_id = $1 AND kind = 'mortgage' AND status = 'active' LIMIT 1`,
        [userId],
      )
    ).rowCount
  )
    return 0;
  const sign = (await homeSigns(c, userId, today))[0];
  if (!sign) return 0;
  // Already told, answered or asked about a home in this time: no new question.
  const known = await c.query(
    `SELECT 1 FROM life_event WHERE user_id = $1 AND kind = 'home_bought' AND happened_on >= $2 LIMIT 1`, // planned ones too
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
  return evaluateRules(c, userId, today, 'home_bought_seen', [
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

/**
 * A home worked out under What you can borrow, and what it changes in the plan of buying it: the own
 * money to save for, and the mortgage and the term life insurance every month.
 */
export function fromPurchase(input: PurchaseInput | null) {
  if (!input) return null;
  const r = workOutPurchase(input);
  const rate = `${input.ratePct.toLocaleString(locale(), { maximumFractionDigits: 2 })}%`;
  return {
    input,
    result: r,
    goals: {
      buying_costs: {
        amount: r.ownMoney,
        why: r.priceAboveLoan
          ? t(
              'Worked out under What you can borrow: the costs of buying ({costs}) and the part of the price above the mortgage ({above}).',
              { costs: money0(r.costs.total), above: money0(r.priceAboveLoan) },
            )
          : t('Worked out under What you can borrow: the costs of buying ({costs}).', { costs: money0(r.costs.total) }),
      },
    } as Record<string, { amount: number; why: string }>,
    changes: {
      mortgage: {
        amount: -r.monthly.net,
        why: r.loan
          ? t(
              'Worked out under What you can borrow: {loan} at {rate} over 30 years, {gross} a month before the interest back from the tax office.',
              { loan: money0(r.loan), rate, gross: money0(r.monthly.gross) },
            )
          : t('Worked out under What you can borrow: with this income there is no mortgage to count.'),
      },
      life_insurance: {
        amount: -r.lifeInsurance.premium,
        why: r.lifeInsurance.example
          ? t(
              'For {insured}, falling with the mortgage over 30 years. The premium depends on your age, your health and the amount: an example, fill in a quote.',
              { insured: money0(r.lifeInsurance.insured) },
            )
          : t(
              'The premium you filled in under What you can borrow, for {insured} falling with the mortgage over 30 years.',
              { insured: money0(r.lifeInsurance.insured) },
            ),
      },
    } as Record<string, { amount: number; why: string }>,
  };
}

/**
 * What the user pays for their home per month, from their recurring payments on the accounts in free
 * to spend: all housing payments (rent or mortgage, energy, water, internet) and the rent alone.
 */
export async function housingPerMonth(c: Pick<Client, 'query'>, userId: string) {
  const rows = (
    await c.query(
      `SELECT k.path::text AS path, abs(s.amount_expected)::float8 AS amount, s.cadence
       FROM recurring_series s JOIN account a ON a.id = s.account_id AND a.in_free_to_spend JOIN category k ON k.id = s.category_id
       WHERE s.user_id = $1 AND s.status = 'active' AND s.direction = 'out' AND k.path <@ 'living.housing'`,
      [userId],
    )
  ).rows as { path: string; amount: number; cadence: string }[];
  const perMonth = (keep: (path: string) => boolean) =>
    Math.round(rows.filter((r) => keep(r.path)).reduce((t, r) => t + r.amount * (PER_MONTH[r.cadence] ?? 1), 0));
  return {
    all: perMonth(() => true),
    rent: perMonth((p) => p === 'living.housing.rent' || p.startsWith('living.housing.rent.')),
  };
}

/**
 * The monthly changes of the plans of the life events the user confirmed that are still ahead: they
 * count in the year ahead from their first day. Once that day has passed, the user's own payments
 * show the change.
 */
export async function changesAhead(c: Pick<Client, 'query'>, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT id, kind, happened_on::text AS on, changes, purchase FROM life_event WHERE user_id = $1 AND state = 'confirmed' ORDER BY happened_on, created_at`,
      [userId],
    )
  ).rows;
  if (!rows.length) return [];
  const housing = await housingPerMonth(c, userId);
  return rows.flatMap((r) => {
    const plan = LIFE_PLANS[r.kind as LifeEventKind];
    const bought = r.kind === 'home_bought' ? fromPurchase(r.purchase) : null;
    return resolveChanges(r.kind, r.on, r.changes ?? {}, housing, bought?.changes)
      .filter((ch) => ch.from > today && ch.amount !== 0)
      .map((ch) => ({
        ...ch,
        eventId: r.id as string,
        icon: plan.icon,
        event: t(r.on > today ? plan.planned : plan.happened),
      }));
  });
}

/**
 * The life events of a user, each with its plan: the ones the app asks about first, then the planned
 * ones (soonest first), then what happened (newest first). A point of the plan to save for shows the
 * goal made for it, while that goal is there.
 */
export async function lifeEvents(c: Pick<Client, 'query'>, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT id, kind, happened_on::text AS on, source, state, evidence, done, changes, purchase FROM life_event
       WHERE user_id = $1 AND state <> 'dismissed'
       ORDER BY state = 'asked' DESC, happened_on > $2 DESC,
                CASE WHEN happened_on > $2 THEN happened_on END, happened_on DESC, created_at DESC`,
      [userId, today],
    )
  ).rows;
  const goals = (
    await c.query(
      `SELECT id, life_event_id AS "eventId", plan_key AS key, target_amount::float8 AS target, balance::float8 AS balance
       FROM goal WHERE user_id = $1 AND status = 'active' AND life_event_id IS NOT NULL ORDER BY created_at`,
      [userId],
    )
  ).rows;
  // A mortgage and a term life insurance in the app: the points of buying a home that are done by that.
  const inApp = new Set<string>(
    rows.some((r) => r.kind === 'home_bought')
      ? (
          await c.query(
            `SELECT CASE WHEN kind = 'mortgage' THEN 'mortgage' ELSE 'life_insurance' END AS key FROM financial_product
             WHERE user_id = $1 AND status = 'active' AND (kind = 'mortgage' OR (kind = 'insurance' AND facts->'covers' ? 'life'))`,
            [userId],
          )
        ).rows.map((x) => x.key as string)
      : [],
  );
  const housing = rows.some((r) => LIFE_PLANS[r.kind as LifeEventKind].changes.some((ch) => ch.from))
    ? await housingPerMonth(c, userId)
    : { all: 0, rent: 0 };
  return rows.map((r) => {
    const plan = LIFE_PLANS[r.kind as LifeEventKind];
    const planned = r.on > today;
    const asked = r.state === 'asked';
    const done = new Set<string>(r.done ?? []);
    const bought = r.kind === 'home_bought' && !asked ? fromPurchase(r.purchase) : null;
    return {
      id: r.id as string,
      kind: r.kind as LifeEventKind,
      icon: plan.icon,
      label: t(planned ? plan.planned : plan.happened),
      on: r.on as Day,
      planned,
      source: r.source as 'told' | 'detected',
      state: r.state as 'asked' | 'confirmed',
      evidence: r.evidence as string | null,
      goals: asked
        ? []
        : plan.goals.map((g) => {
            const goal = goals.find((x) => x.eventId === r.id && x.key === g.key);
            const worked = bought?.goals[g.key];
            return {
              key: g.key,
              name: t(g.name),
              amount: worked?.amount ?? g.amount,
              categoryId: g.category ? categoryByPath(g.category).id : null,
              targetDate: goalDate(r.on as Day, today),
              why: worked?.why ?? t(g.why),
              goal: goal
                ? {
                    id: goal.id as string,
                    target: Number(goal.target),
                    balance: Number(goal.balance),
                    progress: Math.round((Number(goal.balance) / Number(goal.target)) * 1000) / 10,
                  }
                : null,
            };
          }),
      checks: asked
        ? []
        : plan.checks.map((k) => ({
            key: k.key,
            text: t(k.text),
            href: k.href ?? null,
            done: done.has(k.key) || (r.kind === 'home_bought' && !planned && inApp.has(k.key)),
          })),
      changes: asked
        ? []
        : resolveChanges(r.kind as LifeEventKind, r.on as Day, r.changes ?? {}, housing, bought?.changes).map((ch) => ({
            ...ch,
            ahead: ch.from > today,
          })),
      purchase: bought ? { ...bought.input, result: bought.result } : null,
    };
  });
}

/** The kinds of life events there are, to add one. */
export const lifeKinds = () =>
  LIFE_EVENT_KINDS.map((kind) => ({
    kind,
    icon: LIFE_PLANS[kind].icon,
    planned: t(LIFE_PLANS[kind].planned),
    happened: t(LIFE_PLANS[kind].happened),
  }));
