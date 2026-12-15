/**
 * The review of a month and a year, through the API: what came in and went out, against the month
 * before, where it went, and nothing of another user in it.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { ReviewAnswer } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000111';
const SAVINGS = 'NL91TEST0000000112';

describe('the review of a month and a year', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let last: string; // the last full month, as 2026-11
  let prev: string;
  const on = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`;
  const pay = (externalId: string, bookingDate: string, amount: number, name: string, more: object = {}) => ({
    externalId,
    accountRef: CURRENT,
    bookingDate,
    amount,
    description: name.toUpperCase(),
    counterpartyName: name,
    ...more,
  });

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    const d = t.src.dates;
    const first = d.monthStart(d.today());
    last = d.addMonths(first, -1).slice(0, 7);
    prev = d.addMonths(first, -2).slice(0, 7);
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 500000 }, 201);
    await owner.ok('POST', '/api/accounts', { name: 'Savings', ref: SAVINGS, type: 'savings', balance: 100000 }, 201);
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        pay('salary', on(last, 2), 250000, 'Werkgever'),
        pay('shop-1', on(last, 3), -4000, 'Verse Markt'),
        pay('shop-2', on(last, 10), -6000, 'Verse Markt'),
        pay('coat', on(last, 10), -15000, 'Modehuis'),
        pay('dinner', on(last, 20), -5000, 'Tasca'),
        // Money to the own savings account is not spending.
        pay('to-savings', on(last, 21), -20000, 'Savings', { counterpartyAccount: SAVINGS }),
        pay('before-1', on(prev, 5), -20000, 'Verse Markt'),
        pay('before-2', on(prev, 15), -20000, 'Modehuis'),
      ],
    });
  });
  after(() => t?.close());

  test('the last full month is what opens', async () => {
    const r = (await owner.get('/api/review')) as ReviewAnswer;
    assert.equal(r.period.id, last);
    assert.equal(r.period.complete, true);
    assert.equal(r.income, 250000);
    assert.equal(r.spent, 30000);
    assert.equal(r.kept, 220000);
    assert.equal(r.keptPct, 88);
    assert.equal(r.payments, 4);
    assert.deepEqual([r.previous!.spent, r.previous!.changePct], [40000, -25]);
    assert.deepEqual(
      r.merchants.map((m) => [m.name, m.amount, m.count]),
      [
        ['Modehuis', 15000, 1],
        ['Verse Markt', 10000, 2],
        ['Tasca', 5000, 1],
      ],
    );
    assert.equal(r.biggest!.name, 'Modehuis');
    assert.deepEqual([r.busiestDay!.day, r.busiestDay!.amount], [on(last, 10), 21000]);
    // Three days with a payment in the month.
    const days = Number(r.period.to.slice(8));
    assert.equal(r.noSpendDays, days - 3);
    assert.equal(
      r.categories.reduce((a, c) => a + c.amount, 0),
      r.spent,
    );
    assert.deepEqual(r.months, []);
    assert.ok(r.highlights.length >= 4);
    assert.ok(r.share.length >= 2 && r.share.every((s) => !s.includes('€')));
    assert.ok(r.periods.some((p) => p.id === last && p.kind === 'month'));
    assert.ok(r.periods.some((p) => p.id === last.slice(0, 4) && p.kind === 'year'));
  });

  test('a year has its months', async () => {
    const year = last.slice(0, 4);
    const r = (await owner.get(`/api/review?period=${year}`)) as ReviewAnswer;
    assert.equal(r.period.kind, 'year');
    const month = r.months.find((m) => m.month === `${last}-01`)!;
    assert.deepEqual([month.income, month.spent], [250000, 30000]);
    assert.ok(r.spent >= 30000);
  });

  test('a trip that started in the month is part of it', async () => {
    await owner.ok('POST', '/api/trips', { name: 'Porto', startsOn: on(last, 19), endsOn: on(last, 21) }, 201);
    const r = (await owner.get(`/api/review?period=${last}`)) as ReviewAnswer;
    assert.deepEqual(
      r.trips.map((x) => [x.name, x.total]),
      [['Porto', 5000]],
    );
    assert.ok(r.share.includes('✈️ Porto'));
  });

  test('what is no month or year, or lies ahead, is refused', async () => {
    const d = t.src.dates;
    await owner.ok('GET', '/api/review?period=november', undefined, 400);
    await owner.ok('GET', '/api/review?period=2026-13', undefined, 400);
    await owner.ok('GET', `/api/review?period=${d.addMonths(d.monthStart(d.today()), 1).slice(0, 7)}`, undefined, 400);
  });

  test('another user has nothing of it in their review', async () => {
    const r = (await other.get(`/api/review?period=${last}`)) as ReviewAnswer;
    assert.deepEqual([r.income, r.spent, r.payments, r.merchants, r.trips, r.periods], [0, 0, 0, [], [], []]);
    assert.deepEqual(r.highlights, []);
  });
});
