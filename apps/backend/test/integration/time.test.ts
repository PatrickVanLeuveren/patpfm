/** The app and its database agree on what day it is: the day in the app's time zone (Dutch time). */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { signIn, skip, startApp, type TestApp } from './harness.js';

describe('the day in Dutch time', { skip }, () => {
  let t: TestApp;
  before(async () => {
    t = await startApp();
  });
  after(() => t?.close());

  test('the database session counts in the app time zone, so current_date is today()', async () => {
    const { rows } = await t.pool.query(
      `SELECT current_setting('TimeZone') AS zone, current_date::text AS day, now()::date::text AS now`,
    );
    assert.equal(rows[0].zone, 'Europe/Amsterdam');
    assert.equal(rows[0].day, t.src.dates.today());
    assert.equal(rows[0].now, t.src.dates.today());
  });

  test('the web app hears the day and the time zone from /api/me', async () => {
    const me = await (await signIn(t)).get('/api/me');
    assert.equal(me.today, t.src.dates.today());
    assert.equal(me.timeZone, 'Europe/Amsterdam');
  });

  test('a day that is not on the calendar is refused with a sentence, before the database sees it', async () => {
    const owner = await signIn(t);
    const nextYear = Number(t.src.dates.today().slice(0, 4)) + 1;
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: 'NL91TEST0000000021', type: 'current' }, 201);
    const [account] = (await owner.get('/api/accounts')) as { id: string }[];
    const r = await owner.call('POST', '/api/recurring', {
      name: 'Gym',
      direction: 'out',
      cadence: 'monthly',
      amount: 2995,
      nextDate: `${nextYear}-02-30`,
      accountId: account.id,
    });
    assert.equal(r.statusCode, 400, r.body);
    assert.equal(r.json().error, 'Choose the next date, today or later');
  });
});
