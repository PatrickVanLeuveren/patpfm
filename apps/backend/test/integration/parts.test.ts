/**
 * A payment divided over categories, through the API: the parts count in their own category in
 * Insights and against a budget, the total spent does not change, and the totals per day and month
 * keep following the ledger when the division changes, the payment is recategorised or made whole.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { PartsAnswer } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000090';

describe('a payment divided over categories', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let d: TestApp['src']['dates'];
  let month: string;
  let cash: string;
  let salary: string;
  let cat: (path: string) => string;

  /** Spending of the month in Insights, per top category. */
  const spending = async () => {
    const r = await owner.get(
      `/api/insights?from=${month}&to=${d.addDays(d.addMonths(month, 1), -1)}&direction=out&parent=`,
    );
    return {
      total: r.total as number,
      byName: Object.fromEntries((r.categories as { name: string; amount: number }[]).map((c) => [c.name, c.amount])),
    };
  };
  /** The totals per day and per month are the ledger's: each payment once, whatever its parts. */
  const totalsMatchLedger = async () => {
    const { rows } = await t.pool.query(
      `SELECT (SELECT coalesce(sum(abs(amount) - shared_out), 0)::bigint FROM transaction WHERE status = 'booked' AND NOT is_internal_transfer) AS ledger,
              (SELECT coalesce(sum(amount_sum), 0)::bigint FROM spend_daily) AS daily, (SELECT coalesce(sum(amount_sum), 0)::bigint FROM spend_monthly) AS monthly,
              (SELECT count(*)::int FROM spend_daily WHERE amount_sum < 0 OR txn_count < 0) AS wrong`,
    );
    assert.equal(rows[0].daily, rows[0].ledger, 'spend_daily against the ledger');
    assert.equal(rows[0].monthly, rows[0].ledger, 'spend_monthly against the ledger');
    assert.equal(rows[0].wrong, 0);
  };
  const divide = (id: string, parts: { path: string; amount: number }[], status = 200) =>
    owner.ok(
      'PUT',
      `/api/transactions/${id}/parts`,
      { parts: parts.map((p) => ({ categoryId: cat(p.path), amount: p.amount })) },
      status,
    );

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    d = t.src.dates;
    month = d.addMonths(d.monthStart(d.today()), -1);
    const cats = (await owner.get('/api/categories')) as { id: string; path: string }[];
    cat = (path) => cats.find((c) => c.path === path)!.id;
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 300000 }, 201);
    const tx = (id: string, n: number, amount: number, description: string, counterpartyName: string) => ({
      externalId: id,
      accountRef: CURRENT,
      bookingDate: d.addDays(month, n),
      amount,
      description,
      counterpartyName,
    });
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        tx('salary', 2, 250000, 'SALARIS TECHNIEK NOORD', 'Techniek Noord BV'),
        tx('rent', 3, -90000, 'WOONSTAD HUUR', 'Woonstad Housing'),
        tx('cash', 10, -5000, 'GELDAUTOMAAT CENTRUM', 'GELDAUTOMAAT'),
      ],
    });
    const list = (await owner.get('/api/transactions?limit=20')).items as { id: string; amount: number }[];
    cash = list.find((x) => x.amount === -5000)!.id;
    salary = list.find((x) => x.amount === 250000)!.id;
  });
  after(() => t?.close());

  test('cash from a machine, divided: each part counts in its own category, the total stays', async () => {
    const before = await spending();
    assert.equal(before.byName.Other, 5000);
    const r = (await divide(cash, [
      { path: 'living.groceries', amount: 2000 },
      { path: 'leisure.eating_out.restaurants', amount: 1500 },
    ])) as PartsAnswer;
    assert.equal(r.rest, 1500);
    assert.deepEqual(
      r.parts.map((p) => [p.category.split(' › ').at(-1), p.amount]),
      [
        ['Groceries', 2000],
        ['Restaurants', 1500],
      ],
    );
    const after = await spending();
    assert.equal(after.total, before.total);
    assert.equal(after.byName.Other, 1500);
    assert.equal(after.byName.Living, before.byName.Living + 2000);
    assert.equal(after.byName.Leisure, 1500);
    await totalsMatchLedger();
    // The payment itself is as the bank booked it, and shows how it is divided.
    const detail = await owner.get(`/api/transactions/${cash}`);
    assert.equal(detail.amount, -5000);
    assert.equal(detail.splitOut, 2000 + 1500);
    assert.equal(detail.parts.length, 2);
  });

  test('a part counts against the budget of its category', async () => {
    await owner.ok('PUT', `/api/budgets/${cat('leisure.eating_out')}`, { amount: 10000 });
    const { rows } = await t.pool.query(
      `SELECT coalesce(sum(s.amount_sum), 0)::int AS spent FROM spend_monthly s WHERE s.cat_l2 = $1 AND s.direction = 'out'`,
      [cat('leisure.eating_out')],
    );
    assert.equal(rows[0].spent, 1500);
  });

  test('changing the division replaces it; dividing all of it leaves nothing in the own category', async () => {
    const r = (await divide(cash, [{ path: 'living.groceries', amount: 5000 }])) as PartsAnswer;
    assert.equal(r.rest, 0);
    const s = await spending();
    assert.equal(s.byName.Other, undefined);
    assert.equal(s.byName.Leisure, undefined);
    await totalsMatchLedger();
  });

  test('what does not fit is refused, and nothing changes', async () => {
    const before = await spending();
    const more = await divide(cash, [{ path: 'living.groceries', amount: 5001 }], 400);
    assert.match(more.error, /more than the payment/);
    await divide(cash, [{ path: 'other.cash', amount: 100 }], 400);
    await divide(cash, [{ path: 'income.salary', amount: 100 }], 400);
    await owner.ok('PUT', `/api/transactions/${cash}/parts`, { parts: [] }, 400);
    // Money that came in is not divided.
    await divide(salary, [{ path: 'living.groceries', amount: 100 }], 409);
    assert.deepEqual(await spending(), before);
  });

  test('another user cannot divide or read it', async () => {
    await other.ok(
      'PUT',
      `/api/transactions/${cash}/parts`,
      { parts: [{ categoryId: cat('living.groceries'), amount: 100 }] },
      404,
    );
    await other.ok('DELETE', `/api/transactions/${cash}/parts`, undefined, 404);
  });

  test('recategorising a divided payment moves only what was not divided', async () => {
    await divide(cash, [{ path: 'living.groceries', amount: 2000 }]);
    await owner.ok('PATCH', `/api/transactions/${cash}`, { categoryId: cat('leisure.hobbies') });
    const s = await spending();
    assert.equal(s.byName.Leisure, 3000);
    assert.equal(s.byName.Other, undefined);
    await totalsMatchLedger();
  });

  test('a split over people and a division share the payment', async () => {
    // 20.00 is divided; of the 30.00 left, others can pay back at most that.
    const tooMuch = await owner.call('PUT', `/api/transactions/${cash}/split`, {
      shares: [{ name: 'Sam', amount: 3500 }],
      expectedOn: d.addDays(d.today(), 7),
    });
    assert.equal(tooMuch.statusCode, 400);
    assert.match(tooMuch.json().error, /divided over categories/);
    await owner.ok('PUT', `/api/transactions/${cash}/split`, {
      shares: [{ name: 'Sam', amount: 1000 }],
      expectedOn: d.addDays(d.today(), 7),
    });
    // With 10.00 coming back, 40.00 is the user's own: 20.00 divided fits, 45.00 does not.
    await divide(cash, [{ path: 'living.groceries', amount: 4500 }], 400);
    await totalsMatchLedger();
  });

  test('made whole again, everything counts in the category of the payment', async () => {
    const r = (await owner.ok('DELETE', `/api/transactions/${cash}/parts`)) as PartsAnswer;
    assert.deepEqual(r.parts, []);
    const s = await spending();
    assert.equal(s.byName.Leisure, 4000);
    assert.equal((await owner.get(`/api/transactions/${cash}`)).splitOut, 0);
    await totalsMatchLedger();
  });
});
