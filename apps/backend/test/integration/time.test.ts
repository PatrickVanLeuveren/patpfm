/** The app and its database agree on what day it is: the day in the app's time zone (Dutch time). */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { signIn, skip, startApp, type TestApp } from './harness.js';

describe('the day in Dutch time', { skip }, () => {
  let t: TestApp;
  before(async () => { t = await startApp(); });
  after(() => t?.close());

  test('the database session counts in the app time zone, so current_date is today()', async () => {
    const { rows } = await t.pool.query(`SELECT current_setting('TimeZone') AS zone, current_date::text AS day, now()::date::text AS now`);
    assert.equal(rows[0].zone, 'Europe/Amsterdam');
    assert.equal(rows[0].day, t.src.dates.today());
    assert.equal(rows[0].now, t.src.dates.today());
  });

  test('the web app hears the day and the time zone from /api/me', async () => {
    const me = await (await signIn(t)).get('/api/me');
    assert.equal(me.today, t.src.dates.today());
    assert.equal(me.timeZone, 'Europe/Amsterdam');
  });
});
