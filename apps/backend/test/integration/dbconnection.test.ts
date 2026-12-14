/**
 * A connection the pool keeps for later can be closed by the database: a restart, an administrator,
 * or a test database that is dropped while the last connections are still closing. The app must
 * carry on with a new connection instead of ending the process.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';
import { skip, startApp, type TestApp } from './harness.js';

describe('database connections', { skip }, () => {
  let t: TestApp;

  before(async () => {
    t = await startApp();
  });
  after(() => t?.close());

  test('an idle connection closed by the database does not end the app', async () => {
    // Two connections at once, so the pool keeps them both, idle.
    await Promise.all([t.pool.query('SELECT pg_sleep(0.05)'), t.pool.query('SELECT pg_sleep(0.05)')]);
    assert.ok(t.pool.idleCount >= 1, 'the pool keeps a connection for later');
    const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const ended = await admin.query(
      `SELECT count(*)::int AS n FROM (SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()) x`,
    );
    await admin.end();
    assert.ok(ended.rows[0].n >= 1, 'the database closed the idle connections');
    // The pool hears about it; without a listener that would have been an uncaught error.
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await t.pool.query('SELECT 1 AS one')).rows[0].one, 1, 'a new connection works');
    // The app answers as before.
    assert.equal((await t.app.inject({ method: 'GET', url: '/healthz' })).statusCode, 200);
  });
});
