/**
 * *Usual spending per day* in a calculation, through the API: over how many full months, a typical
 * month or the average, and which spending (day-to-day, fixed costs, all, essentials or the rest).
 * Without settings it is what free to spend uses: day-to-day spending in a typical month of the last six.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000041';

describe('usual spending per day', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  const perDay = async (params: Record<string, string>) => {
    const r = await owner.ok('POST', '/api/calculations/preview', {
      graph: { nodes: [{ id: 'd', type: 'day_to_day', x: 0, y: 0, params }], edges: [], output: 'd' },
    });
    return r.result as { value?: { value: number }; error?: string };
  };
  let days: number[];

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    const d = t.src.dates;
    const thisMonth = d.monthStart(d.today());
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 500000 }, 201);
    // Twelve full months: rent every month (a pattern, a fixed cost), groceries each month, and a
    // holiday in the month just past.
    const transactions = Array.from({ length: 12 }, (_, i) => i + 1).flatMap((k) => {
      const m = d.addMonths(thisMonth, -k);
      return [
        {
          externalId: `rent-${k}`,
          accountRef: CURRENT,
          bookingDate: d.addDays(m, 1),
          amount: -120000,
          description: 'HUUR WONING',
          counterpartyName: 'Woonstichting',
        },
        // Groceries: three times a month, changing amounts, €310 in all: not a pattern.
        ...[
          [4, 9000 + k * 137],
          [12 + (k % 3), 12000 - k * 211],
          [21, 31000 - (9000 + k * 137) - (12000 - k * 211)],
        ].map(([day, cents], n) => ({
          externalId: `shop-${k}-${n}`,
          accountRef: CURRENT,
          bookingDate: d.addDays(m, day),
          amount: -cents,
          description: 'BOODSCHAPPEN',
          counterpartyName: 'Supermarkt Plein',
        })),
        ...(k === 1
          ? [
              {
                externalId: 'trip',
                accountRef: CURRENT,
                bookingDate: d.addDays(m, 12),
                amount: -150000,
                description: 'REISBUREAU',
                counterpartyName: 'Reisbureau Zon',
              },
            ]
          : []),
      ];
    });
    await owner.ok('POST', '/api/transactions/batch', { transactions });
    days = [1, 2, 3].map((k) => {
      const m = d.addMonths(thisMonth, -k);
      return d.diffDays(d.addMonths(m, 1), m);
    });
  });
  after(() => t?.close());

  test('without settings: day-to-day spending in a typical month, rent left out', async () => {
    const r = await perDay({});
    // Rent is a pattern by now; six months of €310 of groceries, one with a €1,500 trip: the median is a usual month.
    assert.ok(r.value, r.error);
    const usual = await perDay({ months: '6', measure: 'median', spending: 'day_to_day' });
    assert.equal(r.value.value, usual.value!.value);
    assert.ok(r.value.value > 950 && r.value.value < 1100, String(r.value.value));
  });

  test('the average counts the expensive month; three months back weighs it more', async () => {
    const median = (await perDay({ months: '3' })).value!.value;
    const average = (await perDay({ months: '3', measure: 'average' })).value!.value;
    const sum = days.reduce((s, x) => s + x, 0);
    assert.equal(average, Math.round((3 * 31000 + 150000) / sum));
    assert.ok(average > median);
  });

  test('fixed costs only, and all spending', async () => {
    const fixed = (await perDay({ months: '3', spending: 'fixed', measure: 'average' })).value!.value;
    const sum = days.reduce((s, x) => s + x, 0);
    assert.equal(fixed, Math.round((3 * 120000) / sum));
    const all = (await perDay({ months: '3', spending: 'all', measure: 'average' })).value!.value;
    assert.equal(all, Math.round((3 * 151000 + 150000) / sum));
  });

  test('a setting that does not exist is an error, not a guess', async () => {
    assert.match((await perDay({ months: '5' })).error ?? '', /months/);
    assert.match((await perDay({ spending: 'fun' })).error ?? '', /spending/);
  });
});
