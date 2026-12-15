/** "Can I afford this?": the verdict from the predicted balance, the room on a day, and free to spend. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { affordCheck } from '../src/afford.js';

const base = {
  today: '2026-03-02' as const,
  balance: 100_000,
  // Rent on the 10th, salary on the 25th.
  items: [
    { date: '2026-03-10' as const, amount: -60_000, status: 'expected' },
    { date: '2026-03-25' as const, amount: 200_000, status: 'expected' },
  ],
  perDay: 1_000,
  buffer: 10_000,
  freeToSpend: { amount: 7_000, periodEnd: '2026-03-25' as const },
};

test('afford: yes when the lowest balance from that day on stays above the buffer', () => {
  // Without it the lowest is the day before the salary: 100,000 - 60,000 - 22 days of 1,000 = 18,000.
  const a = affordCheck({ ...base, amount: 5_000, on: '2026-03-05' });
  assert.deepEqual(a.lowestWithout, { date: '2026-03-24', balance: 18_000 });
  assert.deepEqual(a.lowest, { date: '2026-03-24', balance: 13_000 });
  assert.equal(a.verdict, 'yes');
  assert.equal(a.room, 8_000);
  assert.equal(a.withinFreeToSpend, true);
});

test('afford: tight below the buffer, no below zero', () => {
  const tight = affordCheck({ ...base, amount: 12_000, on: '2026-03-05' });
  assert.equal(tight.verdict, 'tight');
  assert.equal(tight.lowest.balance, 6_000);
  // It fits the balance, but not free to spend, which keeps money apart for goals and bills.
  assert.equal(tight.withinFreeToSpend, false);
  assert.equal(tight.freeToSpend, 7_000);
  assert.equal(affordCheck({ ...base, amount: 20_000, on: '2026-03-05' }).verdict, 'no');
});

test('afford: a day after the income counts only what comes after it', () => {
  const a = affordCheck({ ...base, amount: 150_000, on: '2026-03-26' });
  // The dip before the salary is not the payment's doing: the lowest is looked for from the 26th on.
  assert.ok(a.lowestWithout.date >= '2026-03-26');
  assert.equal(a.freeToSpend, null);
  assert.equal(a.withinFreeToSpend, null);
  assert.equal(a.verdict, 'yes');
  assert.equal(a.lowest.balance, a.lowestWithout.balance - 150_000);
});

test('afford: without a buffer set, above zero is yes', () => {
  assert.equal(affordCheck({ ...base, buffer: 0, amount: 17_000, on: '2026-03-05' }).verdict, 'yes');
});
