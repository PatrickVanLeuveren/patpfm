/**
 * The page of a merchant, through the API: what one user paid there, per month and in total,
 * without what another user paid at the same merchant, and without a payment that was reversed.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { MerchantOverview } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000086';
const OTHERS = 'NL91TEST0000000087';

describe('the page of a merchant', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let day: (n: number) => string;
  let merchantId: string;
  /** What the owner pays at the bakery: days ago and cents. */
  const PAID: [number, number][] = [
    [0, -450],
    [-1, -1250],
    [-45, -800],
    [-200, -600],
    [-500, -900],
  ];

  const pay = (externalId: string, n: number, amount: number, accountRef = CURRENT) => ({
    externalId,
    accountRef,
    bookingDate: day(n),
    amount,
    description: 'BEA BAKKERIJ DE ZON 123',
    counterpartyName: 'Bakkerij de Zon',
  });
  const page = (who: Client) => who.get(`/api/merchants/${merchantId}/overview`) as Promise<MerchantOverview>;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    const d = t.src.dates;
    day = (n) => d.addDays(d.today(), n);
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 500000 }, 201);
    await other.ok('POST', '/api/accounts', { name: 'Current', ref: OTHERS, type: 'current', balance: 500000 }, 201);
    const m = (await owner.ok('POST', '/api/merchants', {
      name: 'Bakkerij de Zon',
      city: 'Utrecht',
      descriptors: ['BAKKERIJ DE ZON'],
    })) as { id: string };
    merchantId = m.id;
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        ...PAID.map(([n, amount], i) => pay(`bread-${i}`, n, amount)),
        pay('refund', -2, 300),
        { ...pay('elsewhere', -1, -9900), description: 'SUPERMARKT', counterpartyName: 'Supermarkt' },
      ],
    });
    await other.ok('POST', '/api/transactions/batch', { transactions: [pay('theirs', -1, -7700, OTHERS)] });
  });
  after(() => t?.close());

  test('the totals are the payments of this user at this merchant', async () => {
    const p = await page(owner);
    const today = day(0);
    const month = (n: number) => day(n).slice(0, 7);
    const year = (n: number) => day(n).slice(0, 4);
    const sum = (keep: (n: number) => boolean) => PAID.filter(([n]) => keep(n)).reduce((s, [, a]) => s - a, 0);
    assert.equal(p.merchant.name, 'Bakkerij de Zon');
    assert.equal(p.merchant.city, 'Utrecht');
    assert.equal(p.count, PAID.length);
    assert.equal(p.first, day(-500));
    assert.equal(p.last, today);
    assert.equal(p.year, Number(today.slice(0, 4)));
    assert.equal(
      p.thisMonth,
      sum((n) => month(n) === month(0)),
    );
    assert.equal(
      p.thisYear,
      sum((n) => year(n) === year(0)),
    );
    assert.equal(
      p.lastYear,
      sum((n) => Number(year(n)) === Number(year(0)) - 1),
    );
    assert.equal(p.months.length, 12);
    assert.equal(p.months[11].month, month(0));
    assert.equal(p.months[11].amount, p.thisMonth);
    assert.equal(p.received, 300);
    // The latest ten, newest first, the refund among them and the supermarket not.
    assert.equal(p.payments.length, PAID.length + 1);
    assert.equal(p.payments[0].day, today);
    assert.ok(p.payments.some((x) => x.amount === 300));
    assert.ok(!p.payments.some((x) => x.amount === -9900));
  });

  test('another user sees their own payments there, not these', async () => {
    const p = await page(other);
    assert.equal(p.count, 1);
    assert.equal(p.payments.length, 1);
    assert.equal(p.payments[0].amount, -7700);
    assert.equal(p.thisYear + p.lastYear, 7700);
  });

  test('a merchant that is not there, and what the app could not name, have no page', async () => {
    await owner.ok('GET', '/api/merchants/7f2b6c1e-0000-4000-8000-000000000000/overview', undefined, 404);
    await owner.ok('GET', '/api/merchants/nothing/overview', undefined, 404);
    const unknown = (
      (await owner.get('/api/transactions?limit=50')).items as { merchantId: string; counterparty: string }[]
    ).find((x) => x.counterparty === 'Supermarkt')!;
    await owner.ok('GET', `/api/merchants/${unknown.merchantId}/overview`, undefined, 404);
  });
});
