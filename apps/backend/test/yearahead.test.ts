import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIFE_PLANS, resolveChanges } from '../src/lifeplans.js';
import { monthsAhead } from '../src/yearahead.js';

test('the monthly changes of a plan: from the day plus the months they wait, own amounts first', () => {
  const baby = resolveChanges('baby', '2027-03-10', { childcare: -45_000 }, { all: 0, rent: 0 });
  assert.deepEqual(
    baby.map((c) => [c.key, c.amount, c.from, c.every, c.own]),
    [
      ['baby_costs', -25_000, '2027-03-10', 1, false],
      ['child_benefit', 28_000, '2027-06-10', 3, false],
      ['childcare', -45_000, '2027-07-10', 1, true],
    ],
  );
  // Worked out from the user's own housing payments: half of all of them, or the whole rent.
  const together = resolveChanges('living_together', '2027-01-01', {}, { all: 140_000, rent: 110_000 });
  assert.equal(together.find((c) => c.key === 'shared_housing')!.amount, 70_000);
  const home = resolveChanges('home_bought', '2027-01-01', {}, { all: 140_000, rent: 110_000 });
  assert.deepEqual(
    home.map((c) => [c.key, c.amount, c.from]),
    [
      ['mortgage', -130_000, '2027-01-01'],
      ['rent', 110_000, '2027-02-01'],
      ['owner_costs', -25_000, '2027-01-01'],
      ['life_insurance', -2_000, '2027-01-01'],
    ],
  );
  // Worked out elsewhere (a home worked out under What you can borrow): before the example, after an own amount.
  const worked = { mortgage: { amount: -95_000, why: 'Worked out' }, life_insurance: { amount: -1_500, why: 'Quote' } };
  const planned = resolveChanges('home_bought', '2027-01-01', { life_insurance: 1_800 }, { all: 0, rent: 0 }, worked);
  assert.deepEqual(
    planned.filter((c) => c.key !== 'rent' && c.key !== 'owner_costs').map((c) => [c.key, c.amount, c.why, c.own]),
    [
      ['mortgage', -95_000, 'Worked out', false],
      ['life_insurance', -1_800, LIFE_PLANS.home_bought.changes[3].why, true],
    ],
  );
  // An own amount is taken by its size: a cost stays a cost.
  const care = resolveChanges('baby', '2027-03-10', { childcare: 45_000 }, { all: 0, rent: 0 })[2];
  assert.deepEqual([care.amount, care.way], [-45_000, 'out']);
  assert.equal(together[0].way, 'in');
  // An own amount of 0 switches a change off.
  assert.equal(resolveChanges('home_bought', '2027-01-01', { rent: 0 }, { all: 1, rent: 1 })[1].amount, 0);
  assert.deepEqual(resolveChanges('wedding', '2027-01-01', {}, { all: 0, rent: 0 }), []);
  for (const plan of Object.values(LIFE_PLANS))
    for (const c of plan.changes) assert.ok(c.why.length > 20 && c.after >= 0, c.key);
});

test('the year ahead: a usual month, with the plan changes from their month on', () => {
  const change = { eventId: 'e', icon: '👶' };
  const months = monthsAhead('2027-01-15', { income: 300_000, fixedCosts: 120_000, perDay: 2_000 }, [
    { ...change, key: 'baby_costs', name: 'Nappies', amount: -25_000, from: '2027-03-10', every: 1 },
    { ...change, key: 'child_benefit', name: 'Child benefit', amount: 28_000, from: '2027-06-10', every: 3 },
  ]);
  assert.equal(months.length, 12);
  assert.equal(months[0].month, '2027-01-01');
  // January: 31 days of €20 day-to-day.
  assert.equal(months[0].dayToDay, 62_000);
  assert.equal(months[0].usual, 300_000 - 120_000 - 62_000);
  assert.equal(months[0].leftOver, months[0].usual);
  assert.deepEqual(months[1].plans, []);
  assert.deepEqual(
    months[2].plans.map((p) => p.key),
    ['baby_costs'],
  );
  assert.equal(months[2].leftOver, months[2].usual - 25_000);
  // Child benefit in June, September and December.
  assert.deepEqual(
    months.filter((m) => m.plans.some((p) => p.key === 'child_benefit')).map((m) => m.month),
    ['2027-06-01', '2027-09-01', '2027-12-01'],
  );
  assert.equal(months[5].leftOver, months[5].usual - 25_000 + 28_000);
});
