/**
 * The shared view: two users show each other the accounts they choose, for a household or a flat.
 *
 * Everything a user has belongs to that user. This is the one place where another user reads some
 * of it, and only because the owner said so: one user invites the other by sign-in name, the other
 * accepts, and each chooses which of their own accounts to show. The view then gives both the same
 * picture of those accounts together: what is in them, what went out per category and who paid
 * it, and the bills that are coming. Single payments are not shown, only totals. Either of the two
 * can stop it at any moment, and with that the other sees nothing any more.
 *
 * A joint account is held by both (each has it under the same account number): when both show it,
 * it counts once, and what went out of it was paid by the two together.
 */
import { addDays, addMonths, type Day } from './dates.js';
import type { Client } from './db.js';
import { t } from './i18n.js';
import { givenName, SERIES_NAME } from './recurring.js';
import { categoryById, categoryByPath, categoryIcon, categoryName } from './reference.js';

type Db = Pick<Client, 'query'>;

export class ShareError extends Error {
  constructor(
    message: string,
    public status = 400,
    public field?: string,
  ) {
    super(message);
  }
}

const ACCOUNT_NAME = `coalesce(nullif(a.brand_name, '') || ' · ', '') || a.name`;

interface LinkRow {
  id: string;
  from_user: string;
  to_user: string;
  status: 'invited' | 'active';
  other: string;
}
/** The link when the user is one of its two, with the name of the other. */
async function linkOf(c: Db, userId: string, id: string): Promise<LinkRow | null> {
  return (
    (
      await c.query(
        `SELECT l.id, l.from_user, l.to_user, l.status, coalesce(o.display_name, o.login, '') AS other
           FROM share_link l JOIN app_user o ON o.id = CASE WHEN l.from_user = $1 THEN l.to_user ELSE l.from_user END
          WHERE l.id = $2 AND $1 IN (l.from_user, l.to_user)`,
        [userId, id],
      )
    ).rows[0] ?? null
  );
}

/** The user's links and invitations, and the accounts they can show. */
export async function shares(c: Db, userId: string) {
  const links = (
    await c.query(
      `SELECT l.id, l.status, l.from_user = $1 AS "invitedByMe", coalesce(o.display_name, o.login, '') AS "with",
              coalesce((SELECT array_agg(s.account_id ORDER BY s.account_id) FROM share_account s WHERE s.link_id = l.id AND s.user_id = $1), '{}') AS "myAccounts",
              (SELECT count(*)::int FROM share_account s WHERE s.link_id = l.id AND s.user_id <> $1) AS "theirAccounts"
         FROM share_link l JOIN app_user o ON o.id = CASE WHEN l.from_user = $1 THEN l.to_user ELSE l.from_user END
        WHERE $1 IN (l.from_user, l.to_user) ORDER BY l.created_at`,
      [userId],
    )
  ).rows as {
    id: string;
    status: 'invited' | 'active';
    invitedByMe: boolean;
    with: string;
    myAccounts: string[];
    theirAccounts: number;
  }[];
  const accounts = (
    await c.query(
      `SELECT a.id, ${ACCOUNT_NAME} AS name, a.type FROM account a WHERE a.user_id = $1 AND a.status = 'active' ORDER BY a.type, a.name`,
      [userId],
    )
  ).rows as { id: string; name: string; type: string }[];
  return { links, accounts };
}

/** Only accounts of the user's own, active ones; anything else is refused. */
async function ownAccounts(c: Db, userId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const { rowCount } = await c.query(
    `SELECT 1 FROM account WHERE user_id = $1 AND status = 'active' AND id = ANY($2::uuid[])`,
    [userId, unique],
  );
  if (rowCount !== unique.length) throw new ShareError(t('Choose from your own accounts'), 400, 'accountIds');
  return unique;
}
/** `mine`: the accounts as `ownAccounts` checked them. */
async function setAccounts(c: Db, userId: string, linkId: string, mine: string[]) {
  await c.query(`DELETE FROM share_account WHERE link_id = $1 AND user_id = $2`, [linkId, userId]);
  for (const id of mine)
    await c.query(`INSERT INTO share_account (link_id, user_id, account_id) VALUES ($1, $2, $3)`, [linkId, userId, id]);
}

/** Asks another user, by the name they sign in with, to share accounts; the accounts the user shows can be chosen at once. */
export async function invite(c: Db, userId: string, name: string, accountIds: string[]) {
  const wanted = name.trim().toLowerCase();
  const found = (
    await c.query(
      `SELECT id FROM app_user WHERE status = 'active' AND (lower(login) = $1 OR (login IS NULL AND lower(display_name) = $1))`,
      [wanted],
    )
  ).rows;
  if (found.length !== 1) throw new ShareError(t('No one here signs in with that name'), 404, 'name');
  const other = found[0].id as string;
  if (other === userId) throw new ShareError(t('That is you: fill in the name of someone else'), 400, 'name');
  // Checked before anything is kept: a refusal leaves no invitation behind.
  const mine = await ownAccounts(c, userId, accountIds);
  const made = (
    await c.query(`INSERT INTO share_link (from_user, to_user) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id`, [
      userId,
      other,
    ])
  ).rows[0];
  if (!made) throw new ShareError(t('You already share with this person, or one of you has asked'), 409, 'name');
  await setAccounts(c, userId, made.id, mine);
  return made.id as string;
}

/** The one who was asked says yes, and chooses the accounts to show. False when there is no such invitation. */
export async function accept(c: Db, userId: string, id: string, accountIds: string[]) {
  const link = await linkOf(c, userId, id);
  if (!link || link.to_user !== userId || link.status !== 'invited') return false;
  await setAccounts(c, userId, id, await ownAccounts(c, userId, accountIds));
  await c.query(`UPDATE share_link SET status = 'active', accepted_at = now() WHERE id = $1`, [id]);
  return true;
}

/** Either of the two chooses again which of their own accounts to show. */
export async function chooseAccounts(c: Db, userId: string, id: string, accountIds: string[]) {
  if (!(await linkOf(c, userId, id))) return false;
  await setAccounts(c, userId, id, await ownAccounts(c, userId, accountIds));
  return true;
}

/** Stops sharing, declines an invitation or takes one back: either of the two, at any moment. */
export const stop = async (c: Db, userId: string, id: string) =>
  !!(await c.query(`DELETE FROM share_link WHERE id = $2 AND $1 IN (from_user, to_user)`, [userId, id])).rowCount;

export type Owner = 'me' | 'them' | 'both';
export interface SharedAccount {
  /** The account as the one who looks holds it, or as the other does when it is only theirs. */
  id: string;
  userId: string;
  ref: string;
  name: string;
  type: string;
  balance: number | null;
  owner: Owner;
}
/**
 * Pure: the accounts the two show, each once. An account both hold (the same account number) and
 * both show is one account of the two together, counted from the copy of the one who looks.
 */
export function together(
  rows: { id: string; userId: string; ref: string; name: string; type: string; balance: number | null }[],
  me: string,
): SharedAccount[] {
  const norm = (ref: string) => ref.replace(/\s/g, '').toUpperCase();
  const byRef = new Map<string, typeof rows>();
  for (const r of rows) byRef.set(norm(r.ref), [...(byRef.get(norm(r.ref)) ?? []), r]);
  return [...byRef.values()]
    .map((copies): SharedAccount => {
      const mine = copies.find((x) => x.userId === me);
      const both = copies.length > 1;
      return { ...(mine ?? copies[0]), owner: both ? 'both' : mine ? 'me' : 'them' };
    })
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
}

const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** The shared view of one month, for one of the two. Null when the user is not in it or it is not accepted yet. */
export async function sharedView(c: Db, userId: string, id: string, month: Day, today: Day) {
  const link = await linkOf(c, userId, id);
  if (!link || link.status !== 'active') return null;
  const accounts = together(
    (
      await c.query(
        `SELECT a.id, a.user_id AS "userId", a.external_ref AS ref, ${ACCOUNT_NAME} AS name, a.type, a.balance::float8 AS balance
           FROM share_account s JOIN account a ON a.id = s.account_id AND a.user_id = s.user_id AND a.status = 'active'
          WHERE s.link_id = $1`,
        [id],
      )
    ).rows,
    userId,
  );
  const ids = accounts.map((a) => a.id);
  const ownerOf = new Map(accounts.map((a) => [a.id, a.owner]));
  const until = addDays(addMonths(month, 1), -1);

  const spent = (
    await c.query(
      `SELECT t.account_id AS "accountId", subpath(k.path, 0, 1)::text AS top, sum(-t.amount)::float8 AS amount
         FROM transaction t JOIN category k ON k.id = t.category_id
        WHERE t.account_id = ANY($1::uuid[]) AND t.status = 'booked' AND t.amount < 0 AND NOT t.is_internal_transfer
          AND k.kind = 'expense' AND t.booking_date BETWEEN $2 AND $3
        GROUP BY 1, 2`,
      [ids, month, until],
    )
  ).rows as { accountId: string; top: string; amount: number }[];
  const paid = { me: 0, them: 0, both: 0 };
  const byCategory = new Map<string, { me: number; them: number; both: number }>();
  for (const r of spent) {
    const owner = ownerOf.get(r.accountId)!;
    paid[owner] += r.amount;
    const line = byCategory.get(r.top) ?? { me: 0, them: 0, both: 0 };
    line[owner] += r.amount;
    byCategory.set(r.top, line);
  }
  const total = paid.me + paid.them + paid.both;
  const spending = [...byCategory.entries()]
    .map(([path, by]) => {
      const k = categoryByPath(path);
      return {
        categoryId: k?.id ?? null,
        name: k ? categoryName(k) : path,
        icon: k ? categoryIcon(k.id) : '',
        amount: by.me + by.them + by.both,
        ...by,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const upcoming = (
    await c.query(
      `SELECT f.expected_date AS date, -f.amount_expected::float8 AS amount, f.account_id AS "accountId", f.category_id AS "categoryId",
              CASE WHEN s.id IS NULL OR f.commitment_id IS NOT NULL THEN coalesce(f.label, 'Planned') ELSE ${SERIES_NAME} END AS name
         FROM forecast_item f LEFT JOIN recurring_series s ON s.id = f.recurring_series_id LEFT JOIN merchant m ON m.id = s.merchant_id
        WHERE f.account_id = ANY($1::uuid[]) AND f.amount_expected < 0 AND f.matched_transaction_id IS NULL
          AND f.expected_date BETWEEN $2 AND $3 AND coalesce(s.type, '') <> 'transfer'
        ORDER BY f.expected_date, f.amount_expected LIMIT 40`,
      [ids, today, addDays(today, 31)],
    )
  ).rows.map((r) => ({
    date: r.date as Day,
    name: givenName(r.name as string),
    amount: r.amount as number,
    icon: r.categoryId && categoryById(r.categoryId) ? categoryIcon(r.categoryId) : '',
    owner: ownerOf.get(r.accountId)!,
  }));

  return {
    id,
    with: link.other,
    month,
    accounts: accounts.map((a) => ({ name: a.name, type: a.type, balance: a.balance ?? 0, owner: a.owner })),
    balance: accounts.reduce((sum, a) => sum + (a.balance ?? 0), 0),
    spent: total,
    paid: {
      ...paid,
      // Of what the two paid from accounts of their own: the part of the one who looks.
      myShare: paid.me + paid.them > 0 ? share(paid.me, paid.me + paid.them) : null,
    },
    spending,
    upcoming,
    upcomingTotal: upcoming.reduce((sum, u) => sum + u.amount, 0),
  };
}
