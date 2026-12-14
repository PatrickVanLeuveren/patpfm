/**
 * What a nudge offers to do, through the API. A nudge that asks for money to move carries the
 * payment with its own numbers (who, from and to which account, how much), so the app opens Pay
 * filled in and the user only checks and confirms. A nudge about a goal or a loan part opens its
 * screen at it. The data is made through the API; the day starts
 * the way the scheduler starts it, with `refreshAll('day_passed')`.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000021';
const SAVINGS = 'NL91TEST0000000022';
/** The account the request is paid back to, at another bank, with a valid check digit. */
const NOOR = 'NL91ABNA0417164300';

interface Action {
  label: string;
  screen: string;
  item?: string;
  payment?: Record<string, unknown>;
}
const nudge = async (who: Client, title: RegExp) => {
  const items = (await who.get('/api/nudges')).items as { title: string; actions: Action[] }[];
  const n = items.find((x) => title.test(x.title));
  assert.ok(n, `a nudge like ${title}: ${items.map((x) => x.title).join(' | ')}`);
  return n;
};

describe('nudge actions', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let sam: Client;
  /** Kim has a goal that falls behind and a mortgage whose fixed rate ends in two months. */
  let kim: Client;
  let bike: string;
  let lender: string;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    const d = t.src.dates;
    const today = d.today();
    const current = (
      await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 10000 }, 201)
    ).id;
    const savings = (
      await owner.ok('POST', '/api/accounts', { name: 'Savings', ref: SAVINGS, type: 'savings', balance: 500000 }, 201)
    ).id;
    // Tomorrow €150 leaves the current account, which holds €100.
    await owner.ok(
      'POST',
      '/api/payments',
      {
        key: randomUUID(),
        fromId: current,
        toAccountId: savings,
        amount: 15000,
        description: 'Holiday pot',
        schedule: { start: d.addDays(today, 1), cadence: 'monthly' },
      },
      201,
    );

    // Noor asks Sam, another user of the app, to pay back half of a pizza, due today.
    await owner.ok('POST', '/api/accounts', { name: 'Noor', ref: NOOR, type: 'current' }, 201);
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        {
          externalId: 'pizza',
          accountRef: NOOR,
          bookingDate: today,
          amount: -4000,
          description: 'PIZZERIA',
          counterpartyName: 'Pizzeria',
        },
      ],
    });
    const pizza = (await owner.get('/api/transactions?q=PIZZERIA')).items[0];
    const split = await owner.ok('PUT', `/api/transactions/${pizza.id}/split`, {
      shares: [{ name: 'Sam', amount: 2000, iban: null }],
      expectedOn: today,
      note: 'Pizza night',
    });
    const { link } = await owner.ok('POST', `/api/payment-requests/${split.shares[0].id}/link`, { fromName: 'Noor' });
    sam = (await addUser(t, owner, 'sam')).client;
    const added = await sam.call('POST', `${new URL(link.url).pathname}/add`, {});
    assert.equal(added.statusCode, 303, added.body);

    kim = (await addUser(t, owner, 'kim')).client;
    const KIM = 'NL91TEST0000000023';
    await kim.ok('POST', '/api/accounts', { name: 'Current', ref: KIM, type: 'current', balance: 400000 }, 201);
    // Saving for a bike since half a year, nothing put aside yet: it falls behind.
    bike = (
      await kim.ok(
        'POST',
        '/api/goals',
        { name: 'Bike', targetAmount: 120000, startDate: d.addMonths(today, -6), targetDate: d.addMonths(today, 6) },
        201,
      )
    ).id;
    const thisMonth = d.monthStart(today);
    await kim.ok('POST', '/api/transactions/batch', {
      transactions: [1, 2, 3, 4].map((k) => ({
        externalId: `lender-${k}`,
        accountRef: KIM,
        bookingDate: d.addDays(d.addMonths(thisMonth, -k), 1),
        amount: -98000,
        description: 'HYPOTHEEK TERMIJN',
        counterpartyName: 'Hypotheekbank Noord',
      })),
    });
    lender = ((await kim.get('/api/recurring')) as { id: string; name: string }[]).find((x) =>
      /Hypotheekbank/.test(x.name),
    )!.id;
    await kim.ok('PUT', `/api/recurring/${lender}/product`, {
      kind: 'mortgage',
      facts: { type: 'annuity', balance: 20_000_000, ratePct: 2, fixedUntil: d.addMonths(today, 2) },
      example: false,
    });

    const { refreshAll } = await import('../../src/recompute.js');
    await refreshAll('day_passed', (e) => {
      throw e;
    });
  });
  after(() => t?.close());

  test('a nudge about a goal opens Goals at that goal', async () => {
    const n = await nudge(kim, /^Bike is falling behind/);
    assert.deepEqual(n.actions, [{ label: 'Adjust your goal', screen: 'goals', item: bike }]);
  });

  test('a nudge about a loan part opens Mortgage at that part', async () => {
    const n = await nudge(kim, /^Your fixed rate ends on/);
    assert.deepEqual(n.actions, [{ label: 'See your mortgage', screen: 'mortgage', item: lender }]);
    // The loan part on the Mortgage page has the same id, so the app finds its row.
    const parts = (await kim.get('/api/mortgage')).parts as { id: string }[];
    assert.ok(parts.some((p) => p.id === lender));
  });

  test('a scheduled payment that will not fit offers to add exactly what is short', async () => {
    const n = await nudge(owner, /^Tomorrow €150\.00 to Savings does not fit/);
    assert.deepEqual(n.actions, [
      {
        label: 'Add €50.00',
        screen: 'pay',
        payment: { iban: CURRENT, amount: 5000, description: 'For Savings tomorrow' },
      },
      { label: 'Pause or move it', screen: 'pay', item: 'scheduled' },
    ]);
  });

  test('a request someone sent offers the payment it asks for', async () => {
    const n = await nudge(sam, /^Pay back Noor\?/);
    assert.deepEqual(n.actions, [
      {
        label: 'Pay it',
        screen: 'pay',
        payment: { iban: NOOR, name: 'Noor', amount: 2000, description: 'Share of Pizza night' },
      },
    ]);
  });

  test('a measure opens the screen of its widget', async () => {
    // The current account dips below zero tomorrow: the measure's own rule speaks up.
    const n = await nudge(owner, /below zero/);
    assert.deepEqual(n.actions, [{ label: 'See how to prevent it', screen: 'outlook' }]);
  });

  test('one user cannot act on the nudge of another', async () => {
    const own = (await sam.get('/api/nudges')).items as { id: string }[];
    assert.ok(own.length);
    await owner.ok('POST', `/api/nudges/${own[0].id}/acted`, undefined, 404);
    await sam.ok('POST', `/api/nudges/${own[0].id}/acted`);
  });
});
