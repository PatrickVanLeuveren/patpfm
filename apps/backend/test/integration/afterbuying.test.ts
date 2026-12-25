/**
 * After buying a home through the API: the mortgage and the term life insurance worked out before
 * buying are filled in once their payments show, and the plan's points are done once they are in the app.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('after buying a home', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let on: string;
  const CURRENT = 'NL91TEST0000000077';
  const series = async (name: RegExp) =>
    ((await owner.get('/api/recurring')) as { id: string; name: string }[]).find((s) => name.test(s.name))!;
  const checks = async () =>
    ((await owner.get('/api/life-events')).events as { kind: string; checks: { key: string; done: boolean }[] }[]).find(
      (e) => e.kind === 'home_bought',
    )!.checks;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    const d = t.src.dates;
    const thisMonth = d.monthStart(d.today());
    // Bought four months ago: since then a monthly payment to the lender and a premium to an insurer.
    on = d.addDays(d.addMonths(thisMonth, -4), -5);
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 300000 }, 201);
    // This month too, as far as its days have passed: a payment that stayed away for weeks would count as stopped.
    const transactions = [0, 1, 2, 3, 4].flatMap((k) => {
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
        tx('salary', 24, 420000, 'SALARIS', 'Werkgever Noord'),
        tx('lender', 1, -134000, 'HYPOTHEEK TERMIJN', 'Hypotheekbank Noord'),
        tx('premium', 3, -1800, 'PREMIE OVERLIJDENSRISICO', 'Levensverzekering Zuid'),
        tx('health', 5, -14500, 'PREMIE ZORG', 'Zorgverzekeraar Oost'),
      ].filter((x) => x.bookingDate <= d.today());
    });
    await owner.ok('POST', '/api/transactions/batch', { transactions });
    const { refreshAll } = await import('../../src/recompute.js');
    await refreshAll('day_passed', (e) => {
      throw e;
    });
    const { id } = await owner.ok('POST', '/api/life-events', { kind: 'home_bought', on }, 201);
    await owner.ok('PUT', `/api/life-events/${id}/purchase`, {
      price: 35_000_000,
      income: 6_000_000,
      partnerIncome: 3_000_000,
      ratePct: 4,
      fixedYears: 10,
      label: 'a_b',
      starter: true,
      premium: 1_800,
    });
  });
  after(() => t?.close());

  test('the mortgage is filled in from what was worked out, minus the payments since', async () => {
    const lender = await series(/Hypotheekbank/);
    const s = await owner.get(`/api/recurring/${lender.id}/prediction?as=mortgage`);
    assert.equal(s.suggest, 'mortgage');
    const plan = s.fromPlan as {
      type: string;
      balance: number;
      ratePct: number;
      fixedUntil: string;
      homeValue: number;
    };
    assert.deepEqual([plan.type, plan.ratePct, plan.homeValue], ['annuity', 4, 35_000_000]);
    assert.equal(plan.fixedUntil, t.src.dates.addMonths(on, 120));
    // Four payments made: a little less than the loan of €350,000.
    assert.ok(plan.balance < 35_000_000 && plan.balance > 34_500_000, String(plan.balance));
    assert.ok(!(await checks()).find((k) => k.key === 'mortgage')!.done);
    await owner.ok('PUT', `/api/recurring/${lender.id}/product`, {
      kind: 'mortgage',
      facts: { type: 'annuity', balance: plan.balance, ratePct: 4, fixedUntil: plan.fixedUntil, homeValue: 35_000_000 },
      example: false,
    });
    // In the app: done in the plan.
    assert.ok((await checks()).find((k) => k.key === 'mortgage')!.done);
  });

  test('the premium is offered as the term life insurance, and once added it is done', async () => {
    const start = (await owner.get('/api/products/start?kind=insurance')) as {
      homeBought: string;
      likely: { name: string }[];
    };
    assert.equal(start.homeBought, on);
    assert.ok(start.likely.some((p) => /Levensverzekering/.test(p.name)));
    assert.ok(!start.likely.some((p) => /Hypotheekbank/.test(p.name)));
    const premium = await series(/Levensverzekering/);
    const s = await owner.get(`/api/recurring/${premium.id}/prediction?as=insurance`);
    assert.equal(s.suggest, 'insurance');
    assert.deepEqual(s.lifeFromPlan, { insured: 35_000_000, years: 30, premium: 1_800, example: false });
    await owner.ok('PUT', `/api/recurring/${premium.id}/product`, {
      kind: 'insurance',
      facts: { covers: ['life'], renewsOn: null, deductible: null, newPremium: null, newFrom: null },
      example: false,
    });
    assert.ok((await checks()).find((k) => k.key === 'life_insurance')!.done);
    // Covered now: another insurance is not asked about as the term life insurance.
    const health = await series(/Zorgverzekeraar/);
    const other = await owner.get(`/api/recurring/${health.id}/prediction`);
    assert.deepEqual([other.suggest, other.lifeFromPlan], ['insurance', null]);
  });
});
