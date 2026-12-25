/**
 * The year ahead through the API: a usual month from the user's regular income, recurring payments
 * and day-to-day spending, and the monthly changes of their life events from their first day on.
 * Changes worked out from the user's own housing payments, own amounts, and changes that have
 * already started (no longer counted).
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000044';

interface Change {
  key: string;
  amount: number;
  from: string;
  every: number;
  own: boolean;
  ahead: boolean;
}
interface Month {
  month: string;
  income: number;
  fixedCosts: number;
  dayToDay: number;
  plans: { key: string; amount: number }[];
  usual: number;
  leftOver: number;
}

describe('the year ahead', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let d: TestApp['src']['dates'];
  const year = async () => (await owner.get('/api/outlook/year')) as { months: Month[]; changes: Change[] };
  const event = async (id: string) =>
    ((await owner.get('/api/life-events')).events as { id: string; changes: Change[] }[]).find((e) => e.id === id)!;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    d = t.src.dates;
    const thisMonth = d.monthStart(d.today());
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 400000 }, 201);
    // Six months of salary, rent and energy: the rent and energy are the housing payments.
    // This month too, as far as its days have passed: a payment that stayed away for weeks would count as stopped.
    const transactions = Array.from({ length: 7 }, (_, i) => i).flatMap((k) => {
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
        tx('salary', 24, 280000, 'SALARIS', 'Werkgever Noord'),
        tx('rent', 0, -110000, 'WOONSTAD HUUR', 'Woonstad Housing'),
        tx('energy', 6, -12000, 'NOORDENERGIE TERMIJN', 'NoordEnergie'),
      ].filter((x) => x.bookingDate <= d.today());
    });
    await owner.ok('POST', '/api/transactions/batch', { transactions });
  });
  after(() => t?.close());

  test('without life events: twelve usual months', async () => {
    const { months, changes } = await year();
    assert.equal(months.length, 12);
    assert.equal(months[0].month, d.monthStart(d.today()));
    assert.deepEqual(changes, []);
    for (const m of months) {
      assert.equal(m.income, 280000);
      assert.equal(m.fixedCosts, 122000);
      assert.deepEqual(m.plans, []);
      assert.equal(m.usual, m.income - m.fixedCosts - m.dayToDay);
      assert.equal(m.leftOver, m.usual);
    }
  });

  test('moving in together: half the housing costs from the day on, with own amounts', async () => {
    const on = d.addMonths(d.today(), 2);
    const { id } = await owner.ok('POST', '/api/life-events', { kind: 'living_together', on }, 201);
    const e = await event(id);
    const shared = e.changes.find((c) => c.key === 'shared_housing')!;
    // Half of the rent and the energy.
    assert.deepEqual([shared.amount, shared.from, shared.own, shared.ahead], [61000, on, false, true]);
    const { months } = await year();
    const first = months.findIndex((m) => m.month === d.monthStart(on));
    assert.ok(first >= 2);
    assert.deepEqual(months[first - 1].plans, []);
    assert.ok(months[first].plans.some((p) => p.key === 'shared_housing' && p.amount === 61000));
    assert.equal(months[11].leftOver, months[11].usual + months[11].plans.reduce((s, p) => s + p.amount, 0));

    await owner.ok('PATCH', `/api/life-events/${id}`, { changes: { shared_bills: 5000 } });
    const bills = (await event(id)).changes.find((c) => c.key === 'shared_bills')!;
    assert.deepEqual([bills.amount, bills.own], [5000, true]);
    // Setting one keeps the other.
    await owner.ok('PATCH', `/api/life-events/${id}`, { changes: { shared_housing: 0 } });
    const both = (await event(id)).changes;
    assert.deepEqual(
      both.map((c) => [c.key, c.amount]),
      [
        ['shared_housing', 0],
        ['shared_bills', 5000],
      ],
    );
    // Switched off: not counted any more.
    assert.ok(!(await year()).months.some((m) => m.plans.some((p) => p.key === 'shared_housing')));

    const unknown = await owner.ok('PATCH', `/api/life-events/${id}`, { changes: { childcare: -1000 } }, 400);
    assert.equal(unknown.error, 'Unknown change of the plan');
    const tooMuch = await owner.ok('PATCH', `/api/life-events/${id}`, { changes: { shared_bills: 9_000_000 } }, 400);
    assert.equal(tooMuch.error, 'Fill in an amount per month of at most €20,000');
    await owner.ok('DELETE', `/api/life-events/${id}`);
  });

  test('a baby born last month: what has started is no longer counted, what is ahead is', async () => {
    const on = d.addMonths(d.today(), -1);
    const { id } = await owner.ok('POST', '/api/life-events', { kind: 'baby', on }, 201);
    const e = await event(id);
    assert.deepEqual(
      e.changes.map((c) => [c.key, c.ahead]),
      [
        ['baby_costs', false],
        ['child_benefit', true],
        ['childcare', true],
      ],
    );
    const { months, changes } = await year();
    assert.deepEqual(
      changes.map((c) => c.key),
      ['child_benefit', 'childcare'],
    );
    const benefit = months.filter((m) => m.plans.some((p) => p.key === 'child_benefit')).map((m) => m.month);
    // Every quarter from its first month.
    const firstBenefit = d.monthStart(d.addMonths(on, 3));
    assert.deepEqual(
      benefit,
      [0, 3, 6, 9].map((k) => d.addMonths(firstBenefit, k)).filter((m) => m <= months[11].month),
    );
    assert.ok(!months.some((m) => m.plans.some((p) => p.key === 'baby_costs')));
  });
});
