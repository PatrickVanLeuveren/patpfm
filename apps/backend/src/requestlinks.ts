import { type Client } from './db.js';
import { diffDays, type Day } from './dates.js';
import { linkToken } from './auth.js';
import type { Recompute } from './recompute-types.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { EXPECTED_FOR_DAYS, SECOND_REMINDER_DAYS } from './shares.js';
import { locale } from './language.js';
import { t } from './i18n.js';

/**
 * Payment requests as a link (option B in docs/designs/payment-requests.md). The asker adds a link to
 * the reminder they send themselves. Anyone with the link sees a plain page with the amount, the
 * account and what it was for: no promotion, and opening it tells the asker nothing. Someone who uses
 * the app can add it to their own app: then their own outlook counts with it, their own nudges remind
 * them, and Pay fills in the payment. Only that, and only by their own choice; they can mute the asker.
 */

export const COOKIE = 'pfm_session';
export const longDay = (d: Day) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const WHAT = `coalesce(p.note, nullif(m.display_name, 'Unknown'), initcap(x.counterparty_name), x.description)`;

/** The link of a request, for the asker. */
export const linkUrl = (base: string, id: string) => `${base}/r/${linkToken(id)}`;
/** The request behind a link, as the person asked sees it. */
export async function requestOf(c: Pick<Client, 'query'>, linkId: string) {
  return (
    await c.query(
      `SELECT l.id, l.user_id AS "fromUser", l.from_name AS "fromName", l.status AS "linkStatus", p.status AS "shareStatus", p.amount::float8 AS amount,
            p.expected_on AS "dueOn", x.booking_date AS "paidOn", ${WHAT} AS what, a.external_ref AS iban
     FROM request_link l JOIN payment_share p ON p.id = l.share_id JOIN transaction x ON x.id = p.transaction_id AND x.user_id = p.user_id
     JOIN account a ON a.id = x.account_id LEFT JOIN merchant m ON m.id = x.merchant_id WHERE l.id = $1`,
      [linkId],
    )
  ).rows[0] as
    | {
        id: string;
        fromUser: string;
        fromName: string;
        linkStatus: string;
        shareStatus: string;
        amount: number;
        dueOn: Day;
        paidOn: Day;
        what: string;
        iban: string;
      }
    | undefined;
}
export const isOpen = (r: { linkStatus: string; shareStatus: string }) =>
  r.linkStatus === 'open' && r.shareStatus === 'open';

// ---------------------------------------------------------------- the person asked: in their own app

/** Open requests in the outlook as payments to make: on their date, or today once that passed, until two weeks after it. */
export async function applyIncoming(c: Client, userId: string, today: Day) {
  await c.query(`DELETE FROM forecast_item WHERE user_id = $1 AND source = 'request_in'`, [userId]);
  await c.query(
    `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source, certainty, status, label, request_id)
     SELECT r.user_id, (SELECT id FROM account WHERE user_id = r.user_id AND type = 'current' ORDER BY created_at LIMIT 1), greatest(r.due_on, $2::date),
            -r.amount, -r.amount, -r.amount, 'EUR', 'request_in', 0.8, 'expected', 'Pay back ' || r.from_name, r.id
     FROM incoming_request r ${OPEN_JOIN}
     WHERE r.user_id = $1 AND r.status = 'open' AND r.due_on >= $2::date - $3::int AND ${STILL_ASKED}
       AND EXISTS (SELECT 1 FROM account WHERE user_id = r.user_id AND type = 'current')`,
    [userId, today, EXPECTED_FOR_DAYS],
  );
}
/** A request is still asked while its link is open and the share is not settled by the asker. */
export const OPEN_JOIN = `LEFT JOIN request_link l ON l.id = r.link_id LEFT JOIN payment_share p ON p.id = l.share_id`;
const STILL_ASKED = `l.status = 'open' AND p.status = 'open'`;

/** Recognises the payment: an outgoing payment of exactly the amount to the account on the request, after it was added. */
export async function matchIncoming(c: Client, userId: string) {
  const r = await c.query(
    `UPDATE incoming_request r SET status = 'paid', paid_transaction_id = t.id, paid_on = t.booking_date, updated_at = now()
     FROM transaction t WHERE r.user_id = $1 AND r.status = 'open' AND t.user_id = $1 AND t.status = 'booked' AND t.amount = -r.amount
       AND replace(upper(t.counterparty_account), ' ', '') = r.iban AND t.created_at >= r.created_at
       AND NOT EXISTS (SELECT 1 FROM incoming_request o WHERE o.user_id = $1 AND o.paid_transaction_id = t.id)`,
    [userId],
  );
  return r.rowCount ?? 0;
}

export const REQUEST_DUE_RULE: RuleInput = {
  name: 'A payment someone asked of you',
  trigger: { type: 'event', event: 'payment_request_asked' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'Pay back {{name}}? 🔔',
    body: '{{amount}} for {{what}} {{when}}. Pay → Asked of you fills in the payment for you.',
  },
};

/** Two reminders, from the person's own app: on the day asked and a week later. None for a muted asker. */
export async function remindIncoming(c: Client, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT r.id, r.from_name AS name, r.amount::float8 AS amount, r.due_on, r.what, r.iban FROM incoming_request r ${OPEN_JOIN}
     WHERE r.user_id = $1 AND r.status = 'open' AND ${STILL_ASKED} AND r.due_on <= $2 AND r.due_on >= $2::date - $3::int
       AND NOT EXISTS (SELECT 1 FROM request_mute u WHERE u.user_id = $1 AND u.from_user = r.from_user)`,
      [userId, today, SECOND_REMINDER_DAYS * 2],
    )
  ).rows;
  const subjects = [];
  for (const r of rows) {
    const late = diffDays(today, r.due_on);
    const stage = late < SECOND_REMINDER_DAYS ? 'r1' : 'r2';
    subjects.push({
      id: r.id,
      name: r.name,
      amount: r.amount,
      date: r.due_on as Day,
      key: stage,
      vars: {
        what: r.what,
        when:
          late === 0 ? t('is due today') : late === 1 ? t('was due yesterday') : t('was due {n} days ago', { n: late }),
      },
      // The same payment Pay → Asked of you fills in: to the asker, of the amount asked.
      actions: [
        {
          label: t('Pay it'),
          screen: 'pay' as const,
          payment: {
            iban: r.iban,
            name: r.name,
            amount: r.amount,
            description: t('Share of {what}', { what: r.what }),
          },
        },
      ],
    });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'payment_request_asked', REQUEST_DUE_RULE);
  return evaluateRules(c, userId, today, 'payment_request_asked', subjects);
}

/** The recompute step for requests to you: recognise the payment, then put what is still open in the outlook. */
export async function refreshIncoming(
  c: Client,
  userId: string,
  today: Day,
  historical: boolean,
  recompute: Recompute,
) {
  await matchIncoming(c, userId);
  await applyIncoming(c, userId, today);
  if (!historical) {
    await remindIncoming(c, userId, today);
    await followAskers(c, userId, today, recompute);
  }
}

/**
 * The asker withdrew, settled, changed or opened a request again: the outlook of whoever added it
 * follows at once, not only at their next update. Runs in the asker's update; a chain of people asking
 * each other stops at anyone already being updated.
 */
const updating = new Set<string>();
export async function followAskers(c: Client, userId: string, today: Day, recompute: Recompute) {
  const others = (
    await c.query(
      `SELECT DISTINCT r.user_id FROM incoming_request r ${OPEN_JOIN}
     WHERE r.from_user = $1 AND r.user_id <> $1 AND r.status = 'open' AND (
       (EXISTS (SELECT 1 FROM forecast_item f WHERE f.request_id = r.id) AND NOT coalesce(${STILL_ASKED}, false))
       OR (NOT EXISTS (SELECT 1 FROM forecast_item f WHERE f.request_id = r.id) AND coalesce(${STILL_ASKED}, false) AND r.due_on >= $2::date - $3::int))`,
      [userId, today, EXPECTED_FOR_DAYS],
    )
  ).rows
    .map((r) => r.user_id as string)
    .filter((u) => !updating.has(u));
  updating.add(userId);
  try {
    for (const u of others) await recompute(c, u, today, { type: 'settings', detail: { requestFrom: userId } });
  } finally {
    updating.delete(userId);
  }
  return others.length;
}

/** Why a request is closed by the asker, in words, or null while it is open. */
export const closedBy = (r: { fromName: string; linkStatus: string | null; shareStatus: string | null }) =>
  r.linkStatus === null
    ? t('{name} removed the request', { name: r.fromName })
    : r.linkStatus === 'withdrawn'
      ? t('{name} withdrew the request', { name: r.fromName })
      : r.shareStatus === 'paid'
        ? t('{name} marked it as paid', { name: r.fromName })
        : r.shareStatus === 'forgiven'
          ? t('{name} let it go', { name: r.fromName })
          : null;

// ---------------------------------------------------------------- the signed-in API

export async function linkOf(c: Pick<Client, 'query'>, base: string, shareId: string) {
  const l = (
    await c.query(
      `SELECT l.id, l.from_name AS "fromName", l.status, l.created_at AS "createdAt",
            (SELECT min(r.created_at) FROM incoming_request r WHERE r.link_id = l.id AND r.tell_sender) AS "addedAt"
     FROM request_link l WHERE l.share_id = $1`,
      [shareId],
    )
  ).rows[0];
  return l ? { ...l, url: l.status === 'open' ? linkUrl(base, l.id) : null } : null;
}

export const _test = { closedBy, esc };
