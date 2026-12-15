import type { NudgeAction } from '@patpfm/api-contract';
import { type Client } from './db.js';
import { addDays, toDate, type Day } from './dates.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { ensureRule } from './subscriptions.js';
import { requestTransfer, type TransferFollower } from './transfers.js';
import { publish } from './runlog.js';
import { money } from './values.js';
import { locale } from './language.js';
import { msg, t } from './i18n.js';

/**
 * Covering bills. When an expected payment does not fit the balance of the account it is taken
 * from, the app can ask the bank to move the missing amount from an account the user chose. The
 * app never moves money itself: it publishes a transfer request and follows the outcome. When
 * covering is not possible, the user gets a push message while there is still time to act.
 */

export const COVER_PURPOSE = 'bill_cover';
/** How many days before the payment the money is asked for; a transfer between banks takes a day or two. */
export const LEAD_DAYS = { min: 0, max: 7, default: 2 };
/** How far the preview on the screens looks. */
export const PREVIEW_DAYS = 30;

export type WhyNot = 'off' | 'no_account' | 'insufficient' | 'same_account' | 'failed';
const WHY: Record<WhyNot, string> = {
  off: msg(
    'Covering bills from another account is switched off. Switch it on, on Home or under Preferences, or move the money yourself.',
  ),
  no_account: msg(
    'No account is chosen to cover bills from. Choose one, on Home or under Preferences, or move the money yourself.',
  ),
  insufficient: msg(
    'The account that covers your bills does not hold enough either. Move money in, or ask to shift the payment.',
  ),
  same_account: msg(
    'The account that covers your bills is the one this payment is taken from. Choose another, on Home or under Preferences.',
  ),
  failed: msg('The bank did not carry out the transfer that was asked for. Move the money yourself to be on time.'),
};

export interface CoverItem {
  key: string;
  accountId: string;
  date: Day;
  amount: number;
  name: string;
}
export interface Shortfall extends CoverItem {
  short: number;
  balanceBefore: number;
  action: 'cover' | 'none';
  why?: WhyNot;
}

/**
 * Pure: walks the expected payments and incomes per account in date order and finds the payments
 * that push the balance below zero. A cover that is planned counts for the payments after it, and
 * comes off what the source account can still give.
 */
export function assessBills(o: {
  accounts: { id: string; balance: number }[];
  items: CoverItem[];
  enabled: boolean;
  source: { id: string; balance: number } | null;
}): Shortfall[] {
  const balance = new Map(o.accounts.map((a) => [a.id, a.balance]));
  let left = o.source?.balance ?? 0;
  const out: Shortfall[] = [];
  for (const it of [...o.items].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount))) {
    if (!balance.has(it.accountId)) continue;
    const before = balance.get(it.accountId)!;
    let after = before + it.amount;
    if (it.amount < 0 && after < 0) {
      // Only what this payment itself is short: an account that was already below zero is another matter.
      const short = Math.min(-after, -it.amount);
      const why: WhyNot | undefined = !o.enabled
        ? 'off'
        : !o.source
          ? 'no_account'
          : o.source.id === it.accountId
            ? 'same_account'
            : left < short
              ? 'insufficient'
              : undefined;
      out.push({ ...it, amount: -it.amount, short, balanceBefore: before, action: why ? 'none' : 'cover', why });
      if (!why) {
        left -= short;
        after += short;
      }
    }
    balance.set(it.accountId, after);
  }
  return out;
}

export const COVERED_RULE: RuleInput = {
  name: 'A bill was covered from another account',
  trigger: { type: 'event', event: 'bill_covered' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: '{{name}} is covered ✅',
    body: '{{amount}} is due on {{date}} and {{account}} would have been {{short}} short. The bank was asked to move {{short}} from {{from_account}}, so the payment can go through. Nothing else to do.',
  },
};
export const NOT_COVERED_RULE: RuleInput = {
  name: 'A bill does not fit and could not be covered',
  trigger: { type: 'event', event: 'bill_not_covered' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: '{{name}} does not fit your balance ⚠️',
    body: '{{amount}} is due on {{date}}; {{account}} will be {{short}} short. {{why}}',
  },
};

type Db = Pick<Client, 'query'>;
const longDay = (d: Day) =>
  toDate(d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export interface CoverSettings {
  enabled: boolean;
  accountId: string | null;
  leadDays: number;
}
export async function coverSettings(c: Db, userId: string): Promise<CoverSettings> {
  const r = (
    await c.query(
      `SELECT cover_bills AS enabled, cover_from_account AS "accountId", cover_lead_days AS "leadDays" FROM budget_settings WHERE user_id = $1`,
      [userId],
    )
  ).rows[0];
  return r ?? { enabled: false, accountId: null, leadDays: LEAD_DAYS.default };
}

const accountsOf = async (c: Db, userId: string) =>
  (
    await c.query(
      `SELECT id, name, type, external_ref AS ref, in_free_to_spend AS spend, coalesce(balance, 0)::float8 AS balance
     FROM account WHERE user_id = $1 AND status = 'active' ORDER BY is_main_income DESC, created_at`,
      [userId],
    )
  ).rows as { id: string; name: string; type: string; ref: string; spend: boolean; balance: number }[];

/** What is expected on the accounts money is spent from, with a key that stays the same when the forecast is rebuilt. */
async function expectedItems(c: Db, userId: string, until: Day, today: Day): Promise<CoverItem[]> {
  return (
    await c.query(
      `SELECT coalesce(f.recurring_series_id::text, f.commitment_id::text, f.label, 'item') AS key, f.account_id AS "accountId",
            greatest(f.expected_date, $3::date) AS date, f.amount_expected::float8 AS amount,
            coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), f.label) AS name
     FROM forecast_item f JOIN account a ON a.id = f.account_id AND a.in_free_to_spend AND a.status = 'active'
     LEFT JOIN recurring_series s ON s.id = f.recurring_series_id LEFT JOIN merchant m ON m.id = s.merchant_id
     WHERE f.user_id = $1 AND f.status = 'expected' AND f.expected_date <= $2 AND f.source <> 'payment_request'`,
      [userId, until, today],
    )
  ).rows.map((r) => ({ ...r, name: r.name ?? t('A payment') }));
}

/** The payments that do not fit, up to a day; with what would happen to each. Transfers already under way count as arrived. */
export async function assess(c: Db, userId: string, today: Day, until: Day) {
  const settings = await coverSettings(c, userId);
  const accounts = await accountsOf(c, userId);
  const underway = new Map<string, number>(
    (
      await c.query(
        `SELECT to_account_id AS id, sum(amount)::float8 AS amount FROM transfer_request WHERE user_id = $1 AND purpose = $2 AND status IN ('requested','accepted') GROUP BY 1`,
        [userId, COVER_PURPOSE],
      )
    ).rows.map((r) => [r.id, r.amount]),
  );
  const leaving = new Map<string, number>(
    (
      await c.query(
        `SELECT from_account_id AS id, sum(amount)::float8 AS amount FROM transfer_request WHERE user_id = $1 AND purpose = $2 AND status IN ('requested','accepted') GROUP BY 1`,
        [userId, COVER_PURPOSE],
      )
    ).rows.map((r) => [r.id, r.amount]),
  );
  const source = accounts.find((a) => a.id === settings.accountId) ?? null;
  const shortfalls = assessBills({
    accounts: accounts
      .filter((a) => a.spend)
      .map((a) => ({ id: a.id, balance: a.balance + (underway.get(a.id) ?? 0) })),
    items: await expectedItems(c, userId, until, today),
    enabled: settings.enabled,
    source: source && { id: source.id, balance: source.balance - (leaving.get(source.id) ?? 0) },
  });
  return { settings, accounts, source, shortfalls };
}

/**
 * Looks at the payments due within the lead time and acts on the ones that do not fit: asks for a
 * transfer when that is possible, sends a push message when it is not. Each payment once; one that
 * could not be covered earlier is covered after all when that has become possible.
 */
export async function checkBillCover(
  c: Client,
  userId: string,
  today: Day,
): Promise<{ covered: number; notCovered: number }> {
  const lead = (await coverSettings(c, userId)).leadDays;
  const { accounts, source, shortfalls } = await assess(c, userId, today, addDays(today, lead));
  let covered = 0,
    notCovered = 0;
  for (const s of shortfalls) {
    const seen = (
      await c.query(
        `SELECT id, outcome, reason FROM bill_cover WHERE user_id = $1 AND item_key = $2 AND due_date = $3`,
        [userId, s.key, s.date],
      )
    ).rows[0];
    // A cover the bank did not carry out is not asked for again: the user was told to move the money.
    if (seen && (seen.outcome === 'covered' || s.action === 'none' || seen.reason === 'failed')) continue;
    const account = accounts.find((a) => a.id === s.accountId)!;
    let transferId: string | null = null,
      why = s.why;
    if (s.action === 'cover') {
      const r = await requestTransfer(
        c,
        userId,
        {
          purpose: COVER_PURPOSE,
          paydayId: null,
          amount: s.short,
          description: t('Cover for {name}', { name: s.name }),
          fromId: source!.id,
          toId: s.accountId,
        },
        today,
      );
      if ('error' in r) why = 'failed';
      else transferId = r.id ?? null;
    }
    const outcome = transferId ? 'covered' : 'not_possible';
    const id = (
      await c.query(
        `INSERT INTO bill_cover (user_id, item_key, due_date, name, amount, short, account_id, from_account_id, outcome, reason, transfer_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (user_id, item_key, due_date) DO UPDATE SET outcome = EXCLUDED.outcome, reason = EXCLUDED.reason, transfer_id = EXCLUDED.transfer_id, from_account_id = EXCLUDED.from_account_id, short = EXCLUDED.short, created_at = now()
       RETURNING id`,
        [
          userId,
          s.key,
          s.date,
          s.name,
          s.amount,
          s.short,
          s.accountId,
          transferId ? source!.id : null,
          outcome,
          transferId ? null : why,
          transferId,
        ],
      )
    ).rows[0].id as string;
    // The process in Camunda starts here; it follows the transfer by its requestId.
    await publish(c, userId, 'bill_cover.checked', {
      coverId: id,
      outcome,
      reason: transferId ? null : (why ?? null),
      requestId: transferId,
      amount: s.amount,
      short: s.short,
      dueDate: s.date,
    });
    const vars = {
      amount: money(s.amount),
      short: money(s.short),
      date: longDay(s.date),
      account: account.name,
      from_account: source?.name ?? '',
      why: why ? t(WHY[why]) : '',
    };
    if (transferId) {
      await ensureRule(c, userId, 'bill_covered', COVERED_RULE);
      await evaluateRules(c, userId, today, 'bill_covered', [
        { id, name: s.name, amount: s.amount, date: s.date, vars },
      ]);
      covered++;
    } else {
      const move = moveAction(account.ref, s.short, s.name, why === 'failed' ? source?.id : undefined);
      await ensureRule(c, userId, 'bill_not_covered', NOT_COVERED_RULE);
      await evaluateRules(c, userId, today, 'bill_not_covered', [
        {
          id,
          name: s.name,
          amount: s.amount,
          date: s.date,
          key: why,
          channel: 'push',
          vars,
          // When the setting is the reason, choosing the account solves it for the next bills too.
          actions:
            why === 'off' || why === 'no_account' || why === 'same_account'
              ? [{ label: t('Choose an account'), screen: 'preferences', item: 'cover' }, move]
              : [move],
        },
      ]);
      notCovered++;
    }
  }
  return { covered, notCovered };
}

/** Moving what is short by hand: a payment into the account of the bill, filled in on Pay. */
const moveAction = (accountRef: string, short: number, name: string, fromId?: string | null): NudgeAction => ({
  label: t('Move {amount}', { amount: money(short) }),
  screen: 'pay',
  payment: {
    ...(fromId ? { from: fromId } : {}),
    iban: accountRef,
    amount: short,
    description: t('Cover for {name}', { name }),
  },
});

/** Follows transfers (see transfers.ts): a transfer to cover a bill that did not go through opens the bill again. */
export const coverFollower: TransferFollower = async (c, userId, outcome, today) => {
  if (outcome.purpose !== COVER_PURPOSE || outcome.status === 'executed') return false;
  await coverFailed(c, userId, outcome.requestId, today);
  return true;
};

/** The bank did not carry out a cover: the bill is open again, and the user hears it as a push message. */
export async function coverFailed(c: Client, userId: string, transferId: string, today: Day) {
  const r = (
    await c.query(
      `UPDATE bill_cover b SET outcome = 'not_possible', reason = 'failed' FROM account a WHERE b.transfer_id = $2 AND b.user_id = $1 AND a.id = b.account_id
     RETURNING b.id, b.name, b.amount::float8 AS amount, b.short::float8 AS short, b.due_date AS date, a.name AS account,
            a.external_ref AS account_ref, b.from_account_id`,
      [userId, transferId],
    )
  ).rows[0];
  if (!r) return;
  await ensureRule(c, userId, 'bill_not_covered', NOT_COVERED_RULE);
  await evaluateRules(c, userId, today, 'bill_not_covered', [
    {
      id: r.id,
      name: r.name,
      amount: r.amount,
      date: r.date,
      key: 'failed',
      channel: 'push',
      vars: {
        amount: money(r.amount),
        short: money(r.short),
        date: longDay(r.date),
        account: r.account,
        from_account: '',
        why: t(WHY.failed),
      },
      actions: [moveAction(r.account_ref, r.short, r.name, r.from_account_id)],
    },
  ]);
}

export async function overview(c: Db, userId: string, today: Day) {
  const { settings, accounts, source, shortfalls } = await assess(c, userId, today, addDays(today, PREVIEW_DAYS));
  const recent = (
    await c.query(
      `SELECT b.id, b.name, b.amount::float8 AS amount, b.short::float8 AS short, b.due_date AS date, b.outcome, b.reason, b.created_at AS "createdAt",
            a.name AS account, f.name AS "fromAccount", t.status AS "transferStatus"
     FROM bill_cover b JOIN account a ON a.id = b.account_id LEFT JOIN account f ON f.id = b.from_account_id LEFT JOIN transfer_request t ON t.id = b.transfer_id
     WHERE b.user_id = $1 ORDER BY b.created_at DESC LIMIT 12`,
      [userId],
    )
  ).rows.map((r) => ({ ...r, why: r.reason && WHY[r.reason as WhyNot] ? t(WHY[r.reason as WhyNot]) : null }));
  const counts = (
    await c.query(
      `SELECT count(*) FILTER (WHERE outcome = 'covered')::int AS covered, count(*) FILTER (WHERE outcome = 'not_possible')::int AS "notCovered",
            coalesce(sum(short) FILTER (WHERE outcome = 'covered'), 0)::float8 AS moved
     FROM bill_cover WHERE user_id = $1 AND created_at > now() - interval '90 days'`,
      [userId],
    )
  ).rows[0];
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
  // What was dealt with already is under "recent", with what became of it; ahead is what is still to come.
  const done = new Set(
    (
      await c.query(`SELECT item_key || '|' || due_date AS k FROM bill_cover WHERE user_id = $1 AND due_date >= $2`, [
        userId,
        today,
      ])
    ).rows.map((r) => r.k),
  );
  const open = shortfalls.filter((s) => !done.has(`${s.key}|${s.date}`));
  return {
    today,
    settings: { ...settings, account: source && { id: source.id, name: source.name, balance: source.balance } },
    leadDays: LEAD_DAYS,
    previewDays: PREVIEW_DAYS,
    // Any account can cover except the ones a user would not want emptied by accident: credit cards.
    accounts: accounts
      .filter((a) => a.type !== 'credit_card')
      .map((a) => ({ id: a.id, name: a.name, type: a.type, balance: a.balance, spend: a.spend })),
    upcoming: open.map((s) => ({
      ...s,
      account: name(s.accountId),
      actsOn: addDays(s.date, -settings.leadDays) <= today ? today : addDays(s.date, -settings.leadDays),
      whyText: s.why ? t(WHY[s.why]) : null,
    })),
    recent,
    counts,
  };
}
