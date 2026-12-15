/**
 * The integration tests run the real app against a real PostgreSQL. Each test file gets a database
 * of its own (created from DATABASE_URL, dropped afterwards), so files run side by side and never
 * touch the database DATABASE_URL points at.
 *
 * Without DATABASE_URL the tests are skipped with a message, except on CI, where that is an error.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';

export const PASSWORD = 'integration-password';
const base = process.env.DATABASE_URL;

/** Why the integration tests do not run here, or null when they do. */
export const skip: string | false = base
  ? false
  : 'set DATABASE_URL to a PostgreSQL server to run the integration tests';
if (!base && process.env.CI) throw new Error('DATABASE_URL must be set on CI: the integration tests need PostgreSQL');

export interface TestApp {
  app: FastifyInstance;
  routes: { method: string; url: string }[];
  pool: pg.Pool;
  /** The modules of the app, loaded after DATABASE_URL points at the test database. */
  src: {
    dates: typeof import('../../src/dates.js');
    db: typeof import('../../src/db.js');
    auth: typeof import('../../src/auth.js');
  };
  close: () => Promise<void>;
}

/** Creates the test database, points the app at it and builds the app on it. */
export async function startApp(): Promise<TestApp> {
  const name = `patpfm_test_${process.pid}_${randomBytes(3).toString('hex')}`;
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(base!);
  url.pathname = `/${name}`;
  // The app reads its settings when its modules load: set them first, then load them.
  process.env.DATABASE_URL = url.toString();
  process.env.APP_PASSWORD = PASSWORD;
  process.env.SESSION_SECRET = 'integration-secret';
  process.env.SEED_DEMO = 'false';
  process.env.CAMUNDA_URL = '';
  // A user is brought up to date in the request that brings their transactions, so a test finds the
  // outcome in its next request. A test of the queue sets a delay before it starts the app.
  process.env.RECOMPUTE_DELAY_MS ??= '0';
  const { buildApp, prepareDatabase } = await import('../../src/app.js');
  const src = {
    dates: await import('../../src/dates.js'),
    db: await import('../../src/db.js'),
    auth: await import('../../src/auth.js'),
  };
  await prepareDatabase();
  // The first user, as at a first start without demo data: the owner, an administrator.
  await src.db.pool.query(
    `INSERT INTO app_user (external_ref, display_name, role) VALUES ('owner', 'Owner', 'administrator')`,
  );
  // Answers are checked against the contract: one that does not follow it fails the test with 500.
  const { app, routeList } = await buildApp({ logger: false, checkAnswers: true });
  await app.ready();
  return {
    app,
    routes: routeList,
    pool: src.db.pool,
    src,
    close: async () => {
      await app.close();
      await src.db.pool.end();
      const c = new pg.Client({ connectionString: base });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}

/** A signed-in client: the owner with the server's password, or an added user with their own. */
export async function signIn(t: TestApp, login?: string, password = PASSWORD) {
  const r = await t.app.inject({
    method: 'POST',
    url: '/api/login',
    payload: login ? { name: login, password } : { password },
  });
  assert.equal(r.statusCode, 200, `sign-in of ${login ?? 'the owner'}: ${r.body}`);
  const cookie = r.cookies.find((c) => c.name === 'pfm_session')!;
  return client(t, `pfm_session=${cookie.value}`);
}

export type Client = ReturnType<typeof client>;
export function client(t: TestApp, cookie?: string) {
  const call = async (
    method: string,
    url: string,
    payload?: unknown,
  ): Promise<LightMyRequestResponse & { json: () => any }> =>
    t.app.inject({
      method: method as 'GET',
      url,
      headers: cookie ? { cookie } : {},
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
  /** Calls the API and insists on the status; gives the parsed body. */
  const ok = async (method: string, url: string, payload?: unknown, status = 200) => {
    const r = await call(method, url, payload);
    assert.equal(r.statusCode, status, `${method} ${url}: ${r.body.slice(0, 500)}`);
    return r.json();
  };
  return { call, ok, get: (url: string) => ok('GET', url) };
}

/** Adds a user through the admin API, optionally with an example household, and signs them in. */
export async function addUser(
  t: TestApp,
  owner: Client,
  login: string,
  opts: { role?: 'user' | 'administrator'; prototype?: string } = {},
) {
  const password = `${login}-password`;
  const { id } = await owner.ok(
    'POST',
    '/api/admin/users',
    { name: login, login, password, role: opts.role ?? 'user', prototype: opts.prototype },
    201,
  );
  return { id: id as string, client: await signIn(t, login, password) };
}
