/**
 * Two payments of a fixed cost or a steady income make a pattern, through the API. Rent, an insurance, a
 * loan or a salary paid twice a month apart, of nearly the same amount, is predicted for the next month
 * and marked "seen twice". Other payments still need three. A third payment that does not come is never
 * reported as missed: the pattern stops quietly once it is more than five days late.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

interface Pattern {
  id: string;
  name: string;
  direction: string;
  cadence: string;
  status: string;
  occurrences: number;
  amount: number;
  nextExpected: string;
  seenTwice: boolean;
}
interface Item {
  seriesId: string | null;
  date: string;
  status: string;
  seenTwice: boolean;
}

const RENT = 'VESTA WONEN HUUR';
const INSURANCE = 'VERZEKERAAR UNIE WOONPAKKET';
const LOAN = 'FLEXKREDIET NOORD AFLOSSING';
const SALARY = 'EMPLOYER BV SALARIS';

describe('two payments of a fixed cost or a salary', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let late: Client;
  let d: TestApp['src']['dates'];
  /** The last of two payments a month apart whose next one is due `days` days ago (negative: ahead). */
  let lastFor: (days: number[]) => string;

  before(async () => {
    t = await startApp();
    d = t.src.dates;
    owner = await signIn(t);
    lastFor = (days) => {
      const today = d.today();
      for (let back = 20; back <= 45; back++) {
        const last = d.addDays(today, -back);
        if (days.includes(d.diffDays(today, d.addMonths(last, 1)))) return last;
      }
      throw new Error(`no last payment with the next one ${days.join(' or ')} days ago`);
    };
    const pay = (account: string, id: string, bookingDate: string, amount: number, description: string) => ({
      externalId: id,
      accountRef: account,
      bookingDate,
      amount,
      description,
    });

    // The owner: the rent and the salary paid twice, the next ones still to come; a hairdresser twice (no
    // fixed cost); an insurance twice, at amounts more than a tenth apart; and twice a bike sold (income,
    // but no salary).
    await owner.ok(
      'POST',
      '/api/accounts',
      { name: 'Current', ref: 'NL91TEST0000000201', type: 'current', balance: 300000 },
      201,
    );
    const last = d.addDays(d.today(), -25);
    const first = d.addMonths(last, -1);
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        pay('NL91TEST0000000201', 'rent-1', first, -95000, RENT),
        pay('NL91TEST0000000201', 'rent-2', last, -95000, RENT),
        pay('NL91TEST0000000201', 'hair-1', first, -3500, 'KAPSALON STUDIO KNIP'),
        pay('NL91TEST0000000201', 'hair-2', last, -3500, 'KAPSALON STUDIO KNIP'),
        pay('NL91TEST0000000201', 'ins-1', first, -4500, INSURANCE),
        pay('NL91TEST0000000201', 'ins-2', last, -5500, INSURANCE),
        pay('NL91TEST0000000201', 'salary-1', d.addDays(first, 2), 280000, SALARY),
        pay('NL91TEST0000000201', 'salary-2', d.addDays(last, 2), 280000, SALARY),
        pay('NL91TEST0000000201', 'sold-1', first, 15000, 'VERKOOP TWEEDEHANDS FIETS'),
        pay('NL91TEST0000000201', 'sold-2', last, 15000, 'VERKOOP TWEEDEHANDS FIETS'),
      ],
    });

    // Someone whose third rent is ten days late, whose third loan payment is a few days late, and whose
    // insurance (paid three times) did not come in either. They report a payment as missed the day after.
    late = (await addUser(t, owner, 'late')).client;
    await late.ok('PATCH', '/api/preferences', { missedGraceDays: 0 });
    await late.ok(
      'POST',
      '/api/accounts',
      { name: 'Current', ref: 'NL91TEST0000000202', type: 'current', balance: 300000 },
      201,
    );
    const rent = lastFor([10, 11, 12]);
    const loan = lastFor([2, 3, 4, 5]);
    const insurance = lastFor([10, 11, 12]);
    await late.ok('POST', '/api/transactions/batch', {
      transactions: [
        pay('NL91TEST0000000202', 'rent-1', d.addMonths(rent, -1), -95000, RENT),
        pay('NL91TEST0000000202', 'rent-2', rent, -95000, RENT),
        pay('NL91TEST0000000202', 'loan-1', d.addMonths(loan, -1), -15000, LOAN),
        pay('NL91TEST0000000202', 'loan-2', loan, -15000, LOAN),
        pay('NL91TEST0000000202', 'ins-1', d.addMonths(insurance, -2), -4500, INSURANCE),
        pay('NL91TEST0000000202', 'ins-2', d.addMonths(insurance, -1), -4500, INSURANCE),
        pay('NL91TEST0000000202', 'ins-3', insurance, -4500, INSURANCE),
      ],
    });
  });
  after(() => t?.close());

  test('the rent is a monthly pattern after two payments, marked seen twice', async () => {
    const patterns = (await owner.get('/api/recurring')) as Pattern[];
    assert.deepEqual(
      patterns.map((p) => [p.direction, p.amount]).sort(),
      [
        ['in', 280000],
        ['out', 95000],
      ],
      `only the rent and the salary: ${JSON.stringify(patterns.map((p) => p.name))}`,
    );
    const rent = patterns.find((p) => p.direction === 'out')!;
    assert.equal(rent.cadence, 'monthly');
    assert.equal(rent.status, 'active');
    assert.equal(rent.occurrences, 2);
    assert.equal(rent.amount, 95000);
    assert.equal(rent.seenTwice, true);
    assert.equal(rent.nextExpected, d.addMonths(d.addDays(d.today(), -25), 1));
    const prediction = await owner.get(`/api/recurring/${rent.id}/prediction`);
    assert.equal(prediction.seenTwice, true);
  });

  test('the salary is a monthly pattern after two payments, and free to spend runs until it', async () => {
    const salary = ((await owner.get('/api/recurring')) as Pattern[]).find((p) => p.direction === 'in')!;
    assert.equal(salary.cadence, 'monthly');
    assert.equal(salary.status, 'active');
    assert.equal(salary.seenTwice, true);
    assert.equal(salary.nextExpected, d.addMonths(d.addDays(d.addDays(d.today(), -25), 2), 1));
    const home = await owner.get('/api/home');
    assert.equal(home.freeToSpend.periodEnd, salary.nextExpected);
  });

  test('the next rent is under the bills on the way, marked seen twice', async () => {
    const rent = ((await owner.get('/api/recurring')) as Pattern[]).find((p) => p.direction === 'out')!;
    const home = await owner.get('/api/home');
    const item = (home.upcoming as Item[]).find((i) => i.seriesId === rent.id);
    assert.ok(item, 'the next rent is on the way');
    assert.equal(item.date, rent.nextExpected);
    assert.equal(item.seenTwice, true);
  });

  test('a third payment that breaks the rhythm ends the pattern', async () => {
    const rent = ((await owner.get('/api/recurring')) as Pattern[]).find((p) => p.direction === 'out')!;
    // Twelve days after the second: no monthly rhythm any more.
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        {
          externalId: 'rent-3',
          accountRef: 'NL91TEST0000000201',
          bookingDate: d.addDays(d.today(), -13),
          amount: -95000,
          description: RENT,
        },
      ],
    });
    const after = ((await owner.get('/api/recurring')) as Pattern[]).find((p) => p.id === rent.id)!;
    assert.equal(after.status, 'ended');
    const home = await owner.get('/api/home');
    assert.equal(
      (home.upcoming as Item[]).some((i) => i.seriesId === rent.id),
      false,
    );
  });

  test('a third payment that is late is never reported as missed', async () => {
    const patterns = (await late.get('/api/recurring')) as Pattern[];
    // The rent stopped before it began; the loan waits a few more days for its third payment.
    assert.equal(
      patterns.find((p) => p.amount === 95000),
      undefined,
    );
    const loan = patterns.find((p) => p.amount === 15000);
    assert.ok(loan, 'the loan is still a pattern');
    assert.equal(loan.status, 'active');
    assert.equal(loan.seenTwice, true);
    const insurance = patterns.find((p) => p.amount === 4500)!;
    assert.equal(insurance.seenTwice, false);

    // Only the insurance, paid three times, is missed, and only it gets a nudge.
    const home = await late.get('/api/home');
    assert.deepEqual(
      (home.missed as Item[]).map((i) => i.seriesId),
      [insurance.id],
    );
    assert.equal(
      (home.upcoming as Item[]).some((i) => i.seriesId === loan.id && i.date < d.today()),
      false,
      'the late loan payment is not shown as still coming either',
    );
    const nudges = ((await late.get('/api/nudges')).items as { title: string }[]).filter((n) =>
      /didn't come in/.test(n.title),
    );
    assert.equal(nudges.length, 1, JSON.stringify(nudges));
  });
});
