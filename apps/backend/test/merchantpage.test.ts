/** The page of a merchant as pure logic: the last months, and the totals from what was paid per month. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastMonths, totals } from '../src/merchantpage.js';

test('the last months run back over the turn of the year', () => {
  assert.deepEqual(lastMonths('2026-12-15', 3), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(lastMonths('2027-02-01', 4), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.equal(lastMonths('2026-12-15', 12)[0], '2026-01');
  assert.equal(lastMonths('2027-01-31', 12)[0], '2026-02');
});

test('totals: this month, this year, last year, and the average over twelve months', () => {
  const t = totals('2027-02-10', [
    { month: '2027-02', amount: 1000, count: 1, received: 0 },
    { month: '2027-01', amount: 3000, count: 2, received: 500 },
    { month: '2026-12', amount: 2000, count: 1, received: 0 },
    { month: '2026-02', amount: 9000, count: 3, received: 700 }, // last year, and more than twelve months back
  ]);
  assert.equal(t.year, 2027);
  assert.equal(t.thisMonth, 1000);
  assert.equal(t.thisYear, 4000);
  assert.equal(t.lastYear, 11000);
  assert.equal(t.average, 1500, '6000 over 4 payments in the twelve months');
  assert.equal(t.received, 500);
  assert.equal(t.months.length, 12);
  assert.deepEqual(t.months[11], { month: '2027-02', amount: 1000, count: 1 });
  assert.deepEqual(t.months[0], { month: '2026-03', amount: 0, count: 0 });
});

test('nothing paid: zeros and no average', () => {
  const t = totals('2026-12-15', []);
  assert.equal(t.thisMonth, 0);
  assert.equal(t.thisYear, 0);
  assert.equal(t.average, null);
  assert.ok(t.months.every((m) => m.amount === 0 && m.count === 0));
});
