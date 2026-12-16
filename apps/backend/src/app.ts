import { existsSync } from 'node:fs';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import type { ErrorObject } from 'ajv';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import { routes } from './api.js';
import { dataResolver, loadGraph } from './calcdata.js';
import { config } from './config.js';
import { migrate, tx, upgrade, waitForDb } from './db.js';
import { coverFollower } from './cover.js';
import { translate } from './i18n.js';
import { inLanguage } from './language.js';
import { connectRuleData } from './nudges.js';
import { scheduledFollower } from './scheduled.js';
import { paydayFollower } from './setaside.js';
import { followTransfers } from './transfers.js';
import { seedReference } from './reference.js';
import { answerProblem, compileRequest, problemOf } from './validation.js';

export interface Route {
  method: string;
  url: string;
  /** The schema the route was registered with: one of the contract, or none. */
  schema?: unknown;
}

/**
 * The web server with every route, without starting anything: no demo data, no rounds over the
 * users, no timers and no port. `index.ts` starts it; the integration tests build it on a database
 * of their own and call it with `inject`. `routeList` collects every route as it is registered.
 *
 * A route registered with a schema of the contract gets its request checked; a request that does
 * not follow it is answered 400 with `{ error, field }`. With `checkAnswers` (the tests) an answer
 * that does not follow its schema fails with 500, so a test notices it.
 */
export async function buildApp(opts: { logger?: FastifyServerOptions['logger']; checkAnswers?: boolean } = {}) {
  connectParts();
  const app = Fastify({ logger: opts.logger ?? true, trustProxy: true, bodyLimit: 20 * 1024 * 1024 });
  const routeList: Route[] = [];
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat())
      if (method !== 'HEAD') routeList.push({ method, url: r.url, schema: r.schema });
  });
  app.setValidatorCompiler(({ schema, httpPart }) => compileRequest(schema, httpPart ?? 'body'));
  // Answers go out as JSON.stringify writes them, with or without a schema. An error Fastify answers
  // itself (a body that is not JSON, say) keeps the shape it has on every route.
  app.setSerializerCompiler(() => (data) => JSON.stringify(data instanceof Error ? fastifyError(data) : data));
  // Before a user is known the app speaks the language the browser asks for; the session sets the user's own.
  app.decorateRequest('lang', 'en');
  app.addHook('onRequest', async (req) => {
    req.lang = /^nl\b/i.test(req.headers['accept-language'] ?? '') ? 'nl' : 'en';
  });
  // A problem is told in the reader's language, also one that was found before the route ran.
  app.addHook('preSerialization', async (req, reply, payload) => {
    const p = payload as { error?: unknown } | null;
    return reply.statusCode >= 400 && p && typeof p.error === 'string' && req.lang !== 'en'
      ? { ...p, error: translate(req.lang, p.error) }
      : payload;
  });
  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err.validation)
      return reply.code(400).send(inLanguage(req.lang, () => problemOf(err.validation as ErrorObject[])));
    throw err;
  });
  if (opts.checkAnswers)
    app.addHook('preSerialization', async (req, reply, payload) => {
      const schema = (req.routeOptions.schema?.response as Record<number, object> | undefined)?.[reply.statusCode];
      const problem = schema && answerProblem(schema, payload);
      if (problem)
        throw new Error(
          `The answer of ${req.method} ${req.routeOptions.url} (${reply.statusCode}) does not follow the contract: ${problem}`,
        );
      return payload;
    });
  await app.register(cookie);
  await app.register(routes);
  if (existsSync(config.webDir)) {
    // `redirect` sends a folder without its slash (/promo) on to the folder (/promo/), which serves its index.html.
    await app.register(fastifyStatic, { root: config.webDir, redirect: true });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/') ? reply.code(404).send({ error: 'Not found' }) : reply.sendFile('index.html'),
    );
  }
  return { app, routeList };
}

const fastifyError = (e: Error & { statusCode?: number; code?: string; error?: string }) => ({
  statusCode: e.statusCode,
  code: e.code,
  error: e.error,
  message: e.message,
});

/** Waits for the database, creates the schema on an empty one, applies the upgrades and the reference data. */
export async function prepareDatabase() {
  await waitForDb();
  const created = await migrate();
  await upgrade();
  await tx(seedReference);
  return { created };
}

/**
 * Connects the parts that are used by the modules they would call, so they cannot be imported
 * there without an import cycle: rules read their data through the calculations, and a transfer's
 * outcome goes to the part that asked for it.
 */
export function connectParts() {
  connectRuleData({ resolver: dataResolver, loadGraph });
  followTransfers(paydayFollower, scheduledFollower, coverFollower);
}
