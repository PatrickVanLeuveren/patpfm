/**
 * Fixed costs before they are a pattern, for *Usual spending per day* and free to spend, through the
 * API. An ordinary monthly pattern is only found after three payments, and one of a fixed cost after two
 * only until its third payment is late, so with two months of bank data the rent, a loan, an insurance
 * and a subscription are often no pattern yet: their categories (and a merchant marked as a
 * subscription) still make them fixed costs, so they never count as everyday spending.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000091';

describe('fixed costs that are no pattern yet', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let days: number[];
  const perDay = async (params: Record<string, string>) => {
    const r = await owner.ok('POST', '/api/calculations/preview', {
      graph: { nodes: [{ id: 'd', type: 'day_to_day', x: 0, y: 0, params }], edges: [], output: 'd' },
    });
    return (r.result as { value?: { value: number }; error?: string }).value!.value;
  };

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    const d = t.src.dates;
    const thisMonth = d.monthStart(d.today());
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 300000 }, 201);
    // Two full months of bank data: €20 of groceries a day, and two payments each of rent, a loan, an
    // insurance and the gym (a merchant marked as a subscription, in Hobbies and sport).
    const fixed: [string, number, string][] = [
      ['rent', 95000, 'VESTA WONEN HUUR'],
      ['loan', 15000, 'FLEXKREDIET NOORD AFLOSSING'],
      ['insurance', 4500, 'VERZEKERAAR UNIE WOONPAKKET'],
      ['gym', 2995, 'FITPOINT LIDMAATSCHAP'],
    ];
    const transactions = [];
    for (const k of [1, 2]) {
      const m = d.addMonths(thisMonth, -k);
      for (const [name, cents, description] of fixed)
        transactions.push({
          externalId: `${name}-${k}`,
          accountRef: CURRENT,
          bookingDate: d.addDays(m, 1),
          amount: -cents,
          description,
        });
      for (let day = m, n = 0; day < d.addMonths(m, 1); day = d.addDays(day, 1), n++)
        transactions.push({
          externalId: `shop-${k}-${n}`,
          accountRef: CURRENT,
          bookingDate: day,
          amount: -2000,
          description: 'BOODSCHAPPEN',
          counterpartyName: 'Supermarkt Plein',
        });
    }
    await owner.ok('POST', '/api/transactions/batch', { transactions });
    days = [1, 2].map((k) => {
      const m = d.addMonths(thisMonth, -k);
      return d.diffDays(d.addMonths(m, 1), m);
    });
  });
  after(() => t?.close());

  test('no ordinary patterns yet: two payments are only a pattern for a fixed cost whose third can still come', async () => {
    const patterns = (await owner.ok('GET', '/api/recurring')) as { seenTwice: boolean; status: string }[];
    assert.ok(
      patterns.every((p) => p.seenTwice && p.status === 'active'),
      JSON.stringify(patterns),
    );
  });

  test('usual spending per day: only the groceries', async () => {
    assert.equal(await perDay({}), 2000);
    const explain = await owner.ok('GET', '/api/free-to-spend/explain');
    assert.equal(explain.dayToDay.perDay, 2000);
  });

  test('fixed costs only: the rent, loan, insurance and gym; together with everyday spending all of it', async () => {
    const sum = days.reduce((s, x) => s + x, 0);
    const fixed = await perDay({ months: '3', spending: 'fixed', measure: 'average' });
    assert.equal(fixed, Math.round((2 * (95000 + 15000 + 4500 + 2995)) / sum));
    const everyday = await perDay({ months: '3', spending: 'day_to_day', measure: 'average' });
    assert.equal(everyday, 2000);
    const all = await perDay({ months: '3', spending: 'all', measure: 'average' });
    assert.equal(all, Math.round((2 * (95000 + 15000 + 4500 + 2995) + 2000 * sum) / sum));
  });
});
