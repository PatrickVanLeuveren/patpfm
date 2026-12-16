/**
 * Coming up on Home: what is expected in the next 30 days holds the incomes as well as the
 * payments, and more than a handful of them.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { signIn, skip, startApp, type Client, type TestApp } from './harness.js';

const REF = 'NL91TEST0000000501';

describe('coming up on Home', { skip }, () => {
  let t: TestApp;
  let me: Client;
  let day: (n: number) => string;

  before(async () => {
    t = await startApp();
    me = await signIn(t);
    const d = t.src.dates;
    day = (n) => d.addDays(d.today(), n);
    const account = (
      await me.ok('POST', '/api/accounts', { name: 'Current', ref: REF, type: 'current', balance: 500000 }, 201)
    ).id as string;
    const once = (name: string, amount: number, on: number) =>
      me.ok('POST', '/api/expected', { name, amount, date: day(on), accountId: account }, 201);
    for (let n = 1; n <= 8; n++) await once(`Bill ${n}`, -1000 * n, n);
    await once('Tax refund', 42000, 12);
    await once('Far away', -5000, 45);
  });
  after(() => t?.close());

  test('the incomes are there with the payments, all of the next 30 days and nothing later', async () => {
    const upcoming = (await me.get('/api/home')).upcoming as { name: string; amount: number; date: string }[];
    assert.equal(upcoming.filter((i) => i.amount < 0).length, 8);
    assert.deepEqual(
      upcoming.filter((i) => i.amount > 0).map((i) => [i.name, i.amount]),
      [['Tax refund', 42000]],
    );
    assert.ok(upcoming.every((i) => i.date <= day(30)));
    assert.deepEqual(
      upcoming.map((i) => i.date),
      [...upcoming.map((i) => i.date)].sort(),
    );
  });
});
