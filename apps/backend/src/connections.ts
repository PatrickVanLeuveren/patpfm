/**
 * Accounts at other banks, read through PSD2: when each was last refreshed, until when the
 * permission (consent) to read it runs, refreshing and renewing.
 *
 * The connection to the other bank is emulated. A refresh records the request as an event, as it
 * would be sent to the service that talks to the banks; that service answers through the
 * transaction feed. For the made-up accounts of the demo and example data the answer is made up
 * here as well, so that a refresh shows something.
 */
import { addDays, dayIn, today, type Day } from './dates.js';
import { type Client } from './db.js';
import { type IncomingTransaction } from './ledger.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { rng } from './seed.js';
import { ensureRule } from './subscriptions.js';
import { isUuid } from './values.js';
import { t } from './i18n.js';
import { inLanguage, isLanguage } from './language.js';

/** A consent to read an account is valid for 180 days, then the user has to give it again. */
export const CONSENT_DAYS = 180;
/** From this many days before the end the app says so. */
export const WARN_DAYS = 14;
const DAY_MS = 86_400_000;

export type ConnectionState = 'ok' | 'expiring' | 'expired' | 'unknown';
export interface Connection {
  refreshedAt: string | null;
  consentExpiresAt: string | null;
  daysLeft: number | null;
  state: ConnectionState;
  emulated: boolean;
}

/** Whole days until the consent ends (0 or less: ended) and what that means. */
export function consentState(
  expiresAt: Date | string | null,
  now: Date,
): { daysLeft: number | null; state: ConnectionState } {
  if (!expiresAt) return { daysLeft: null, state: 'unknown' };
  const ms = new Date(expiresAt).getTime() - now.getTime();
  const daysLeft = Math.ceil(ms / DAY_MS);
  return { daysLeft, state: ms <= 0 ? 'expired' : daysLeft <= WARN_DAYS ? 'expiring' : 'ok' };
}

/** Accounts with made-up numbers: the demo household and the example data. */
export const isMadeUp = (ref: string) => /^NL\d\d(DEMO|SYNT)/.test(ref);

/** Columns to select next to an account's own, for `withConnection`. */
export const CONNECTION_COLUMNS = `refreshed_at AS "refreshedAt", consent_expires_at AS "consentExpiresAt"`;
/** Adds `connection` to an account row: filled for an account at another bank, null for one held here. */
export function withConnection<
  T extends { source: string; ref: string; refreshedAt?: Date | null; consentExpiresAt?: Date | null },
>(row: T, now = new Date()) {
  const { refreshedAt, consentExpiresAt, ...account } = row;
  const connection: Connection | null =
    row.source !== 'psd2'
      ? null
      : {
          refreshedAt: refreshedAt ? new Date(refreshedAt).toISOString() : null,
          consentExpiresAt: consentExpiresAt ? new Date(consentExpiresAt).toISOString() : null,
          ...consentState(consentExpiresAt ?? null, now),
          emulated: isMadeUp(row.ref),
        };
  return { ...account, connection };
}

const SHOPS: Record<string, [name: string, from: number, to: number][]> = {
  credit_card: [
    ['WEBWINKEL KADO', 12, 85],
    ['MODEHUIS LENTE', 25, 120],
    ['REST DE KADE', 35, 90],
    ['ELEKTROWERELD', 30, 260],
    ['REISBUREAU ZON', 80, 320],
  ],
  current: [
    ['SUPERMARKT PLEIN', 18, 95],
    ['BUDGET FOODS', 12, 60],
    ['TANKPUNT', 45, 80],
    ['DROGIST DE LINDE', 6, 28],
    ['BEZORGD ETEN', 16, 38],
  ],
};
/**
 * What the emulated bank reports for the days after `after` up to `until` (30 days at most):
 * a payment on about half of the days. The same account and day always give the same payment,
 * so refreshing twice adds nothing twice.
 */
export function madeUpTransactions(ref: string, type: string, after: Day, until: Day): IncomingTransaction[] {
  const shops = SHOPS[type];
  if (!shops) return [];
  const out: IncomingTransaction[] = [];
  const seed = [...ref].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7);
  for (
    let d = addDays(after, 1) < addDays(until, -29) ? addDays(until, -29) : addDays(after, 1);
    d <= until;
    d = addDays(d, 1)
  ) {
    const r = rng(seed ^ Number(d.replaceAll('-', '')));
    if (r() >= 0.5) continue;
    const [name, from, to] = shops[Math.floor(r() * shops.length)];
    out.push({
      externalId: `psd2-${ref}-${d}`,
      accountRef: ref,
      bookingDate: d,
      amount: -Math.round((from + r() * (to - from)) * 100),
      description: `${name} ${d.slice(8)}.${d.slice(5, 7)}`,
      counterpartyName: name,
    });
  }
  return out;
}

export const CONSENT_RULE: RuleInput = {
  name: 'Permission for an account at another bank runs out',
  trigger: { type: 'event', event: 'consent_expiring' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: '{{name}}: permission to read it {{when}} 🔑',
    body: 'It {{valid}} until {{date}}. Without it the balance and transactions of this account no longer come in. Renewing takes a moment: Preferences, under Accounts.',
  },
};

/**
 * The nudge subject for one consent. `key` keeps one nudge per occasion: 'soon' (within two weeks),
 * 'last' (three days before, sent by the Camunda process) and 'ended'.
 */
function consentSubject(
  r: { id: string; name: string; balance: number; expires: Date | string },
  now: Date,
  key?: 'soon' | 'last' | 'ended',
) {
  const { daysLeft, state } = consentState(r.expires, now);
  const ended = state === 'expired';
  return {
    id: r.id,
    name: r.name,
    amount: r.balance,
    date: dayIn(new Date(r.expires)),
    key: key ?? (ended ? 'ended' : 'soon'),
    vars: {
      when: ended ? t('has ended') : daysLeft === 1 ? t('ends tomorrow') : t('ends in {n} days', { n: daysLeft ?? 0 }),
      valid: ended ? t('was valid') : t('is valid'),
      days: String(Math.max(0, daysLeft ?? 0)),
    },
  };
}

const CONSENT_COLUMNS = `id, user_id AS "userId", coalesce(brand_name, name) AS name, coalesce(balance, 0)::float8 AS balance, consent_expires_at AS expires`;

/**
 * Nudges once when a consent comes within two weeks of its end, and once when it has ended. Runs
 * every day; with Camunda on, the process pfm-bank-consent sends the same nudges at the exact
 * moment (and one three days before), and the rule's dedupe keeps it to one of each.
 */
export async function trackConsents(c: Client, userId: string, day: Day): Promise<number> {
  const rows = (
    await c.query(
      `SELECT ${CONSENT_COLUMNS} FROM account
     WHERE user_id = $1 AND source = 'psd2' AND status = 'active' AND consent_expires_at < now() + make_interval(days => $2)`,
      [userId, WARN_DAYS],
    )
  ).rows;
  if (!rows.length) return 0;
  await ensureRule(c, userId, 'consent_expiring', CONSENT_RULE);
  const now = new Date();
  return evaluateRules(
    c,
    userId,
    day,
    'consent_expiring',
    rows.map((r) => consentSubject(r, now)),
  );
}

/**
 * A reminder the Camunda process asks for (worker pfm.nudge). Sent only when it still applies: the
 * account is still read and its permission still ends at `expiresAt` (not renewed meanwhile).
 */
export async function remindConsent(
  c: Client,
  accountId: string,
  expiresAt: string,
  stage: 'soon' | 'last' | 'ended',
): Promise<{ nudged: boolean; why: string }> {
  if (!isUuid(accountId)) return { nudged: false, why: 'no such account' };
  const r = (
    await c.query(`SELECT ${CONSENT_COLUMNS} FROM account WHERE id = $1 AND source = 'psd2' AND status = 'active'`, [
      accountId,
    ])
  ).rows[0];
  if (!r) return { nudged: false, why: 'the account is no longer read' };
  if (!r.expires || Math.abs(new Date(r.expires).getTime() - new Date(expiresAt).getTime()) >= 1000)
    return { nudged: false, why: 'the permission was renewed' };
  const now = new Date();
  const { daysLeft } = consentState(r.expires, now);
  // A process that started late (a consent that was already running) does not send two reminders at once.
  if (stage === 'soon' && daysLeft !== null && daysLeft <= 3)
    return { nudged: false, why: 'the last reminder follows' };
  // The process asks outside any request: the reminder is written in the language of the user it is for.
  const lang = (await c.query(`SELECT language FROM app_user WHERE id = $1`, [r.userId])).rows[0]?.language;
  const sent = await inLanguage(isLanguage(lang) ? lang : 'en', async () => {
    await ensureRule(c, r.userId, 'consent_expiring', CONSENT_RULE);
    return evaluateRules(c, r.userId, today(), 'consent_expiring', [consentSubject(r, now, stage)]);
  });
  return { nudged: sent > 0, why: sent ? 'sent' : 'sent before, or the rule is off or muted' };
}
