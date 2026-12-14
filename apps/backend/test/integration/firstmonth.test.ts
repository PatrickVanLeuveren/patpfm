/**
 * The month the bank data starts in, for *Usual spending per day* and free to spend, through the API.
 * A month counts when the bank data covers at least nine tenths of it: a few days of spending are never
 * spread over a whole month, and a month that starts a day or two late is divided by the days it covers.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

type Month = { month: string; days: number; total: number; perDay: number; used: boolean; partial: boolean };

describe('the month the bank data starts in', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let d: TestApp['src']['dates'];
  let lastMonth: string, monthBefore: string;
  const block = { nodes: [{ id: 'd', type: 'day_to_day', x: 0, y: 0, params: {} }], edges: [], output: 'd' };
  const usual = async (who: Client) =>
    (await who.ok('POST', '/api/calculations/preview', { graph: block })).result.value as {
      value: number | null;
      why?: string;
    };
  const months = async (who: Client) =>
    ((await who.ok('GET', '/api/free-to-spend/explain')).dayToDay.months as Month[]).filter(
      (m) => m.month >= monthBefore,
    );
  /** An account with €20 of groceries every day from `from` to the end of last month. */
  const spendFrom = async (who: Client, ref: string, from: string) => {
    await who.ok('POST', '/api/accounts', { name: 'Current', ref, type: 'current', balance: 300000 }, 201);
    const transactions = [];
    for (let day = from, n = 0; day < d.monthStart(d.today()); day = d.addDays(day, 1), n++)
      transactions.push({
        externalId: `shop-${n}`,
        accountRef: ref,
        bookingDate: day,
        amount: -2000,
        description: 'BOODSCHAPPEN',
        counterpartyName: 'Supermarkt Plein',
      });
    await who.ok('POST', '/api/transactions/batch', { transactions });
  };

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    d = t.src.dates;
    lastMonth = d.addMonths(d.monthStart(d.today()), -1);
    monthBefore = d.addMonths(lastMonth, -1);
  });
  after(() => t?.close());

  test('a few days of the month before: left out, not spread over the whole month', async () => {
    // From the 20th of the month before last: part of that month, and all of last month.
    await spendFrom(owner, 'NL91TEST0000000081', d.addDays(monthBefore, 19));
    const [before, last] = await months(owner);
    assert.equal(before.partial, true);
    assert.equal(before.used, false);
    assert.equal(last.used, true);
    assert.equal(last.perDay, 2000);
    // Before, the few days of the first month made a typical day look half as expensive.
    assert.equal((await usual(owner)).value, 2000);
  });

  test('only part of a month so far: no value yet, and free to spend counts no everyday spending', async () => {
    const { client: fresh } = await addUser(t, owner, 'fresh');
    const start = d.addDays(lastMonth, 19);
    await spendFrom(fresh, 'NL91TEST0000000082', start);
    const r = await usual(fresh);
    assert.equal(r.value, null);
    assert.match(r.why ?? '', /^Needs a full month of bank data; it starts on /);
    const [, last] = await months(fresh);
    assert.deepEqual([last.partial, last.used], [true, false]);
    const fts = await fresh.ok('GET', '/api/free-to-spend/explain');
    assert.equal(fts.dayToDay.perDay, 0);
  });

  test('a month that starts a day late still counts, per day it covers', async () => {
    const { client: late } = await addUser(t, owner, 'late');
    await spendFrom(late, 'NL91TEST0000000083', d.addDays(lastMonth, 1));
    const [, last] = await months(late);
    assert.equal(last.partial, false);
    assert.equal(last.used, true);
    assert.equal(last.days, d.diffDays(d.monthStart(d.today()), lastMonth) - 1);
    assert.equal(last.perDay, 2000);
    assert.equal((await usual(late)).value, 2000);
  });
});
