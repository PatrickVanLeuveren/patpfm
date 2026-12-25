import { Session, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { adminRoutes } from './routes/admin.js';
import { planRoutes } from './routes/plans.js';
import { merchantRoutes } from './routes/merchants.js';
import { goalRoutes } from './routes/goals.js';
import { setAsideRoutes } from './routes/setaside.js';
import { transferRoutes } from './routes/transfers.js';
import { paymentRoutes } from './routes/payments.js';
import { scheduledRoutes } from './routes/scheduled.js';
import { productRoutes } from './routes/products.js';
import { shareRoutes } from './routes/shares.js';
import { requestLinkRoutes } from './routes/requestlinks.js';
import { requestPageRoutes } from './routes/requestlinks.js';
import { mortgageBookRoutes } from './routes/mortgagebook.js';
import { rateBreakRoutes } from './routes/ratebreak.js';
import { portfolioRoutes } from './routes/portfolio.js';
import { lifeEventRoutes } from './routes/lifeevents.js';
import { measureRoutes } from './routes/measures.js';
import { customWidgetRoutes } from './routes/customwidgets.js';
import { adminAccess, isAdminPath } from './reporting.js';
import { reportingRoutes } from './routes/reporting.js';
import { budgetRoutes } from './routes/budgets.js';
import { subscriptionRoutes } from './routes/subscriptions.js';
import { prototypeRoutes } from './routes/prototypes.js';
import { careRoutes } from './routes/care.js';
import { affordRoutes } from './routes/afford.js';
import { allowanceRoutes } from './routes/allowances.js';
import { tripRoutes } from './routes/trips.js';
import { netWorthRoutes } from './routes/networth.js';
import { reviewRoutes } from './routes/review.js';
import { challengeRoutes } from './routes/challenges.js';
import { potRoutes } from './routes/pots.js';
import { sharedViewRoutes } from './routes/sharedview.js';
import { askRoutes } from './routes/ask.js';
import { stepRoutes } from './routes/steps.js';
import { coverRoutes } from './routes/cover.js';
import { camundaRoutes } from './routes/camunda.js';
import { pictureRoutes } from './routes/picture.js';
import { connectionRoutes } from './routes/connections.js';
import { explainRoutes } from './routes/explain.js';
import { preferenceRoutes } from './routes/preferences.js';
import { experienceRoutes } from './routes/experience.js';
import { financialMonthRoutes } from './routes/finmonth.js';
import { meRoutes } from './routes/me.js';
import { homeRoutes } from './routes/home.js';
import { transactionRoutes } from './routes/transactions.js';
import { calculationRoutes } from './routes/calculations.js';
import { nudgeRoutes } from './routes/nudges.js';
import {
  checkPassword,
  checkToken,
  issueSession,
  verifyPassword,
  readSession,
  recordFailure,
  tooManyAttempts,
} from './auth.js';
import { config } from './config.js';
import { today } from './dates.js';
import { bringUpToDate } from './recompute.js';
import { pool } from './db.js';
import { inLanguage, type Language } from './language.js';

const COOKIE = 'pfm_session';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
    role: string;
    adminParts: boolean;
    /** The language of who is signed in; before that, the one the browser asks for. */
    lang: Language;
  }
}

async function demoUserId() {
  const r = await pool.query(`SELECT id FROM app_user ORDER BY created_at LIMIT 1`);
  return r.rows[0]?.id as string | undefined;
}

export async function routes(app: FastifyInstance) {
  app.get('/healthz', async () => {
    await pool.query('SELECT 1');
    return { ok: true };
  });

  const web = app.withTypeProvider<ContractTypes>();
  web.post('/api/login', { schema: Session.login.schema }, async (req, reply) => {
    if (tooManyAttempts(req.ip)) return reply.code(429).send({ error: 'Too many attempts. Try again in 15 minutes.' });
    const b = req.body;
    const name = b.name?.trim().toLowerCase() ?? '';
    // With a name: an added user with their own password. Without: the first user, with the password set on the server.
    let userId: string | undefined;
    if (name) {
      const u = (
        await pool.query(`SELECT id, password_hash FROM app_user WHERE lower(login) = $1 AND status = 'active'`, [name])
      ).rows[0];
      if (u && verifyPassword(b.password, u.password_hash)) userId = u.id;
    } else if (checkPassword(b.password)) userId = await demoUserId();
    if (!userId) {
      recordFailure(req.ip);
      return reply.code(401).send({ error: name ? 'Wrong name or password' : 'Wrong password' });
    }
    const s = issueSession(userId);
    reply.setCookie(COOKIE, s.value, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookie,
      maxAge: s.maxAge,
    });
    return { ok: true as const };
  });
  // A payment request link opens without signing in.
  requestPageRoutes(app);
  web.post('/api/logout', { schema: Session.logout.schema }, async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true as const };
  });

  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    let userId = readSession(req.cookies[COOKIE]);
    if (!userId && checkToken(req.headers.authorization?.replace(/^Bearer /, '')))
      userId = (await demoUserId()) ?? null;
    const u =
      userId &&
      (
        await pool.query(`SELECT role, refreshed_on, language FROM app_user WHERE id = $1 AND status = 'active'`, [
          userId,
        ])
      ).rows[0];
    if (!u) return reply.code(401).send({ error: 'Not signed in' });
    // The first request of a user's day: the once-a-day work is done now when the queue did not get to
    // them yet, so they never look at yesterday's outlook. The same for a user who was never worked
    // out, right after the app starts or they were added: the request waits for that first time
    // instead of showing an empty Home. A failure is the queue's to try again.
    if (!u.refreshed_on || u.refreshed_on < today()) await bringUpToDate(userId!).catch((e) => req.log.error(e));
    req.userId = userId!;
    req.role = u.role;
    req.lang = u.language;
    // The admin parts are open to everyone unless the installation says administrators only.
    req.adminParts = u.role === 'administrator' || (await adminAccess()) === 'everyone';
    if (!req.adminParts && isAdminPath(req.url))
      return reply.code(403).send({ error: 'This part of the app is for administrators' });
  };

  app.register(async (api) => {
    // Before anything else: a request without a session is refused before its body is read or checked.
    api.addHook('onRequest', guard);
    // The route itself runs in the language of who is signed in: what it writes comes out in it.
    api.addHook('preHandler', (req, _reply, done) => inLanguage(req.lang, done));
    // Every change a user makes raises their data version, so nothing kept from before it is shown
    // after it (see `runOf` in customwidgets.ts). Before the answer leaves: the next request finds it.
    api.addHook('onSend', async (req, reply) => {
      if (req.method !== 'GET' && req.userId && reply.statusCode < 400)
        await pool.query(`UPDATE app_user SET data_version = data_version + 1 WHERE id = $1`, [req.userId]);
    });
    await adminRoutes(api);
    await planRoutes(api);
    await merchantRoutes(api);
    await goalRoutes(api);
    await setAsideRoutes(api);
    await transferRoutes(api);
    await paymentRoutes(api);
    await scheduledRoutes(api);
    productRoutes(api);
    shareRoutes(api);
    requestLinkRoutes(api);
    mortgageBookRoutes(api);
    rateBreakRoutes(api);
    portfolioRoutes(api);
    lifeEventRoutes(api);
    await measureRoutes(api);
    await customWidgetRoutes(api);
    await explainRoutes(api);
    await reportingRoutes(api);
    await budgetRoutes(api);
    await subscriptionRoutes(api);
    await prototypeRoutes(api);
    await pictureRoutes(api);
    await careRoutes(api);
    await affordRoutes(api);
    await allowanceRoutes(api);
    await tripRoutes(api);
    await netWorthRoutes(api);
    await reviewRoutes(api);
    await challengeRoutes(api);
    await potRoutes(api);
    await sharedViewRoutes(api);
    await askRoutes(api);
    await stepRoutes(api);
    await coverRoutes(api);
    await camundaRoutes(api);
    await connectionRoutes(api);
    await preferenceRoutes(api);
    await experienceRoutes(api);
    await financialMonthRoutes(api);

    await meRoutes(api);
    await homeRoutes(api);
    await transactionRoutes(api);
    await calculationRoutes(api);
    await nudgeRoutes(api);
  });
}
