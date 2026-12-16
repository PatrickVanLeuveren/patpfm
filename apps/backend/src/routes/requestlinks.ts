import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { OPEN_JOIN, linkOf, followAskers, closedBy, requestOf, isOpen, longDay, esc, COOKIE } from '../requestlinks.js';
import { recompute } from '../recompute.js';
import { today, diffDays } from '../dates.js';
import { pool, tx } from '../db.js';
import { checkIban, formatIban } from '../payments.js';
import { readLinkToken, readSession } from '../auth.js';
import { isUuid, money } from '../values.js';
import { msg, t } from '../i18n.js';
import { inLanguage, language } from '../language.js';

/** The public page and the add action: outside the signed-in API, so the person asked needs no account. */
export function requestPageRoutes(app: FastifyInstance) {
  app.register(async (pub) => {
    pub.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string', bodyLimit: 1024 },
      (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(body as string))),
    );
    pub.get('/r/:token', requestPage);
    pub.post('/r/:token/add', addRequest);
  });
}
export function requestLinkRoutes(api: FastifyInstance) {
  /** Makes the link for a share (or opens a withdrawn one again). The same link every time. */
  api.post('/api/payment-requests/:id/link', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { fromName?: unknown };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown payment request' });
    const fromName = typeof b.fromName === 'string' ? b.fromName.trim().replace(/\s+/g, ' ') : '';
    if (fromName.length < 1 || fromName.length > 60)
      return reply.code(400).send({ error: 'Your name on the request must be 1 to 60 characters', field: 'fromName' });
    const s = (
      await pool.query(
        `SELECT p.id, p.status, a.external_ref AS iban FROM payment_share p JOIN transaction x ON x.id = p.transaction_id AND x.user_id = p.user_id JOIN account a ON a.id = x.account_id
       WHERE p.user_id = $1 AND p.id = $2`,
        [req.userId, id],
      )
    ).rows[0];
    if (!s) return reply.code(404).send({ error: 'Not found' });
    if (s.status !== 'open') return reply.code(409).send({ error: 'This share is settled: there is nothing to ask' });
    if (!checkIban(s.iban).ok)
      return reply.code(409).send({ error: 'The account the payment came from has no account number to pay back to' });
    await tx(async (c) => {
      await c.query(
        `INSERT INTO request_link (user_id, share_id, from_name) VALUES ($1,$2,$3)
         ON CONFLICT (share_id) DO UPDATE SET from_name = EXCLUDED.from_name, status = 'open', updated_at = now()`,
        [req.userId, id, fromName],
      );
      // Opened again after a withdrawal: back in the outlook of whoever added it.
      await followAskers(c, req.userId, today(), recompute);
    });
    return { link: await linkOf(pool, baseOf(req), id) };
  });

  /** Withdraws the link: the page says it is closed, and it stops in the app of whoever added it. */
  api.delete('/api/payment-requests/:id/link', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown payment request' });
    const n = await tx(async (c) => {
      const r = await c.query(
        `UPDATE request_link SET status = 'withdrawn', updated_at = now() WHERE user_id = $1 AND share_id = $2 AND status = 'open'`,
        [req.userId, id],
      );
      if (r.rowCount) await followAskers(c, req.userId, today(), recompute);
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'No open link' });
  });

  /** Requests to you that you added: open ones, the ones settled in the last 60 days, and who you muted. */
  api.get('/api/incoming-requests', async (req) => {
    const day = today();
    const rows = (
      await pool.query(
        `SELECT r.id, r.from_name AS "fromName", r.iban, r.amount::float8 AS amount, r.what, r.due_on AS "dueOn", r.status, r.paid_on AS "paidOn",
              r.tell_sender AS "tellSender", r.created_at AS "addedAt", l.status AS "linkStatus", p.status AS "shareStatus",
              EXISTS (SELECT 1 FROM request_mute u WHERE u.user_id = r.user_id AND u.from_user = r.from_user) AS muted
       FROM incoming_request r ${OPEN_JOIN}
       WHERE r.user_id = $1 AND (r.status = 'open' OR r.updated_at > now() - interval '60 days') ORDER BY r.due_on, r.created_at`,
        [req.userId],
      )
    ).rows;
    const view = rows.map((r) => {
      const closed = r.status === 'open' ? closedBy(r) : null;
      return {
        id: r.id,
        fromName: r.fromName,
        iban: formatIban(r.iban),
        amount: r.amount,
        what: r.what,
        dueOn: r.dueOn,
        status: r.status,
        paidOn: r.paidOn,
        tellSender: r.tellSender,
        addedAt: r.addedAt,
        muted: r.muted,
        closed,
        late: r.status === 'open' && !closed ? Math.max(0, diffDays(day, r.dueOn)) : 0,
        description: t('Share of {what}', { what: r.what }),
      };
    });
    const muted = (
      await pool.query(
        `SELECT from_user AS id, from_name AS name FROM request_mute WHERE user_id = $1 ORDER BY created_at`,
        [req.userId],
      )
    ).rows;
    return {
      today: day,
      open: view.filter((r) => r.status === 'open' && !r.closed),
      done: view.filter((r) => r.status !== 'open' || r.closed),
      muted,
    };
  });

  /** One request: paid another way, not paying it (dismissed), open again, or whether the asker may see you have it. */
  api.patch('/api/incoming-requests/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { status?: unknown; tellSender?: unknown };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown request' });
    if (b.status !== undefined && !['paid', 'dismissed', 'open'].includes(b.status as string))
      return reply.code(400).send({ error: 'status must be paid, dismissed or open', field: 'status' });
    if (b.tellSender !== undefined && typeof b.tellSender !== 'boolean')
      return reply.code(400).send({ error: 'tellSender must be true or false', field: 'tellSender' });
    if (b.status === undefined && b.tellSender === undefined)
      return reply.code(400).send({ error: 'Send status and/or tellSender' });
    const n = await tx(async (c) => {
      const r = await c.query(
        `UPDATE incoming_request SET status = coalesce($3, status), tell_sender = coalesce($4, tell_sender),
           paid_on = CASE WHEN $3::text = 'paid' THEN $5::date WHEN $3::text IS NULL THEN paid_on END,
           paid_transaction_id = CASE WHEN $3::text IS NULL THEN paid_transaction_id END, updated_at = now()
         WHERE user_id = $1 AND id = $2`,
        [req.userId, id, b.status ?? null, b.tellSender ?? null, today()],
      );
      if (r.rowCount && b.status)
        await recompute(c, req.userId, today(), { type: 'settings', detail: { request: id, status: b.status } });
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
      if (r.rowCount)
        await recompute(c, req.userId, today(), { type: 'settings', detail: { request: id, removed: true } });
      return r.rowCount;
    });
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });

  /** Mutes whoever sent this request: no reminders, and their links are not offered to add. */
  api.post('/api/incoming-requests/:id/mute', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'Unknown request' });
    const r = (
      await pool.query(`SELECT from_user, from_name FROM incoming_request WHERE user_id = $1 AND id = $2`, [
        req.userId,
        id,
      ])
    ).rows[0];
    if (!r) return reply.code(404).send({ error: 'Not found' });
    if (!r.from_user) return reply.code(409).send({ error: 'The person who sent it is no longer known' });
    await pool.query(
      `INSERT INTO request_mute (user_id, from_user, from_name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
      [req.userId, r.from_user, r.from_name],
    );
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
/**
 * The public page is outside the signed-in API, so no language is running yet: it is written in the
 * language the browser asks for.
 */
export const addRequest = (req: FastifyRequest, reply: FastifyReply) =>
  inLanguage(req.lang, () => addRequestIn(req, reply));
export const requestPage = (req: FastifyRequest, reply: FastifyReply) =>
  inLanguage(req.lang, () => requestPageIn(req, reply));

/** Adds a request to the signed-in user's own app: only on their own action. */
async function addRequestIn(req: FastifyRequest, reply: FastifyReply) {
  const { token } = req.params as { token: string };
  // A form from this site only: the session cookie is SameSite=Lax, and the origin must be ours.
  const origin = req.headers.origin;
  if (origin && origin !== baseOf(req))
    return send(reply, 403, page(t('Payment request'), `<h1>${t('Not allowed')}</h1>`));
  const id = readLinkToken(token);
  const r = id ? await requestOf(pool, id) : undefined;
  if (!r) return send(reply, 404, NOT_WORKING());
  if (!isOpen(r)) return send(reply, 410, CLOSED());
  const me = await visitor(req);
  if (!me) return reply.redirect(`/?r=${token}`, 303);
  if (me === r.fromUser)
    return requestPageIn(req, reply, msg('This is your own request: it is not added to your app.'));
  if ((await pool.query(`SELECT 1 FROM request_mute WHERE user_id = $1 AND from_user = $2`, [me, r.fromUser])).rowCount)
    return requestPageIn(req, reply);
  const tell = ((req.body ?? {}) as Record<string, string>).tell === '1';
  await tx(async (c) => {
    await c.query(
      `INSERT INTO incoming_request (user_id, link_id, from_user, from_name, iban, amount, what, due_on, tell_sender) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (user_id, link_id) DO NOTHING`,
      [me, r.id, r.fromUser, r.fromName, r.iban.replace(/\s/g, '').toUpperCase(), r.amount, r.what, r.dueOn, tell],
    );
    await recompute(c, me, today(), { type: 'settings', detail: { requestAdded: r.id } });
  });
  return reply.redirect('/#pay', 303);
}
/** What the person asked sees: the request, and for someone who uses the app the choice to add it. */
async function requestPageIn(req: FastifyRequest, reply: FastifyReply, notice?: string) {
  const { token } = req.params as { token: string };
  const id = readLinkToken(token);
  const r = id ? await requestOf(pool, id) : undefined;
  if (!r) return send(reply, 404, NOT_WORKING());
  if (!isOpen(r)) return send(reply, 410, CLOSED());
  const me = await visitor(req);
  const desc = t('Share of {what}', { what: r.what });
  const name = esc(r.fromName);
  let action: string;
  if (me === r.fromUser)
    action = `<p class="muted">${t('This is your own request. Send the link to the person you asked; they see this page without your notes or anything else from your app.')}</p>`;
  else if (me) {
    const had = (await pool.query(`SELECT id FROM incoming_request WHERE user_id = $1 AND link_id = $2`, [me, r.id]))
      .rows[0];
    const muted = (
      await pool.query(`SELECT 1 FROM request_mute WHERE user_id = $1 AND from_user = $2`, [me, r.fromUser])
    ).rowCount;
    action = had
      ? `<p class="done">${t('It is in your app, under Pay → Asked of you.')} <a href="/#pay">${t('Open it')}</a></p>`
      : muted
        ? `<p class="muted">${t('You muted requests from {name}, so adding it is not offered. You can unmute them under Pay → Asked of you.', { name })}</p>`
        : `<form method="post" action="/r/${esc(token)}/add"><label><input type="checkbox" name="tell" value="1"> ${t('Let {name} see that it is in my app', { name })}</label>
<button type="submit">${t('Add to my app')}</button><p class="muted">${t('Your outlook then counts with it, you get a reminder on the day, and Pay fills in the payment. Nothing else about you is shared.')}</p></form>`;
  } else
    action = `<p class="muted">${t('Do you use this app yourself? <a>Sign in</a> to add it to yours, with a reminder.').replace('<a>', `<a href="/?r=${esc(token)}">`)}</p>`;
  const amount = esc(money(r.amount));
  const heading = t('{name} asks you to pay back {amount}', { name, amount });
  return send(
    reply,
    200,
    page(
      t('{name} asks you to pay back {amount}', { name: r.fromName, amount: money(r.amount) }),
      `${notice ? `<p class="done">${esc(t(notice))}</p>` : ''}
<h1>${heading}</h1>
<p>${t('Your share of {what}, paid on {date}.', { what: esc(r.what), date: esc(longDay(r.paidOn)) })} ${
        r.dueOn >= today()
          ? t('By {date}, please.', { date: esc(longDay(r.dueOn)) })
          : t('It was due on {date}.', { date: esc(longDay(r.dueOn)) })
      }</p>
<dl><dt>${t('Amount')}</dt><dd>${amount}</dd><dt>${t('To')}</dt><dd>${name}</dd><dt>${t('Account')}</dt><dd class="iban">${esc(formatIban(r.iban))}</dd><dt>${t('Description')}</dt><dd>${esc(desc)}</dd></dl>
<p class="muted">${t('Pay from your own bank app. This page takes no payments, and opening it tells {name} nothing.', { name })}</p>${action}`,
    ),
  );
}
export function send(reply: FastifyReply, code: number, html: string) {
  return reply
    .code(code)
    .headers({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    })
    .send(html);
}
export const NOT_WORKING = () =>
  page(
    t('Payment request'),
    `<h1>${t('This link does not work')}</h1><p>${t('It may be incomplete. Ask the person who sent it for the link again.')}</p>`,
  );
export const CLOSED = () =>
  page(
    t('Payment request'),
    `<h1>${t('This request is no longer open')}</h1><p>${t('It was paid, withdrawn or let go. Nothing more to do.')}</p>`,
  );
export function page(title: string, body: string) {
  return `<!doctype html><html lang="${language()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body><main><div class="card">${body}</div></main></body></html>`;
}
// ---------------------------------------------------------------- the public page

export const PAGE_CSS = `:root{color-scheme:light dark;--bg:#f6f5fb;--card:#fff;--ink:#1d1a2e;--muted:#6b6880;--line:#e4e1ef;--accent:#6d3df5}
@media (prefers-color-scheme:dark){:root{--bg:#12111a;--card:#1c1a28;--ink:#eeeaf8;--muted:#a19cb8;--line:#2e2b3d;--accent:#9b7bff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:520px;margin:0 auto;padding:32px 18px}.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px}
h1{font-size:22px;line-height:1.3;margin:0 0 6px}p{margin:8px 0}.muted{color:var(--muted);font-size:14px}
dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:18px 0;padding:14px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
dt{color:var(--muted)}dd{margin:0;font-weight:600;overflow-wrap:anywhere}.iban{font-family:ui-monospace,Menlo,monospace;font-size:15px;white-space:nowrap;overflow-wrap:normal}
form{margin:18px 0 0}label{display:flex;gap:8px;align-items:flex-start;font-size:14px;margin:0 0 12px}
button{font:inherit;font-weight:600;border:0;border-radius:99px;padding:10px 18px;background:var(--accent);color:#fff;cursor:pointer;min-height:44px}
a{color:var(--accent)}.done{border-left:4px solid var(--accent);padding-left:12px}`;
/** The signed-in user on a public page, if any. */
export async function visitor(req: FastifyRequest): Promise<string | null> {
  const id = readSession(req.cookies[COOKIE]);
  return id && (await pool.query(`SELECT 1 FROM app_user WHERE id = $1 AND status = 'active'`, [id])).rowCount
    ? id
    : null;
}
export const baseOf = (req: FastifyRequest) => `${req.protocol}://${req.host}`;
