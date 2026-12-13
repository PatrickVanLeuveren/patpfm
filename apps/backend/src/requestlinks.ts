import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { diffDays, today, type Day } from './dates.js';
import { linkToken, readLinkToken, readSession } from './auth.js';
import { recompute } from './budget.js';
import { checkIban, formatIban } from './payments.js';
import { ensureRule } from './subscriptions.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { EXPECTED_FOR_DAYS, SECOND_REMINDER_DAYS } from './shares.js';

/**
 * Payment requests as a link (option B in docs/designs/payment-requests.md). The asker adds a link to
 * the reminder they send themselves. Anyone with the link sees a plain page with the amount, the
 * account and what it was for: no promotion, and opening it tells the asker nothing. Someone who uses
 * the app can add it to their own app: then their own outlook counts with it, their own nudges remind
 * them, and Pay fills in the payment. Only that, and only by their own choice; they can mute the asker.
 */

const COOKIE = 'pfm_session';
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const money = (cents: number) => eur.format(cents / 100);
const longDay = (d: Day) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const WHAT = `coalesce(p.note, nullif(m.display_name, 'Unknown'), initcap(x.counterparty_name), x.description)`;

/** The link of a request, for the asker. */
export const linkUrl = (base: string, id: string) => `${base}/r/${linkToken(id)}`;
const baseOf = (req: FastifyRequest) => `${req.protocol}://${req.host}`;

/** The request behind a link, as the person asked sees it. */
async function requestOf(c: Pick<Client, 'query'>, linkId: string) {
  return (await c.query(
    `SELECT l.id, l.user_id AS "fromUser", l.from_name AS "fromName", l.status AS "linkStatus", p.status AS "shareStatus", p.amount::float8 AS amount,
            p.expected_on AS "dueOn", x.booking_date AS "paidOn", ${WHAT} AS what, a.external_ref AS iban
     FROM request_link l JOIN payment_share p ON p.id = l.share_id JOIN transaction x ON x.id = p.transaction_id AND x.user_id = p.user_id
     JOIN account a ON a.id = x.account_id LEFT JOIN merchant m ON m.id = x.merchant_id WHERE l.id = $1`, [linkId])).rows[0] as
    { id: string; fromUser: string; fromName: string; linkStatus: string; shareStatus: string; amount: number; dueOn: Day; paidOn: Day; what: string; iban: string } | undefined;
}
const isOpen = (r: { linkStatus: string; shareStatus: string }) => r.linkStatus === 'open' && r.shareStatus === 'open';

/** The signed-in user on a public page, if any. */
async function visitor(req: FastifyRequest): Promise<string | null> {
  const id = readSession(req.cookies[COOKIE]);
  return id && (await pool.query(`SELECT 1 FROM app_user WHERE id = $1 AND status = 'active'`, [id])).rowCount ? id : null;
}

// ---------------------------------------------------------------- the person asked: in their own app

/** Open requests in the outlook as payments to make: on their date, or today once that passed, until two weeks after it. */
export async function applyIncoming(c: Client, userId: string, t: Day) {
  await c.query(`DELETE FROM forecast_item WHERE user_id = $1 AND source = 'request_in'`, [userId]);
  await c.query(
    `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source, certainty, status, label, request_id)
     SELECT r.user_id, (SELECT id FROM account WHERE user_id = r.user_id AND type = 'current' ORDER BY created_at LIMIT 1), greatest(r.due_on, $2::date),
            -r.amount, -r.amount, -r.amount, 'EUR', 'request_in', 0.8, 'expected', 'Pay back ' || r.from_name, r.id
     FROM incoming_request r ${OPEN_JOIN}
     WHERE r.user_id = $1 AND r.status = 'open' AND r.due_on >= $2::date - $3::int AND ${STILL_ASKED}
       AND EXISTS (SELECT 1 FROM account WHERE user_id = r.user_id AND type = 'current')`, [userId, t, EXPECTED_FOR_DAYS]);
}
/** A request is still asked while its link is open and the share is not settled by the asker. */
const OPEN_JOIN = `LEFT JOIN request_link l ON l.id = r.link_id LEFT JOIN payment_share p ON p.id = l.share_id`;
const STILL_ASKED = `l.status = 'open' AND p.status = 'open'`;

/** Recognises the payment: an outgoing payment of exactly the amount to the account on the request, after it was added. */
export async function matchIncoming(c: Client, userId: string) {
  const r = await c.query(
    `UPDATE incoming_request r SET status = 'paid', paid_transaction_id = t.id, paid_on = t.booking_date, updated_at = now()
     FROM transaction t WHERE r.user_id = $1 AND r.status = 'open' AND t.user_id = $1 AND t.status = 'booked' AND t.amount = -r.amount
       AND replace(upper(t.counterparty_account), ' ', '') = r.iban AND t.created_at >= r.created_at
       AND NOT EXISTS (SELECT 1 FROM incoming_request o WHERE o.user_id = $1 AND o.paid_transaction_id = t.id)`, [userId]);
  return r.rowCount ?? 0;
}

export const REQUEST_DUE_RULE: RuleInput = {
  name: 'A payment someone asked of you', trigger: { type: 'event', event: 'payment_request_asked' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: 'Pay back {{name}}? 🔔', body: '{{amount}} for {{what}} {{when}}. Pay → Asked of you fills in the payment for you.' },
};

/** Two reminders, from the person's own app: on the day asked and a week later. None for a muted asker. */
export async function remindIncoming(c: Client, userId: string, t: Day) {
  const rows = (await c.query(
    `SELECT r.id, r.from_name AS name, r.amount::float8 AS amount, r.due_on, r.what FROM incoming_request r ${OPEN_JOIN}
     WHERE r.user_id = $1 AND r.status = 'open' AND ${STILL_ASKED} AND r.due_on <= $2 AND r.due_on >= $2::date - $3::int
       AND NOT EXISTS (SELECT 1 FROM request_mute u WHERE u.user_id = $1 AND u.from_user = r.from_user)`, [userId, t, SECOND_REMINDER_DAYS * 2])).rows;
  const subjects = [];
  for (const r of rows) {
    const late = diffDays(t, r.due_on);
    const stage = late < SECOND_REMINDER_DAYS ? 'r1' : 'r2';
    subjects.push({ id: r.id, name: r.name, amount: r.amount, date: r.due_on as Day, key: stage,
      vars: { what: r.what, when: late === 0 ? 'is due today' : `was due ${late === 1 ? 'yesterday' : `${late} days ago`}` } });
  }
  if (!subjects.length) return 0;
  await ensureRule(c, userId, 'payment_request_asked', REQUEST_DUE_RULE);
  return evaluateRules(c, userId, t, 'payment_request_asked', subjects);
}

/** The recompute step for requests to you: recognise the payment, then put what is still open in the outlook. */
export async function refreshIncoming(c: Client, userId: string, t: Day, historical: boolean) {
  await matchIncoming(c, userId);
  await applyIncoming(c, userId, t);
  if (!historical) { await remindIncoming(c, userId, t); await followAskers(c, userId, t); }
}

/**
 * The asker withdrew, settled, changed or opened a request again: the outlook of whoever added it
 * follows at once, not only at their next update. Runs in the asker's update; a chain of people asking
 * each other stops at anyone already being updated.
 */
const updating = new Set<string>();
export async function followAskers(c: Client, userId: string, t: Day) {
  const others = (await c.query(
    `SELECT DISTINCT r.user_id FROM incoming_request r ${OPEN_JOIN}
     WHERE r.from_user = $1 AND r.user_id <> $1 AND r.status = 'open' AND (
       (EXISTS (SELECT 1 FROM forecast_item f WHERE f.request_id = r.id) AND NOT coalesce(${STILL_ASKED}, false))
       OR (NOT EXISTS (SELECT 1 FROM forecast_item f WHERE f.request_id = r.id) AND coalesce(${STILL_ASKED}, false) AND r.due_on >= $2::date - $3::int))`,
    [userId, t, EXPECTED_FOR_DAYS])).rows.map((r) => r.user_id as string).filter((u) => !updating.has(u));
  updating.add(userId);
  try { for (const u of others) await recompute(c, u, t, { type: 'settings', detail: { requestFrom: userId } }); }
  finally { updating.delete(userId); }
  return others.length;
}

/** Why a request is closed by the asker, in words, or null while it is open. */
const closedBy = (r: { fromName: string; linkStatus: string | null; shareStatus: string | null }) =>
  r.linkStatus === null ? `${r.fromName} removed the request` : r.linkStatus === 'withdrawn' ? `${r.fromName} withdrew the request`
    : r.shareStatus === 'paid' ? `${r.fromName} marked it as paid` : r.shareStatus === 'forgiven' ? `${r.fromName} let it go` : null;

// ---------------------------------------------------------------- the public page

const PAGE_CSS = `:root{color-scheme:light dark;--bg:#f6f5fb;--card:#fff;--ink:#1d1a2e;--muted:#6b6880;--line:#e4e1ef;--accent:#6d3df5}
@media (prefers-color-scheme:dark){:root{--bg:#12111a;--card:#1c1a28;--ink:#eeeaf8;--muted:#a19cb8;--line:#2e2b3d;--accent:#9b7bff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:520px;margin:0 auto;padding:32px 18px}.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px}
h1{font-size:22px;line-height:1.3;margin:0 0 6px}p{margin:8px 0}.muted{color:var(--muted);font-size:14px}
dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:18px 0;padding:14px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
dt{color:var(--muted)}dd{margin:0;font-weight:600;overflow-wrap:anywhere}.iban{font-family:ui-monospace,Menlo,monospace;font-size:15px;white-space:nowrap;overflow-wrap:normal}
form{margin:18px 0 0}label{display:flex;gap:8px;align-items:flex-start;font-size:14px;margin:0 0 12px}
button{font:inherit;font-weight:600;border:0;border-radius:99px;padding:10px 18px;background:var(--accent);color:#fff;cursor:pointer;min-height:44px}
a{color:var(--accent)}.done{border-left:4px solid var(--accent);padding-left:12px}`;

function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body><main><div class="card">${body}</div></main></body></html>`;
}
function send(reply: FastifyReply, code: number, html: string) {
  return reply.code(code).headers({
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  }).send(html);
}
const NOT_WORKING = () => page('Payment request', `<h1>This link does not work</h1><p>It may be incomplete. Ask the person who sent it for the link again.</p>`);
const CLOSED = () => page('Payment request', `<h1>This request is no longer open</h1><p>It was paid, withdrawn or let go. Nothing more to do.</p>`);

/** What the person asked sees: the request, and for someone who uses the app the choice to add it. */
async function requestPage(req: FastifyRequest, reply: FastifyReply, notice?: string) {
  const { token } = req.params as { token: string };
  const id = readLinkToken(token);
  const r = id ? await requestOf(pool, id) : undefined;
  if (!r) return send(reply, 404, NOT_WORKING());
  if (!isOpen(r)) return send(reply, 410, CLOSED());
  const me = await visitor(req);
  const desc = `Share of ${r.what}`;
  let action = '';
  if (me === r.fromUser) action = `<p class="muted">This is your own request. Send the link to the person you asked; they see this page without your notes or anything else from your app.</p>`;
  else if (me) {
    const had = (await pool.query(`SELECT id FROM incoming_request WHERE user_id = $1 AND link_id = $2`, [me, r.id])).rows[0];
    const muted = (await pool.query(`SELECT 1 FROM request_mute WHERE user_id = $1 AND from_user = $2`, [me, r.fromUser])).rowCount;
    action = had ? `<p class="done">It is in your app, under Pay → Asked of you. <a href="/#pay">Open it</a></p>`
      : muted ? `<p class="muted">You muted requests from ${esc(r.fromName)}, so adding it is not offered. You can unmute them under Pay → Asked of you.</p>`
        : `<form method="post" action="/r/${esc(token)}/add"><label><input type="checkbox" name="tell" value="1"> Let ${esc(r.fromName)} see that it is in my app</label>
<button type="submit">Add to my app</button><p class="muted">Your outlook then counts with it, you get a reminder on the day, and Pay fills in the payment. Nothing else about you is shared.</p></form>`;
  } else action = `<p class="muted">Do you use this app yourself? <a href="/?r=${esc(token)}">Sign in</a> to add it to yours, with a reminder.</p>`;
  return send(reply, 200, page(`${r.fromName} asks you to pay back ${money(r.amount)}`, `${notice ? `<p class="done">${esc(notice)}</p>` : ''}
<h1>${esc(r.fromName)} asks you to pay back ${esc(money(r.amount))}</h1>
<p>Your share of ${esc(r.what)}, paid on ${esc(longDay(r.paidOn))}. ${r.dueOn >= today() ? `By ${esc(longDay(r.dueOn))}, please.` : `It was due on ${esc(longDay(r.dueOn))}.`}</p>
<dl><dt>Amount</dt><dd>${esc(money(r.amount))}</dd><dt>To</dt><dd>${esc(r.fromName)}</dd><dt>Account</dt><dd class="iban">${esc(formatIban(r.iban))}</dd><dt>Description</dt><dd>${esc(desc)}</dd></dl>
<p class="muted">Pay from your own bank app. This page takes no payments, and opening it tells ${esc(r.fromName)} nothing.</p>${action}`));
}

/** Adds a request to the signed-in user's own app: only on their own action. */
async function addRequest(req: FastifyRequest, reply: FastifyReply) {
  const { token } = req.params as { token: string };
  // A form from this site only: the session cookie is SameSite=Lax, and the origin must be ours.
  const origin = req.headers.origin;
  if (origin && origin !== baseOf(req)) return send(reply, 403, page('Payment request', '<h1>Not allowed</h1>'));
  const id = readLinkToken(token);
  const r = id ? await requestOf(pool, id) : undefined;
  if (!r) return send(reply, 404, NOT_WORKING());
  if (!isOpen(r)) return send(reply, 410, CLOSED());
  const me = await visitor(req);
  if (!me) return reply.redirect(`/?r=${token}`, 303);
  if (me === r.fromUser) return requestPage(req, reply, 'This is your own request: it is not added to your app.');
  if ((await pool.query(`SELECT 1 FROM request_mute WHERE user_id = $1 AND from_user = $2`, [me, r.fromUser])).rowCount) return requestPage(req, reply);
  const tell = ((req.body ?? {}) as Record<string, string>).tell === '1';
  await tx(async (c) => {
    await c.query(
      `INSERT INTO incoming_request (user_id, link_id, from_user, from_name, iban, amount, what, due_on, tell_sender) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (user_id, link_id) DO NOTHING`, [me, r.id, r.fromUser, r.fromName, r.iban.replace(/\s/g, '').toUpperCase(), r.amount, r.what, r.dueOn, tell]);
    await recompute(c, me, today(), { type: 'settings', detail: { requestAdded: r.id } });
  });
  return reply.redirect('/#pay', 303);
}

/** The public page and the add action: outside the signed-in API, so the person asked needs no account. */
export function requestPageRoutes(app: FastifyInstance) {
  app.register(async (pub) => {
    pub.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 1024 }, (_req, body, done) =>
      done(null, Object.fromEntries(new URLSearchParams(body as string))));
    pub.get('/r/:token', requestPage);
    pub.post('/r/:token/add', addRequest);
  });
}

// ---------------------------------------------------------------- the signed-in API

export async function linkOf(c: Pick<Client, 'query'>, base: string, shareId: string) {
  const l = (await c.query(
    `SELECT l.id, l.from_name AS "fromName", l.status, l.created_at AS "createdAt",
            (SELECT min(r.created_at) FROM incoming_request r WHERE r.link_id = l.id AND r.tell_sender) AS "addedAt"
     FROM request_link l WHERE l.share_id = $1`, [shareId])).rows[0];
  return l ? { ...l, url: l.status === 'open' ? linkUrl(base, l.id) : null } : null;
}

export function requestLinkRoutes(api: FastifyInstance) {
  /** Makes the link for a share (or opens a withdrawn one again). The same link every time. */
  api.post('/api/payment-requests/:id/link', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { fromName?: unknown };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown payment request' });
    const fromName = typeof b.fromName === 'string' ? b.fromName.trim().replace(/\s+/g, ' ') : '';
    if (fromName.length < 1 || fromName.length > 60) return reply.code(400).send({ error: 'Your name on the request must be 1 to 60 characters', field: 'fromName' });
    const s = (await pool.query(
      `SELECT p.id, p.status, a.external_ref AS iban FROM payment_share p JOIN transaction x ON x.id = p.transaction_id AND x.user_id = p.user_id JOIN account a ON a.id = x.account_id
       WHERE p.user_id = $1 AND p.id = $2`, [req.userId, id])).rows[0];
    if (!s) return reply.code(404).send({ error: 'Not found' });
    if (s.status !== 'open') return reply.code(409).send({ error: 'This share is settled: there is nothing to ask' });
    if (!checkIban(s.iban).ok) return reply.code(409).send({ error: 'The account the payment came from has no account number to pay back to' });
    await tx(async (c) => {
      await c.query(
        `INSERT INTO request_link (user_id, share_id, from_name) VALUES ($1,$2,$3)
         ON CONFLICT (share_id) DO UPDATE SET from_name = EXCLUDED.from_name, status = 'open', updated_at = now()`, [req.userId, id, fromName]);
      // Opened again after a withdrawal: back in the outlook of whoever added it.
      await followAskers(c, req.userId, today());
    });
    return { link: await linkOf(pool, baseOf(req), id) };
  });

  /** Withdraws the link: the page says it is closed, and it stops in the app of whoever added it. */
  api.delete('/api/payment-requests/:id/link', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown payment request' });
    const n = await tx(async (c) => {
      const r = await c.query(`UPDATE request_link SET status = 'withdrawn', updated_at = now() WHERE user_id = $1 AND share_id = $2 AND status = 'open'`, [req.userId, id]);
      if (r.rowCount) await followAskers(c, req.userId, today());
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'No open link' });
  });

  /** Requests to you that you added: open ones, the ones settled in the last 60 days, and who you muted. */
  api.get('/api/incoming-requests', async (req) => {
    const t = today();
    const rows = (await pool.query(
      `SELECT r.id, r.from_name AS "fromName", r.iban, r.amount::float8 AS amount, r.what, r.due_on AS "dueOn", r.status, r.paid_on AS "paidOn",
              r.tell_sender AS "tellSender", r.created_at AS "addedAt", l.status AS "linkStatus", p.status AS "shareStatus",
              EXISTS (SELECT 1 FROM request_mute u WHERE u.user_id = r.user_id AND u.from_user = r.from_user) AS muted
       FROM incoming_request r ${OPEN_JOIN}
       WHERE r.user_id = $1 AND (r.status = 'open' OR r.updated_at > now() - interval '60 days') ORDER BY r.due_on, r.created_at`, [req.userId])).rows;
    const view = rows.map((r) => {
      const closed = r.status === 'open' ? closedBy(r) : null;
      return { id: r.id, fromName: r.fromName, iban: formatIban(r.iban), amount: r.amount, what: r.what, dueOn: r.dueOn, status: r.status, paidOn: r.paidOn,
        tellSender: r.tellSender, addedAt: r.addedAt, muted: r.muted, closed, late: r.status === 'open' && !closed ? Math.max(0, diffDays(t, r.dueOn)) : 0,
        description: `Share of ${r.what}` };
    });
    const muted = (await pool.query(`SELECT from_user AS id, from_name AS name FROM request_mute WHERE user_id = $1 ORDER BY created_at`, [req.userId])).rows;
    return { today: t, open: view.filter((r) => r.status === 'open' && !r.closed), done: view.filter((r) => r.status !== 'open' || r.closed), muted };
  });

  /** One request: paid another way, not paying it (dismissed), open again, or whether the asker may see you have it. */
  api.patch('/api/incoming-requests/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { status?: unknown; tellSender?: unknown };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown request' });
    if (b.status !== undefined && !['paid', 'dismissed', 'open'].includes(b.status as string)) return reply.code(400).send({ error: 'status must be paid, dismissed or open', field: 'status' });
    if (b.tellSender !== undefined && typeof b.tellSender !== 'boolean') return reply.code(400).send({ error: 'tellSender must be true or false', field: 'tellSender' });
    if (b.status === undefined && b.tellSender === undefined) return reply.code(400).send({ error: 'Send status and/or tellSender' });
    const n = await tx(async (c) => {
      const r = await c.query(
        `UPDATE incoming_request SET status = coalesce($3, status), tell_sender = coalesce($4, tell_sender),
           paid_on = CASE WHEN $3::text = 'paid' THEN $5::date WHEN $3::text IS NULL THEN paid_on END,
           paid_transaction_id = CASE WHEN $3::text IS NULL THEN paid_transaction_id END, updated_at = now()
         WHERE user_id = $1 AND id = $2`, [req.userId, id, b.status ?? null, b.tellSender ?? null, today()]);
      if (r.rowCount && b.status) await recompute(c, req.userId, today(), { type: 'settings', detail: { request: id, status: b.status } });
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  /** Removes a request from your app altogether. */
  api.delete('/api/incoming-requests/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown request' });
    const n = await tx(async (c) => {
      const r = await c.query(`DELETE FROM incoming_request WHERE user_id = $1 AND id = $2`, [req.userId, id]);
      if (r.rowCount) await recompute(c, req.userId, today(), { type: 'settings', detail: { request: id, removed: true } });
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  /** Mutes whoever sent this request: no reminders, and their links are not offered to add. */
  api.post('/api/incoming-requests/:id/mute', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown request' });
    const r = (await pool.query(`SELECT from_user, from_name FROM incoming_request WHERE user_id = $1 AND id = $2`, [req.userId, id])).rows[0];
    if (!r) return reply.code(404).send({ error: 'Not found' });
    if (!r.from_user) return reply.code(409).send({ error: 'The person who sent it is no longer known' });
    await pool.query(`INSERT INTO request_mute (user_id, from_user, from_name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [req.userId, r.from_user, r.from_name]);
    return { ok: true };
  });

  /** Unmutes someone. */
  api.delete('/api/request-mutes/:userId', async (req, reply) => {
    const { userId } = req.params as { userId: string };
    if (!isUuid(userId)) return reply.code(400).send({ error: 'Unknown person' });
    const r = await pool.query(`DELETE FROM request_mute WHERE user_id = $1 AND from_user = $2`, [req.userId, userId]);
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'Not muted' });
  });
}

export const _test = { closedBy, esc };
