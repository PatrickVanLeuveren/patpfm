import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeFreeToSpend, projectBalance } from '../src/budget.js';
import { addMonths } from '../src/dates.js';
import { cleanDescriptor } from '../src/enrich.js';
import { dayToDayFromMonths, projectSeries } from '../src/forecast.js';
import { detectSeries } from '../src/recurring.js';
import { generateDemoTransactions } from '../src/seed.js';

const monthly = (n: number, amount: (i: number) => number, start = '2026-01-05') =>
  Array.from({ length: n }, (_, i) => ({ id: String(i), date: addMonths(start, i), amount: amount(i) }));

test('descriptor cleaning removes terminal noise', () => {
  assert.equal(cleanDescriptor('BEA NR:44812 09.12 Supermarkt Plein PAS012'), 'SUPERMARKT PLEIN');
});

test('addMonths clamps to month end', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
});

test('monthly payments are detected with next date and amount', () => {
  const s = detectSeries(monthly(6, () => -2995), '2026-06-10')!;
  assert.equal(s.cadence, 'monthly');
  assert.equal(s.status, 'active');
  assert.equal(s.nextExpected, '2026-07-05');
  assert.equal(s.amountExpected, 2995);
});

test('a price increase moves the expected amount', () => {
  const s = detectSeries(monthly(8, (i) => (i < 5 ? -1199 : -1399)), '2026-08-10')!;
  assert.equal(s.amountExpected, 1399);
});

test('irregular shopping is not a series', () => {
  const dates = ['2026-01-03', '2026-01-07', '2026-01-20', '2026-02-02', '2026-02-04', '2026-03-15'];
  assert.equal(detectSeries(dates.map((date, i) => ({ id: String(i), date, amount: -4000 - i * 500 })), '2026-03-20'), null);
});

test('a series without payments for one and a half cycle has ended', () => {
  assert.equal(detectSeries(monthly(6, () => -299), '2026-09-01')!.status, 'ended');
});

test('two varying yearly payments stay a candidate', () => {
  const s = detectSeries([{ id: 'a', date: '2025-07-08', amount: -95000 }, { id: 'b', date: '2026-07-08', amount: -125000 }], '2026-12-01')!;
  assert.equal(s.status, 'candidate');
});

test('an overdue payment is expected during the grace period and missed after it', () => {
  const s = { id: 's', accountId: 'a', cadence: 'monthly' as const, direction: 'out' as const, amountExpected: 2995, amountMin: 2995, amountMax: 2995, nextExpected: '2026-12-05', confidence: 1 };
  assert.equal(projectSeries(s, '2026-12-07', 3)[0].status, 'expected');
  const late = projectSeries(s, '2026-12-09', 3);
  assert.equal(late[0].status, 'missed');
  assert.deepEqual([late[1].date, late[1].status, late[1].amount], ['2027-01-05', 'expected', -2995]);
});

test('free to spend follows the formula and ignores missed and later items', () => {
  const f = computeFreeToSpend({
    today: '2026-12-09', balance: 184250, periodEnd: '2026-12-24', dayToDayPerDay: 5000, goals: 0, buffer: 10000,
    items: [
      { date: '2026-12-20', amount: 29150, status: 'expected' },
      { date: '2026-12-12', amount: -1399, status: 'expected' },
      { date: '2026-12-05', amount: -2995, status: 'missed' },
      { date: '2026-12-24', amount: 328000, status: 'expected' },
      { date: '2026-12-25', amount: -18900, status: 'expected' },
    ],
  });
  assert.equal(f.daysLeft, 15);
  assert.equal(f.amount, 184250 + 29150 - 1399 - 15 * 5000 - 10000);
  assert.equal(f.perDay, Math.round(f.amount / 15));
});

test('day-to-day level is the median month, so one expensive month does not move it', () => {
  assert.equal(dayToDayFromMonths([{ total: 150000, days: 30 }, { total: 155000, days: 31 }, { total: 400000, days: 31 }]), 5000);
});

test('balance projection applies items on their day', () => {
  const p = projectBalance('2026-12-09', 1000, [{ date: '2026-12-10', amount: -300, status: 'expected' }], 100, 2);
  assert.deepEqual(p.map((x) => x.balance), [1000, 600, 500]);
});

test('demo data is deterministic and two years deep', () => {
  const a = generateDemoTransactions('2026-12-09');
  assert.deepEqual(a, generateDemoTransactions('2026-12-09'));
  assert.ok(a.length > 1000 && a[0].bookingDate <= '2024-12-31');
});
