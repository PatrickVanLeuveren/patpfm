/** The allowances check as pure logic: what is said per allowance from what the bank data shows. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowanceCheck, FIGURES, figuresFor, LIKELY_BELOW, type AllowanceFacts } from '../src/allowances.js';

const Y2026 = FIGURES.find((f) => f.year === 2026)!;
const facts = (over: Partial<AllowanceFacts> = {}): AllowanceFacts => ({
  incomePerYear: 24_000_00,
  assets: 3_000_00,
  partner: false,
  paysHealthInsurance: true,
  rentPerMonth: 750_00,
  rentLooksLikeRoom: false,
  paysMortgage: false,
  childcarePerMonth: 0,
  received: {},
  receivedUnnamed: false,
  answers: {},
  ...over,
});
const status = (f: AllowanceFacts) => Object.fromEntries(allowanceCheck(f, Y2026).items.map((i) => [i.kind, i.status]));

test('a low income, rent and a health insurance without allowances: care and rent are possible', () => {
  const c = allowanceCheck(facts(), Y2026);
  assert.deepEqual(status(facts()), { care: 'possible', rent: 'possible', childcare: 'not_applicable' });
  assert.equal(c.open, 2);
  assert.equal(c.items[0].maxPerMonth, 129_00);
  assert.match(c.items[0].why, /€40,857/);
});

test('an allowance that comes in is received, whatever the income', () => {
  const c = allowanceCheck(facts({ incomePerYear: 60_000_00, received: { care: 123_00 } }), Y2026);
  assert.equal(c.items[0].status, 'received');
  assert.equal(c.items[0].receivedPerMonth, 123_00);
  assert.equal(c.items[1].status, 'unlikely');
  assert.equal(c.open, 0);
});

test('the income after tax against the limit before tax: well below, in between, at or above', () => {
  const limit = Y2026.care.income.single;
  assert.equal(status(facts({ incomePerYear: Math.floor(limit * LIKELY_BELOW) - 1 })).care, 'possible');
  assert.equal(status(facts({ incomePerYear: Math.ceil(limit * LIKELY_BELOW) })).care, 'check');
  assert.equal(status(facts({ incomePerYear: limit - 1 })).care, 'check');
  assert.equal(status(facts({ incomePerYear: limit })).care, 'unlikely');
  // Without a full month of bank data nothing is called possible on income.
  assert.equal(status(facts({ incomePerYear: null })).care, 'check');
  assert.equal(status(facts({ incomePerYear: null })).rent, 'check');
});

test('with a partner the limits for two count', () => {
  const income = 45_000_00;
  assert.equal(status(facts({ incomePerYear: income })).care, 'unlikely');
  assert.equal(status(facts({ incomePerYear: income, partner: true })).care, 'check');
  assert.equal(allowanceCheck(facts({ partner: true }), Y2026).items[0].maxPerMonth, 246_00);
});

test('savings above the limit: unlikely, with the limit of that allowance', () => {
  // Between the two limits: too much for rent allowance, not for care allowance.
  assert.deepEqual(status(facts({ assets: 50_000_00 })), {
    care: 'possible',
    rent: 'unlikely',
    childcare: 'not_applicable',
  });
  assert.equal(status(facts({ assets: 150_000_00 })).care, 'unlikely');
  assert.equal(status(facts({ assets: 70_000_00, partner: true })).rent, 'possible');
});

test('what is not paid is not applicable; a mortgage is no rent', () => {
  const s = status(facts({ paysHealthInsurance: false, rentPerMonth: 0, paysMortgage: true }));
  assert.deepEqual(s, { care: 'not_applicable', rent: 'not_applicable', childcare: 'not_applicable' });
  assert.match(allowanceCheck(facts({ rentPerMonth: 0, paysMortgage: true }), Y2026).items[1].why, /mortgage/);
});

test('a rent that looks like a room is worth checking, never called possible', () => {
  const c = allowanceCheck(facts({ rentPerMonth: 565_00, rentLooksLikeRoom: true }), Y2026);
  assert.equal(c.items[1].status, 'check');
  assert.match(c.items[1].why, /room/);
});

test('childcare is possible at every income', () => {
  assert.equal(status(facts({ childcarePerMonth: 900_00, incomePerYear: 90_000_00 })).childcare, 'possible');
});

test('money from the Tax Office that names no allowance: nothing is called possible', () => {
  const c = allowanceCheck(facts({ receivedUnnamed: true, childcarePerMonth: 900_00 }), Y2026);
  assert.deepEqual(
    c.items.map((i) => i.status),
    ['check', 'check', 'check'],
  );
  assert.match(c.items[0].why, /does not say which/);
});

test('an answer closes the item without changing its status', () => {
  const c = allowanceCheck(facts({ answers: { care: 'applied', rent: 'not_for_me' } }), Y2026);
  assert.equal(c.items[0].status, 'possible');
  assert.equal(c.items[0].answer, 'applied');
  assert.equal(c.open, 0);
});

test('a year without figures yet uses the latest year known', () => {
  assert.equal(figuresFor('2026-03-01').year, 2026);
  assert.equal(figuresFor('2031-03-01').year, FIGURES.at(-1)!.year);
  assert.equal(figuresFor('2020-03-01').year, FIGURES[0].year);
});
