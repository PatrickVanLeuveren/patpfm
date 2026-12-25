/**
 * Settings on calculation blocks that used to be fixed, through the API: *Average balance* and
 * *Balance trend per month* for the accounts in free to spend or all of them (and the trend over 3,
 * 6 or 12 months); *Fixed costs per month*, *Regular income per month*, *Expected payments* and
 * *Expected income* for chosen categories. Without settings each block gives what it gave before.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000042';
const SAVINGS = 'NL91TEST0000000043';

describe('block settings', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  const value = async (type: string, params: Record<string, unknown> = {}) => {
    const r = await owner.ok('POST', '/api/calculations/preview', {
      graph: { nodes: [{ id: 'b', type, x: 0, y: 0, params }], edges: [], output: 'b' },
    });
    const res = r.result as { value?: { value: number | null }; error?: string };
    assert.ok(res.value, res.error);
    return res.value.value as number;
  };
  const error = async (type: string, params: Record<string, unknown>) =>
    (
      (
        await owner.ok('POST', '/api/calculations/preview', {
          graph: { nodes: [{ id: 'b', type, x: 0, y: 0, params }], edges: [], output: 'b' },
        })
      ).result as { error?: string }
    ).error;
  let series: { categoryId: string | null; direction: string; amount: number; name: string }[];

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    const d = t.src.dates;
    const today = d.today();
    const thisMonth = d.monthStart(today);
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 900000 }, 201);
    await owner.ok(
      'POST',
      '/api/accounts',
      { name: 'Savings', ref: SAVINGS, type: 'savings', balance: 1000000, inFreeToSpend: false },
      201,
    );
    // Thirteen months of salary, rent and a streaming subscription: the balance grows by €1,784.01 a
    // month. Five months ago a €5,000 car repair took it down once.
    // This month too, as far as its days have passed: a payment that stayed away for weeks would count as stopped.
    const transactions = Array.from({ length: 14 }, (_, i) => i).flatMap((k) => {
      const m = d.addMonths(thisMonth, -k);
      const tx = (id: string, day: number, amount: number, description: string, counterpartyName: string) => ({
        externalId: `${id}-${k}`,
        accountRef: CURRENT,
        bookingDate: d.addDays(m, day),
        amount,
        description,
        counterpartyName,
      });
      return [
        tx('salary', 24, 300000, 'SALARIS', 'Werkgever Noord'),
        tx('rent', 0, -120000, 'HUUR WONING', 'Woonstichting'),
        tx('stream', 14, -1599, 'ABONNEMENT', 'Streamflix'),
        ...(k === 5 ? [tx('car', 9, -500000, 'REPARATIE AUTO', 'Garage Oost')] : []),
      ].filter((x) => x.bookingDate <= d.today());
    });
    await owner.ok('POST', '/api/transactions/batch', { transactions });
    series = ((await owner.ok('GET', '/api/recurring')) as typeof series).filter((s) => s.categoryId);
  });
  after(() => t?.close());

  test('average balance: the accounts in free to spend by default, savings too with all accounts', async () => {
    const own = await value('average_balance');
    assert.equal(await value('average_balance', { scope: 'free_to_spend' }), own);
    // The savings account has had €10,000 on it all month.
    assert.equal(await value('average_balance', { scope: 'all' }), own + 1000000);
    assert.equal(await error('average_balance', { scope: 'some' }), 'Choose which accounts');
  });

  test('balance trend: over 3 months by default, further back takes in the car repair', async () => {
    const three = await value('balance_trend');
    assert.equal(await value('balance_trend', { months: '3' }), three);
    // Three months of the usual €1,784.01 more a month (30-day averages, so not to the cent).
    assert.ok(Math.abs(three - 178401) < 20000, String(three));
    const six = await value('balance_trend', { months: '6' });
    assert.ok(six < three - 50000, `${six} vs ${three}`);
    // Savings that stayed the same do not change the trend.
    assert.equal(await value('balance_trend', { scope: 'all', months: '6' }), six);
    assert.equal(typeof (await value('balance_trend', { months: '12' })), 'number');
    assert.equal(await error('balance_trend', { months: '5' }), 'Choose how many months back');
  });

  test('fixed costs and regular income per month for chosen categories', async () => {
    const out = series.filter((s) => s.direction === 'out');
    const rent = out.find((s) => s.name.includes('Woonstichting')) ?? out.find((s) => Math.abs(s.amount) === 120000);
    assert.ok(rent, JSON.stringify(series));
    const stream = out.find((s) => s !== rent);
    assert.ok(stream && stream.categoryId !== rent.categoryId, 'the rent and the subscription have their own category');
    assert.equal(await value('fixed_costs'), 121599);
    assert.equal(await value('fixed_costs', { category: [rent.categoryId] }), 120000);
    assert.equal(await value('fixed_costs', { category: [rent.categoryId, stream.categoryId] }), 121599);
    const salary = series.find((s) => s.direction === 'in')!;
    assert.equal(await value('regular_income'), 300000);
    assert.equal(await value('regular_income', { category: [salary.categoryId] }), 300000);
    assert.equal(await value('regular_income', { category: [rent.categoryId] }), 0);
  });

  test('expected payments and income for chosen categories', async () => {
    const out = series.filter((s) => s.direction === 'out');
    const rent = out.find((s) => Math.abs(s.amount) === 120000)!;
    const window = 'next_90_days';
    const all = await value('expected_payments', { window });
    const onlyRent = await value('expected_payments', { window, category: [rent.categoryId] });
    // About three rents and three subscriptions ahead; the rent alone is a multiple of €1,200.
    assert.ok(onlyRent > 0 && onlyRent % 120000 === 0, String(onlyRent));
    assert.ok(all > onlyRent, `${all} vs ${onlyRent}`);
    assert.equal(await value('expected_payments', { window: 'next_90_days' }), all);
    assert.equal(await value('expected_income', { window, category: [rent.categoryId] }), 0);
    assert.ok((await value('expected_income', { window })) >= 300000);
  });
});
