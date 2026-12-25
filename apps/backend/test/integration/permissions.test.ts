/**
 * Who may call what, checked on every route the app registers, so a new route is covered by itself:
 * - nothing under /api answers without signing in, except signing in and out;
 * - the administrator-only routes refuse everyone else;
 * - with the admin side for administrators only, the admin routes refuse everyone else;
 * - one user can neither read nor change another user's data through any route with an id in it.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, client, signIn, skip, startApp, type TestApp } from './harness.js';

/** Open without signing in. */
const PUBLIC = new Set(['POST /api/login', 'POST /api/logout']);
/** Only for administrators, whatever the setting for the admin side says. */
const ADMINISTRATORS_ONLY = new Set([
  'GET /api/admin/users',
  'POST /api/admin/users',
  'PATCH /api/admin/users/:id',
  'GET /api/admin/layouts',
  'POST /api/admin/layouts',
  'PUT /api/admin/layouts/:id',
  'DELETE /api/admin/layouts/:id',
  'PUT /api/admin/experiences/:id/layout',
  'PATCH /api/admin/users/:id/experience',
  'GET /api/admin/camunda',
  'POST /api/admin/camunda/relay',
  'PUT /api/admin-access',
  'POST /api/merchants',
  'PATCH /api/merchants/:id',
  'POST /api/feeds/merchants',
  'GET /api/outbox',
  'POST /api/outbox/relay',
]);
/** Tables whose rows of one user may change when another user calls the app. */
const CHANGES_BY_OTHERS = new Set([
  // The Care overview scores every user when someone opens it (see the todo below).
  'care_score',
]);

const fill = (url: string, id: string) => url.replace(/:[A-Za-z]+/g, id);

describe('who may call what', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let a: { id: string; client: Client };
  let b: { id: string; client: Client };
  let api: { method: string; url: string }[];

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    // Two households with plenty of data: accounts, patterns, goals, products, nudges, payment requests.
    a = await addUser(t, owner, 'alex', { prototype: 'family_baby' });
    b = await addUser(t, owner, 'bobby', { prototype: 'couple_renting' });
    api = t.routes.filter((r) => r.url.startsWith('/api/'));
  });
  after(() => t?.close());

  test('the app has the routes this test is about', () => {
    assert.ok(api.length > 100, `${api.length} routes`);
    for (const key of [...PUBLIC, ...ADMINISTRATORS_ONLY])
      assert.ok(
        api.some((r) => `${r.method} ${r.url}` === key),
        `${key} exists`,
      );
  });

  test('nothing under /api answers without signing in, except signing in and out', async () => {
    const anonymous = client(t);
    for (const r of api) {
      if (PUBLIC.has(`${r.method} ${r.url}`)) continue;
      const res = await anonymous.call(
        r.method,
        fill(r.url, randomUUID()),
        r.method === 'GET' || r.method === 'DELETE' ? undefined : {},
      );
      assert.equal(res.statusCode, 401, `${r.method} ${r.url}`);
    }
  });

  test('a session cookie that was changed is refused', async () => {
    const forged = client(t, `pfm_session=${a.id}.${Math.floor(Date.now() / 1000) + 3600}.not-a-signature`);
    assert.equal((await forged.call('GET', '/api/me')).statusCode, 401);
  });

  test('administrator-only routes refuse a user, and let an administrator in', async () => {
    for (const key of ADMINISTRATORS_ONLY) {
      const [method, url] = key.split(' ');
      const res = await b.client.call(method, fill(url, randomUUID()), method === 'GET' ? undefined : {});
      assert.equal(res.statusCode, 403, key);
    }
    for (const url of ['/api/admin/users', '/api/outbox', '/api/admin/camunda'])
      assert.equal((await owner.call('GET', url)).statusCode, 200, url);
  });

  test('with the admin side for administrators only, its routes refuse a user', async () => {
    const { isAdminPath } = await import('../../src/reporting.js');
    await owner.ok('PUT', '/api/admin-access', { access: 'administrators' });
    try {
      const adminSide = api.filter((r) => isAdminPath(r.url));
      assert.ok(adminSide.length >= 10);
      for (const r of adminSide) {
        const res = await b.client.call(
          r.method,
          fill(r.url, randomUUID()),
          r.method === 'GET' || r.method === 'DELETE' ? undefined : {},
        );
        assert.equal(res.statusCode, 403, `${r.method} ${r.url}`);
      }
      assert.equal((await owner.call('GET', '/api/calculations')).statusCode, 200);
    } finally {
      await owner.ok('PUT', '/api/admin-access', { access: 'everyone' });
    }
  });

  /** Every row of one user, per table, as text: any change by someone else shows. */
  const snapshot = async (userId: string) => {
    const tables = (
      await t.pool.query(
        `SELECT table_name AS name, max(column_name) FILTER (WHERE column_name IN ('user_id', 'owner_user_id')) AS col
       FROM information_schema.columns WHERE table_schema = 'public' GROUP BY 1
       HAVING bool_or(column_name IN ('user_id', 'owner_user_id')) ORDER BY 1`,
      )
    ).rows as { name: string; col: string }[];
    const out: Record<string, string> = {};
    for (const { name, col } of tables) {
      if (CHANGES_BY_OTHERS.has(name) || name.startsWith('transaction_2')) continue;
      out[name] = (
        await t.pool.query(
          `SELECT coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS h FROM ${name} x WHERE ${col} = $1`,
          [userId],
        )
      ).rows[0].h;
    }
    return out;
  };
  /** Some ids of everything a user has, from every table with an id column. */
  const idsOf = async (userId: string) => {
    const tables = (
      await t.pool.query(
        `SELECT c.table_name AS name, max(u.column_name) AS col FROM information_schema.columns c
       JOIN information_schema.columns u ON u.table_name = c.table_name AND u.table_schema = 'public' AND u.column_name IN ('user_id', 'owner_user_id')
       WHERE c.table_schema = 'public' AND c.column_name = 'id' AND c.data_type = 'uuid' AND c.table_name NOT LIKE 'transaction_2%' GROUP BY 1`,
      )
    ).rows as { name: string; col: string }[];
    const ids: string[] = [];
    const filled: string[] = [];
    for (const { name, col } of tables) {
      const found = (
        await t.pool.query(`SELECT id FROM ${name} WHERE ${col} = $1 ORDER BY id LIMIT 3`, [userId])
      ).rows.map((r) => r.id as string);
      if (found.length) filled.push(name);
      ids.push(...found);
    }
    return Object.assign(ids, { tables: filled });
  };

  test("one user can neither read nor change another user's data through a route with an id", async () => {
    const before = await snapshot(a.id);
    const ids = await idsOf(a.id);
    assert.ok(ids.tables.length >= 6, `ids of the other user from ${ids.tables.join(', ')}`);
    const theirs = new Set([
      ...ids,
      ...(await t.pool.query(`SELECT id FROM transaction WHERE user_id = $1 LIMIT 200`, [a.id])).rows.map(
        (r) => r.id as string,
      ),
    ]);
    const category = (await t.pool.query(`SELECT id FROM category WHERE path = 'shopping.clothing'`)).rows[0].id;
    // A body that passes the checks of many routes, so the call gets as far as the database.
    const plausible = {
      name: 'Mine now',
      status: 'paused',
      enabled: false,
      tags: ['mine'],
      categoryId: category,
      purpose: 'Mine',
      amount: 100,
      balance: 1,
      target: 100000,
      targetDate: '2099-01-01',
      note: 'mine',
      value: 1,
      facts: {},
      inFreeToSpend: false,
    };
    const leaks: string[] = [];
    for (const r of api.filter((x) => x.url.includes(':') && !ADMINISTRATORS_ONLY.has(`${x.method} ${x.url}`))) {
      for (const id of ids) {
        for (const body of r.method === 'GET' || r.method === 'DELETE' ? [undefined] : [{}, plausible]) {
          const res = await b.client.call(r.method, fill(r.url, id), body);
          if (res.statusCode < 300 && r.method === 'GET') {
            const seen = [...theirs].find((x) => res.body.includes(x));
            if (seen) leaks.push(`${r.method} ${fill(r.url, id)} shows ${seen}`);
          }
        }
      }
    }
    assert.deepEqual(leaks, []);
    const now = await snapshot(a.id);
    const changed = Object.keys(before).filter((k) => before[k] !== now[k]);
    assert.deepEqual(changed, [], "the other user's tables that changed");
  });

  test('lists of one user show nothing of another', async () => {
    const theirs = await idsOf(a.id);
    const leaks: string[] = [];
    for (const r of api.filter(
      (x) =>
        x.method === 'GET' && !x.url.includes(':') && !ADMINISTRATORS_ONLY.has(`GET ${x.url}`) && x.url !== '/api/care',
    )) {
      const res = await b.client.call('GET', r.url);
      const seen = theirs.find((x) => res.body.includes(x));
      if (seen) leaks.push(`${r.url} shows ${seen}`);
    }
    assert.deepEqual(leaks, []);
  });

  test(
    'the Care overview shows other users only to administrators',
    { todo: 'Care lists every user while the admin side is open to everyone (the default); see the code review' },
    async () => {
      const res = await b.client.call('GET', '/api/care');
      assert.ok(res.statusCode === 403 || !res.body.includes(a.id));
    },
  );
});
