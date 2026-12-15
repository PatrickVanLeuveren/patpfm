/** What the app proposes: a later date for a goal that is behind, the category that grew most, and a careful month. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { laterDate } from '../src/goals.js';
import { incomeRhythm } from '../src/income.js';
import { grewMost } from '../src/nextstep.js';

test('a goal that is behind: the day it is reached at the pace so far', () => {
  // €1,200 in a year; after half a year €300 is saved where €600 would be on schedule.
  const g = { target: 120_000, balance: 30_000, startDate: '2026-01-01' as const, targetDate: '2027-01-01' as const };
  // €300 in 181 days; €900 to go takes three times as long: 543 days from today.
  assert.equal(laterDate(g, '2026-07-01'), '2027-12-26');
  // On schedule: nothing to move.
  assert.equal(laterDate({ ...g, balance: 60_000 }, '2026-07-01'), null);
  // Nothing saved yet: by what is set aside each month, or no date when that is nothing either.
  assert.equal(laterDate({ ...g, balance: 0 }, '2026-07-01'), null);
  assert.equal(laterDate({ ...g, balance: 0, monthlyReservation: 5_000 }, '2026-07-01'), '2028-07-01');
  // What was there at the start is not pace.
  assert.equal(laterDate({ ...g, startBalance: 30_000 }, '2026-07-01'), null);
});

test('the category that grew most: only one the user spent in before, and by €20 or more', () => {
  assert.equal(grewMost([]), null);
  assert.equal(grewMost([{ categoryId: 'a', now: 11_000, usual: 10_000 }]), null, 'grew by €10');
  assert.equal(grewMost([{ categoryId: 'a', now: 30_000, usual: 0 }]), null, 'new spending has no usual to go back to');
  assert.deepEqual(
    grewMost([
      { categoryId: 'a', now: 14_000, usual: 10_000 },
      { categoryId: 'b', now: 30_000, usual: 21_000 },
      { categoryId: 'c', now: 5_000, usual: 20_000 },
    ]),
    { categoryId: 'b', now: 30_000, usual: 21_000 },
  );
});

test('a careful month: the lowest of the months, against what a month costs', () => {
  const months = [180_000, 90_000, 260_000, 150_000].map((income, i) => ({
    month: `2026-0${i + 1}-01` as const,
    income,
  }));
  const r = incomeRhythm(months, 140_000, 10_000);
  assert.deepEqual([r.average, r.lowest, r.highest, r.careful], [170_000, 90_000, 260_000, 90_000]);
  assert.equal(r.varies, true);
  assert.equal(r.carefulLeaves, -50_000);
  assert.equal(r.suggestedBuffer, 50_000);
  // A buffer that already covers it: nothing to propose.
  assert.equal(incomeRhythm(months, 140_000, 50_000).suggestedBuffer, null);
  // A steady salary does not vary; two months are too few to name a careful month.
  const steady = incomeRhythm(
    months.map((m) => ({ ...m, income: 250_000 })),
    140_000,
    0,
  );
  assert.deepEqual([steady.varies, steady.carefulLeaves, steady.suggestedBuffer], [false, 110_000, null]);
  const short = incomeRhythm(months.slice(0, 2), 140_000, 0);
  assert.deepEqual([short.careful, short.varies, short.suggestedBuffer], [null, false, null]);
});
