/**
 * Subscriptions and windfalls.
 *
 * Subscriptions: the repeating payments for services (streaming, gym, phone, internet), what they
 * cost per month and per year, and a nudge when one of them raises its price. The user can say
 * whether they still use one and that they cancelled one (the app then watches whether it is still
 * collected), and add a free trial to be reminded of before it starts to cost money.
 *
 * Windfall: an incoming amount that is clearly more than everyday money and not one of the
 * regular incomes. A nudge and a widget offer to set a part of it aside before it blends in.
 */
import { addDays, diffDays, today as todayIs, type Day } from './dates.js';
import { type Client } from './db.js';
import { msg, t } from './i18n.js';
import { locale } from './language.js';
import { ensureDefaultRules, evaluateRules, render, saveRule, wording, type RuleInput } from './nudges.js';
import { categoryById, categoryIcon, categoryLabel } from './reference.js';
import { money } from './values.js';

const PER_YEAR: Record<string, number> = {
  weekly: 52,
  biweekly: 26,
  four_weekly: 13,
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  yearly: 1,
};
/** Categories that count as a subscription even though they are not under Leisure. */
const ALSO = ['living.phone', 'living.housing.internet_tv', 'leisure.subscriptions'];

export interface PriceChange {
  from: number;
  to: number;
  pct: number;
  date: Day;
}
/**
 * A price rise: the latest payment is higher than the price of the two payments before it.
 * Those two must be the same (within 2%), so a bill that varies anyway, such as energy by use, is
 * not reported. The rise must be more than 2% and at least 50 cents.
 */
export function priceChange(payments: { date: Day; amount: number }[]): PriceChange | null {
  if (payments.length < 3) return null;
  const [a, b, last] = payments.slice(-3).map((p) => Math.abs(p.amount));
  if (!(b > 0) || Math.abs(a - b) / b > 0.02) return null;
  if (last - b < 50 || last <= b * 1.02) return null;
  return { from: b, to: last, pct: Math.round(((last - b) / b) * 1000) / 10, date: payments[payments.length - 1].date };
}

/** More than everyday money: at least €200 and at least a fifth of the main income. */
export const isWindfall = (amount: number, mainIncome: number) =>
  amount >= Math.max(20_000, Math.round(mainIncome * 0.2));

export const PRICE_RULE: RuleInput = {
  name: 'A subscription raised its price',
  trigger: { type: 'event', event: 'price_increased' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: msg('{{name}} now costs {{amount}} 📈'),
    body: msg(
      'It was {{old}}: {{increase}} more each time, {{per_year}} more a year. Still worth it? Recurring shows all your subscriptions.',
    ),
  },
};
export const WINDFALL_RULE: RuleInput = {
  name: 'Extra money came in',
  trigger: { type: 'event', event: 'windfall_received' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: msg('{{amount}} extra came in 🎁'),
    body: msg(
      'From {{name}}. {{share}} of it would be {{part}}: moved to savings now, it does not blend into everyday spending.',
    ),
  },
};

export const TRIAL_RULE: RuleInput = {
  name: 'A free trial ends',
  trigger: { type: 'event', event: 'trial_ending' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: msg('Your trial of {{name}} ends {{when}} ⏳'),
    body: msg('After that it costs {{price}}. Not for you? Cancel it before {{date}}: Recurring shows how.'),
  },
};
export const STILL_PAID_RULE: RuleInput = {
  name: 'A cancelled subscription was collected again',
  trigger: { type: 'event', event: 'cancelled_still_paid' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: msg('{{name}} still collected {{amount}} 🧐'),
    body: msg(
      'You marked it as cancelled on {{cancelled}}, and it was collected again on {{date}}. Ask them for the confirmation of your cancellation; a direct debit can be reversed at your bank within 8 weeks.',
    ),
  },
};

/** Adds a rule the first time its event happens; a rule the user removed stays away. */
export async function ensureRule(c: Client, userId: string, key: string, rule: RuleInput) {
  const added = ((await c.query(`SELECT rules_added FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]
    ?.rules_added ?? []) as string[];
  if (added.includes(key)) return;
  await ensureDefaultRules(c, userId);
  await saveRule(c, userId, null, rule);
  await c.query(`UPDATE budget_settings SET rules_added = array_append(rules_added, $2) WHERE user_id = $1`, [
    userId,
    key,
  ]);
}

export interface Subscription {
  id: string;
  name: string;
  icon: string;
  category: string;
  cadence: string;
  amount: number;
  perMonth: number;
  perYear: number;
  since: Day;
  lastPaid: Day;
  nextExpected: Day | null;
  payments: number;
  price: PriceChange | null;
  /** What the user said: still used or not; null when never said. */
  used: 'yes' | 'no' | null;
  /** The question "do you still use this?" is open: never answered, or longer than half a year ago. */
  ask: boolean;
  /** The day the user said they cancelled it. */
  cancelledOn: Day | null;
  /** A payment more than five weeks after that day: the cancellation did not arrive. */
  paidAfterCancel: { date: Day; amount: number } | null;
  /** How to cancel a subscription of this kind, step by step, in the running language. */
  cancel: string[];
}

/** The answer to "do you still use this?" is asked again after this many days. */
const ASK_AGAIN_DAYS = 180;
/** A payment this long after the day of cancelling is one too many: a month's notice and a few days. */
const NOTICE_DAYS = 35;

const HOW_TO_CANCEL = {
  online: [
    msg('Cancel in your account on their site or in their app, usually under Account, Membership or Subscription.'),
    msg('Signed up through the App Store or Google Play? Then cancel it there, under Subscriptions.'),
    msg('It usually keeps working until the end of the period you paid for.'),
  ],
  contract: [
    msg(
      'Look up the end date of your contract. After the first term you can cancel on any day, with at most one month of notice.',
    ),
    msg('Moving to another provider? The new one cancels the old one for you, and you keep your number.'),
    msg('Otherwise cancel in your account on their site or by phone, and ask for a confirmation by e-mail.'),
  ],
  membership: [
    msg(
      'Check the term you signed up for: a first year usually has to be finished. After that you can cancel in any month, with at most one month of notice.',
    ),
    msg('Cancel the way you signed up (online if you signed up online) and keep the confirmation.'),
  ],
};
const ALWAYS = [
  msg('Stopping the direct debit at your bank does not end the contract: cancel with the company first.'),
  msg('Then mark it as cancelled here: the app tells you when it is collected again all the same.'),
];
/** The steps to cancel, by the category of the subscription. */
export const howToCancel = (path: string) => {
  const kind =
    path === 'living.phone' || path.startsWith('living.housing')
      ? 'contract'
      : path.startsWith('leisure.hobbies')
        ? 'membership'
        : 'online';
  return [...HOW_TO_CANCEL[kind], ...ALWAYS].map((text) => t(text));
};

/** The payment that came too long after the day of cancelling, if any: the latest one. */
export const paidAfter = (payments: { date: Day; amount: number }[], cancelledOn: Day | null) => {
  if (!cancelledOn) return null;
  const late = payments.filter((p) => p.date > addDays(cancelledOn, NOTICE_DAYS)).pop();
  return late ? { date: late.date, amount: Math.abs(late.amount) } : null;
};
export async function loadSubscriptions(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day = todayIs(),
): Promise<Subscription[]> {
  const rows = (
    await c.query(
      `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label)) AS name, s.type, s.cadence, s.amount_expected::float8 AS amount, s.category_id AS "categoryId",
            s.next_expected AS "nextExpected",
            k.used, k.answered_on AS "answeredOn", k.cancelled_on AS "cancelledOn",
            (SELECT coalesce(json_agg(json_build_object('date', t.booking_date, 'amount', t.amount::float8) ORDER BY t.booking_date), '[]'::json)
               FROM transaction t WHERE t.user_id = s.user_id AND t.recurring_series_id = s.id AND t.status = 'booked') AS payments
     FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id JOIN account a ON a.id = s.account_id
     LEFT JOIN subscription_check k ON k.user_id = s.user_id AND k.series_id = s.id
     WHERE s.user_id = $1 AND s.status = 'active' AND s.direction = 'out' AND NOT s.manual`,
      [userId],
    )
  ).rows;
  // A holiday that comes back every year repeats, but it is not a subscription.
  return rows
    .filter((r) => {
      const path = categoryById(r.categoryId)?.path ?? '';
      return (
        !path.startsWith('leisure.holidays') &&
        (r.type === 'subscription' || ALSO.some((p) => path === p || path.startsWith(`${p}.`)))
      );
    })
    .filter((r) => r.payments.length > 0)
    .map((r) => {
      // After a price rise the new price is what it costs from now on.
      const price = priceChange(r.payments),
        amount = price ? price.to : Math.abs(r.amount);
      const perYear = Math.round(amount * (PER_YEAR[r.cadence] ?? 12));
      return {
        id: r.id,
        name: r.name ?? t('Subscription'),
        icon: categoryIcon(r.categoryId),
        category: categoryLabel(r.categoryId),
        cadence: r.cadence,
        amount,
        perMonth: Math.round(perYear / 12),
        perYear,
        since: r.payments[0].date,
        lastPaid: r.payments[r.payments.length - 1].date,
        nextExpected: r.nextExpected,
        payments: r.payments.length,
        price,
        used: r.used ?? null,
        ask: !r.cancelledOn && (!r.answeredOn || diffDays(today, r.answeredOn) > ASK_AGAIN_DAYS),
        cancelledOn: r.cancelledOn ?? null,
        paidAfterCancel: paidAfter(r.payments, r.cancelledOn ?? null),
        cancel: howToCancel(categoryById(r.categoryId)?.path ?? ''),
      };
    })
    .sort((a, b) => b.perYear - a.perYear);
}

/** Keeps what the user says about one of their subscriptions. False when it is not one of theirs. */
export async function answerSubscription(
  c: Pick<Client, 'query'>,
  userId: string,
  id: string,
  said: { used?: 'yes' | 'no'; cancelled?: boolean },
  today: Day,
) {
  if (!(await loadSubscriptions(c, userId, today)).some((s) => s.id === id)) return false;
  await c.query(`INSERT INTO subscription_check (user_id, series_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
    userId,
    id,
  ]);
  if (said.used)
    await c.query(`UPDATE subscription_check SET used = $3, answered_on = $4 WHERE user_id = $1 AND series_id = $2`, [
      userId,
      id,
      said.used,
      today,
    ]);
  if (said.cancelled !== undefined)
    await c.query(`UPDATE subscription_check SET cancelled_on = $3 WHERE user_id = $1 AND series_id = $2`, [
      userId,
      id,
      said.cancelled ? today : null,
    ]);
  return true;
}

export interface Trial {
  id: string;
  name: string;
  endsOn: Day;
  amount: number;
  cadence: 'monthly' | 'yearly';
  perYear: number;
  /** Days until it ends; 0 on the day itself, negative after it. */
  daysLeft: number;
}
/** A trial stays in the list until a week after it ended. */
const TRIAL_SHOWN_DAYS = 7;
export async function loadTrials(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<Trial[]> {
  const { rows } = await c.query(
    `SELECT id, name, ends_on AS "endsOn", amount::float8 AS amount, cadence FROM subscription_trial
      WHERE user_id = $1 AND ends_on >= $2 ORDER BY ends_on, name`,
    [userId, addDays(today, -TRIAL_SHOWN_DAYS)],
  );
  return rows.map((r) => ({
    ...r,
    perYear: r.amount * (r.cadence === 'yearly' ? 1 : 12),
    daysLeft: diffDays(r.endsOn, today),
  }));
}
export async function addTrial(
  c: Pick<Client, 'query'>,
  userId: string,
  trial: { name: string; endsOn: Day; amount: number; cadence: 'monthly' | 'yearly' },
) {
  await c.query(
    `INSERT INTO subscription_trial (user_id, name, ends_on, amount, cadence) VALUES ($1, $2, $3, $4, $5)`,
    [userId, trial.name.trim(), trial.endsOn, trial.amount, trial.cadence],
  );
}
export const removeTrial = async (c: Pick<Client, 'query'>, userId: string, id: string) =>
  !!(await c.query(`DELETE FROM subscription_trial WHERE user_id = $1 AND id = $2`, [userId, id])).rowCount;

/** Everything Recurring shows about subscriptions: the list, the totals, what is not used and the trials. */
export async function subscriptionHub(c: Pick<Client, 'query'>, userId: string, today: Day) {
  const subscriptions = await loadSubscriptions(c, userId, today);
  const income =
    Number(
      (
        await c.query(
          `SELECT coalesce(sum(s.amount_sum), 0)::float8 AS v FROM spend_daily s JOIN category k ON k.id = s.category_id
      WHERE s.user_id = $1 AND s.direction = 'in' AND k.kind <> 'transfer' AND s.day BETWEEN $2 AND $3`,
          [userId, addDays(today, -90), addDays(today, -1)],
        )
      ).rows[0].v,
    ) / 3;
  const perMonth = subscriptions.reduce((sum, s) => sum + s.perMonth, 0);
  const unused = subscriptions.filter((s) => s.used === 'no' && !s.cancelledOn);
  return {
    subscriptions,
    perMonth,
    perYear: subscriptions.reduce((sum, s) => sum + s.perYear, 0),
    shareOfIncome: income > 0 ? Math.round((perMonth / income) * 1000) / 10 : null,
    risen: subscriptions.filter((s) => s.price).length,
    unused: { count: unused.length, perYear: unused.reduce((sum, s) => sum + s.perYear, 0) },
    trials: await loadTrials(c, userId, today),
  };
}

/**
 * Nudges once for every trial that ends within three days, and once for every payment of a
 * subscription that came more than five weeks after the user marked it as cancelled.
 */
export async function trackSubscriptions(c: Client, userId: string, today: Day): Promise<number> {
  let nudges = 0;
  const ending = (await loadTrials(c, userId, today)).filter((x) => x.daysLeft >= 0 && x.daysLeft <= 3);
  if (ending.length) {
    await ensureRule(c, userId, 'trial_ending', TRIAL_RULE);
    nudges += await evaluateRules(
      c,
      userId,
      today,
      'trial_ending',
      ending.map((x) => ({
        id: x.id,
        name: x.name,
        amount: x.amount,
        date: x.endsOn,
        key: `trial-${x.id}`,
        vars: {
          when: x.daysLeft === 0 ? t('today') : x.daysLeft === 1 ? t('tomorrow') : t('in {n} days', { n: x.daysLeft }),
          price:
            x.cadence === 'yearly'
              ? t('{amount} a year', { amount: money(x.amount) })
              : t('{amount} a month, {year} a year', { amount: money(x.amount), year: money(x.perYear) }),
        },
      })),
    );
  }
  const late = (await loadSubscriptions(c, userId, today)).filter(
    (s) => s.paidAfterCancel && s.paidAfterCancel.date >= addDays(today, -10),
  );
  if (late.length) {
    await ensureRule(c, userId, 'cancelled_still_paid', STILL_PAID_RULE);
    nudges += await evaluateRules(
      c,
      userId,
      today,
      'cancelled_still_paid',
      late.map((s) => ({
        id: s.id,
        name: s.name,
        amount: s.paidAfterCancel!.amount,
        date: s.paidAfterCancel!.date,
        key: `still-paid-${s.id}-${s.paidAfterCancel!.date}`,
        vars: { cancelled: shortDay(s.cancelledOn!) },
      })),
    );
  }
  return nudges;
}

/** Nudges once for every subscription whose latest payment, in the last ten days, was a price rise. */
export async function trackPrices(c: Client, userId: string, today: Day): Promise<number> {
  const risen = (await loadSubscriptions(c, userId)).filter((s) => s.price && s.price.date >= addDays(today, -10));
  if (!risen.length) return 0;
  await ensureRule(c, userId, 'price_increased', PRICE_RULE);
  return evaluateRules(
    c,
    userId,
    today,
    'price_increased',
    risen.map((s) => ({
      id: s.id,
      name: s.name,
      amount: s.price!.to,
      date: s.price!.date,
      vars: {
        old: money(s.price!.from),
        increase: money(s.price!.to - s.price!.from),
        per_year: money((s.price!.to - s.price!.from) * (PER_YEAR[s.cadence] ?? 12)),
        percent: `${s.price!.pct}%`,
      },
    })),
  );
}

const shortDay = (d: Day) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });

const windfallShare = async (c: Pick<Client, 'query'>, userId: string) =>
  Number(
    (await c.query(`SELECT windfall_share AS s FROM budget_settings WHERE user_id = $1`, [userId])).rows[0]?.s ?? 50,
  );

/** Nudges once for every incoming amount of the last three days that is a windfall. */
export async function trackWindfall(c: Client, userId: string, today: Day): Promise<number> {
  const main = Number(
    (
      await c.query(
        `SELECT coalesce(max(amount_expected), 0)::float8 AS v FROM recurring_series WHERE user_id = $1 AND direction = 'in' AND status = 'active'`,
        [userId],
      )
    ).rows[0].v,
  );
  const rows = (
    await c.query(
      `SELECT t.id, t.amount::float8 AS amount, t.booking_date AS date, coalesce(nullif(m.display_name, 'Unknown'), t.counterparty_name) AS name
     FROM transaction t JOIN category k ON k.id = t.category_id LEFT JOIN merchant m ON m.id = t.merchant_id
     WHERE t.user_id = $1 AND t.status = 'booked' AND t.amount > 0 AND t.booking_date >= $2 AND t.recurring_series_id IS NULL AND NOT t.is_internal_transfer AND k.kind <> 'transfer'`,
      [userId, addDays(today, -3)],
    )
  ).rows.filter((r) => isWindfall(r.amount, main));
  if (!rows.length) return 0;
  await ensureRule(c, userId, 'windfall_received', WINDFALL_RULE);
  const share = await windfallShare(c, userId);
  return evaluateRules(
    c,
    userId,
    today,
    'windfall_received',
    rows.map((r) => ({
      id: r.id,
      name: r.name ?? t('someone'),
      amount: r.amount,
      date: r.date,
      vars: { share: `${share}%`, part: money(Math.round((r.amount * share) / 100)) },
    })),
  );
}

/** The latest windfall of the last seven days that was nudged about and not answered yet. */
export async function windfallOffer(c: Pick<Client, 'query'>, userId: string) {
  const r = (
    await c.query(
      `SELECT n.subject_ref AS "txId", n.title, n.body, v.message AS message, r.id AS "ruleId", r.name AS rule, t.amount::float8 AS amount, t.booking_date AS date,
            coalesce(nullif(m.display_name, 'Unknown'), t.counterparty_name) AS name
     FROM nudge n JOIN nudge_rule r ON r.id = n.rule_id AND r.status = 'active'
     JOIN nudge_rule_version v ON v.rule_id = r.id AND v.version = r.active_version AND v.trigger_event = 'windfall_received'
     JOIN transaction t ON t.id = n.subject_ref AND t.user_id = n.user_id LEFT JOIN merchant m ON m.id = t.merchant_id
     WHERE n.user_id = $1 AND n.created_at > now() - interval '7 days'
       AND NOT EXISTS (SELECT 1 FROM measure_action a WHERE a.user_id = n.user_id AND a.key = 'windfall' AND a.period = n.subject_ref::text)
     ORDER BY n.created_at DESC LIMIT 1`,
      [userId],
    )
  ).rows[0];
  if (!r) return null;
  const share = await windfallShare(c, userId);
  const move = Math.round((r.amount * share) / 100);
  // The nudge was written with the share of that moment; the offer follows the share as it is now.
  r.name ??= t('someone');
  const vars: Record<string, string> = {
    name: r.name,
    amount: money(r.amount),
    share: `${share}%`,
    part: money(move),
    date: new Date(`${r.date}T00:00:00Z`).toLocaleDateString(locale(), {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }),
  };
  const now = (text: unknown, sent: string) =>
    typeof text === 'string' && [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].every((m) => m[1] in vars)
      ? render(text, vars).trim()
      : sent;
  const { message, ...rest } = r;
  // In the reader's language, as the nudge itself was written.
  const words = message?.en ? wording(message) : null;
  return { ...rest, title: now(words?.title, r.title), body: now(words?.body, r.body), share, move } as {
    txId: string;
    title: string;
    body: string;
    ruleId: string;
    rule: string;
    amount: number;
    date: Day;
    name: string;
    share: number;
    move: number;
  };
}
