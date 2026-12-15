/** The student travel product and the tax return as pure logic. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { studentTravel, taxReturn, type ReminderFacts } from '../src/reminders.js';

const facts = (over: Partial<ReminderFacts> = {}): ReminderFacts => ({
  financeLast: null,
  financeCount: 0,
  publicTransportPerMonth: 0,
  salaryLastYear: 0,
  salaryMonthsLastYear: 0,
  wholeLastYear: false,
  answers: {},
  ...over,
});

test('without student finance the travel product is not for this user', () => {
  assert.equal(studentTravel(facts({ publicTransportPerMonth: 90_00 }), '2026-12-15').status, 'not_applicable');
});

test('student finance that stopped: stop the product, from 45 days after the last payment', () => {
  const f = facts({ financeLast: '2026-09-24', financeCount: 4 });
  assert.equal(studentTravel(f, '2026-11-07').status, 'not_applicable');
  const late = studentTravel(f, '2026-11-09');
  assert.equal(late.status, 'possible');
  assert.equal(late.label, 'Stop it in time');
  assert.match(late.why, /September 2026/);
  assert.match(late.url, /stopzetten/);
  // One payment is not student finance that came every month.
  assert.equal(studentTravel({ ...f, financeCount: 1 }, '2026-12-15').status, 'not_applicable');
});

test('student finance that comes in and public transport that is paid: worth checking, no more', () => {
  const f = facts({ financeLast: '2026-11-24', financeCount: 6 });
  assert.equal(studentTravel({ ...f, publicTransportPerMonth: 39_99 }, '2026-12-15').status, 'not_applicable');
  const paying = studentTravel({ ...f, publicTransportPerMonth: 62_00 }, '2026-12-15');
  assert.equal(paying.status, 'check');
  assert.match(paying.why, /€62 a month/);
});

test('the tax return shows from 1 March until 30 April, only with salary last year', () => {
  const f = facts({ salaryLastYear: 30_000_00, salaryMonthsLastYear: 12, wholeLastYear: true });
  assert.equal(taxReturn(f, '2027-02-28').status, 'not_applicable');
  assert.equal(taxReturn(f, '2027-03-01').status, 'check');
  assert.equal(taxReturn(f, '2027-04-30').status, 'check');
  assert.equal(taxReturn(f, '2027-05-01').status, 'not_applicable');
  assert.equal(taxReturn(facts(), '2027-03-15').status, 'not_applicable');
  assert.equal(taxReturn(f, '2027-03-15').name, 'Tax return 2026');
  assert.equal(taxReturn(f, '2027-03-15').label, 'Open until 1 May');
});

test('a side job or part of a year at work: money may come back', () => {
  const side = taxReturn(
    facts({ salaryLastYear: 6_500_00, salaryMonthsLastYear: 12, wholeLastYear: true }),
    '2027-03-15',
  );
  assert.equal(side.status, 'possible');
  assert.equal(side.label, 'You may get money back');
  assert.match(side.why, /€6,500 of salary/);
  const part = taxReturn(
    facts({ salaryLastYear: 20_000_00, salaryMonthsLastYear: 7, wholeLastYear: true }),
    '2027-03-15',
  );
  assert.equal(part.status, 'possible');
  assert.match(part.why, /7 of the 12 months/);
  // Bank data that starts halfway the year says nothing about the months before it.
  const unknown = taxReturn(
    facts({ salaryLastYear: 20_000_00, salaryMonthsLastYear: 7, wholeLastYear: false }),
    '2027-03-15',
  );
  assert.equal(unknown.status, 'check');
});

test('an answer is carried on the line', () => {
  const f = facts({ salaryLastYear: 30_000_00, salaryMonthsLastYear: 12, answers: { tax_return: 'applied' } });
  assert.equal(taxReturn(f, '2027-03-15').answer, 'applied');
});
