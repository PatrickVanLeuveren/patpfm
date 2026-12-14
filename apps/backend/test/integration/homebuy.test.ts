/**
 * Buying a home worked out through the API: what you can borrow, the costs, the own money and the
 * monthly costs, kept on the life event; the goal for the costs of buying and the mortgage and term
 * life insurance every month (and in the year ahead) follow it, until it is cleared.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

interface Change {
  key: string;
  amount: number;
  why: string;
  own: boolean;
}
interface Event {
  id: string;
  goals: { key: string; amount: number; why: string }[];
  changes: Change[];
  purchase: null | { price: number; partnerIncome: number | null; result: Result };
}
interface Result {
  loan: number;
  limitedBy: string;
  nhg: boolean;
  ownMoney: number;
  costs: { total: number; transferTax: number };
  monthly: { gross: number; net: number };
  lifeInsurance: { insured: number; premium: number; example: boolean };
}

describe('buying a home worked out', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let d: TestApp['src']['dates'];
  let id: string;
  const event = async () => ((await owner.get('/api/life-events')).events as Event[]).find((e) => e.id === id)!;
  const input = {
    price: 30_000_000,
    income: 5_000_000,
    partnerIncome: null,
    ratePct: 4,
    fixedYears: 10,
    label: 'unknown',
    starter: false,
    premium: null,
  };

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    d = t.src.dates;
    ({ id } = await owner.ok('POST', '/api/life-events', { kind: 'home_bought', on: d.addMonths(d.today(), 6) }, 201));
  });
  after(() => t?.close());

  test('until it is worked out, the plan has its examples', async () => {
    const e = await event();
    assert.equal(e.purchase, null);
    assert.equal(e.goals.find((g) => g.key === 'buying_costs')!.amount, 1_500_000);
    assert.equal(e.changes.find((c) => c.key === 'mortgage')!.amount, -130_000);
    assert.equal(e.changes.find((c) => c.key === 'life_insurance')!.amount, -2_000);
  });

  test('worked out: the answer, and the plan and the year ahead follow it', async () => {
    // An own amount for the mortgage set before gives way to what is worked out.
    await owner.ok('PATCH', `/api/life-events/${id}`, { changes: { mortgage: 100_000 } });
    const answer = (await owner.ok('PUT', `/api/life-events/${id}/purchase`, input)) as {
      price: number;
      result: Result;
    };
    const r = answer.result;
    assert.equal(answer.price, 30_000_000);
    assert.deepEqual([r.loan, r.limitedBy, r.nhg], [19_720_000, 'income', true]);
    assert.equal(r.ownMoney, 30_000_000 - r.loan + r.costs.total);
    assert.ok(r.monthly.net < r.monthly.gross);

    const e = await event();
    assert.deepEqual(e.purchase!.result, r);
    const goal = e.goals.find((g) => g.key === 'buying_costs')!;
    assert.equal(goal.amount, r.ownMoney);
    assert.match(goal.why, /^Worked out under What you can borrow/);
    const mortgage = e.changes.find((c) => c.key === 'mortgage')!;
    assert.deepEqual([mortgage.amount, mortgage.own], [-r.monthly.net, false]);
    assert.match(mortgage.why, /€197,200 at 4% over 30 years/);
    assert.equal(e.changes.find((c) => c.key === 'life_insurance')!.amount, -r.lifeInsurance.premium);

    const year = (await owner.get('/api/outlook/year')) as { changes: { key: string; amount: number }[] };
    assert.equal(year.changes.find((c) => c.key === 'mortgage')!.amount, -r.monthly.net);

    // A quote for the insurance and a second income.
    const again = (await owner.ok('PUT', `/api/life-events/${id}/purchase`, {
      ...input,
      partnerIncome: 3_000_000,
      premium: 1_400,
    })) as { partnerIncome: number; result: Result };
    assert.equal(again.partnerIncome, 3_000_000);
    assert.ok(again.result.loan > r.loan);
    assert.deepEqual([again.result.lifeInsurance.premium, again.result.lifeInsurance.example], [1_400, false]);
    assert.equal((await event()).changes.find((c) => c.key === 'life_insurance')!.amount, -1_400);
  });

  test('what is wrong is refused, and only a home is worked out', async () => {
    const low = await owner.ok('PUT', `/api/life-events/${id}/purchase`, { ...input, price: 500 }, 400);
    assert.deepEqual(low, { error: 'Fill in the price of the home, from €10,000 to €5,000,000', field: 'price' });
    const years = await owner.ok('PUT', `/api/life-events/${id}/purchase`, { ...input, fixedYears: 7 }, 400);
    assert.equal(years.field, 'fixedYears');
    const { id: baby } = await owner.ok(
      'POST',
      '/api/life-events',
      { kind: 'baby', on: d.addMonths(d.today(), 3) },
      201,
    );
    const notHome = await owner.ok('PUT', `/api/life-events/${baby}/purchase`, input, 400);
    assert.equal(notHome.error, 'What you can borrow is worked out for buying a home only');
    await owner.ok('PUT', `/api/life-events/00000000-0000-4000-8000-000000000000/purchase`, input, 404);
  });

  test('cleared: back to the examples', async () => {
    await owner.ok('DELETE', `/api/life-events/${id}/purchase`);
    const e = await event();
    assert.equal(e.purchase, null);
    assert.equal(e.goals.find((g) => g.key === 'buying_costs')!.amount, 1_500_000);
    assert.equal(e.changes.find((c) => c.key === 'mortgage')!.amount, -130_000);
  });
});
