/**
 * What follows from a transfer's outcome, through the API. The bank's answer arrives on the result
 * feed; the part of the app that asked for the transfer acts on it: a payday closes and fills the
 * goals, a scheduled payment is reported as paid or moves on to its next date, a bill that was to be
 * covered is open again. Only a transfer that none of them asked for gets the general message.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { type Client, PASSWORD, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000011';
const SAVINGS = 'NL91TEST0000000012';
/** An account at another bank, with a valid check digit. */
const LANDLORD = 'NL91ABNA0417164300';

describe('transfer outcomes', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let today: string;
  let current: string;
  let savings: string;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    const d = t.src.dates;
    today = d.today();
    current = (await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current' }, 201)).id;
    savings = (
      await owner.ok(
        'POST',
        '/api/accounts',
        { name: 'Savings', ref: SAVINGS, type: 'savings', balance: 1_000_000 },
        201,
      )
    ).id;
    // Six months of salary, each month most of it to rent, so the current account stays modest.
    const items: Record<string, unknown>[] = [];
    for (let i = 6; i >= 1; i--) {
      const m = d.addMonths(today, -i);
      items.push({
        externalId: `salary-${i}`,
        accountRef: CURRENT,
        bookingDate: m,
        amount: 250000,
        description: 'SALARIS EMPLOYER BV',
        counterpartyName: 'EMPLOYER BV',
      });
      items.push({
        externalId: `rent-${i}`,
        accountRef: CURRENT,
        bookingDate: d.addDays(m, 10),
        amount: -230000,
        description: 'HUUR WOONSTAD',
        counterpartyName: 'WOONSTAD',
      });
    }
    await owner.ok('POST', '/api/transactions/batch', { historical: true, transactions: items });
  });
  after(async () => {
    // The emulated payment service looks at each request about a second after it was sent (and leaves
    // these alone: they are not from made-up accounts). Let it finish before the database goes.
    await new Promise((done) => setTimeout(done, 1500));
    await t?.close();
  });

  const results = (...records: Record<string, unknown>[]) =>
    owner.ok('POST', '/api/feeds/transfer-results', { records });
  const titles = async () => ((await owner.get('/api/nudges')).items as { title: string }[]).map((n) => n.title);
  interface Action {
    label: string;
    screen: string;
    item?: string;
    payment?: { from?: string; iban?: string; name?: string; amount?: number; description?: string };
  }
  /** The nudge whose title matches, with what it offers to do. */
  const nudge = async (title: RegExp) => {
    const items = (await owner.get('/api/nudges')).items as {
      id: string;
      title: string;
      state: string;
      actions: Action[];
    }[];
    const n = items.find((x) => title.test(x.title));
    assert.ok(n, `a nudge like ${title}: ${items.map((x) => x.title).join(' | ')}`);
    return n;
  };
  const transfers = async () =>
    (await owner.get('/api/transfers')).transfers as {
      id: string;
      purpose: string;
      status: string;
      scheduledId: string | null;
    }[];

  test('an executed transfer for a payday closes the payday and fills the goals', async () => {
    await owner.ok(
      'POST',
      '/api/goals',
      {
        name: 'Holiday',
        targetAmount: 300000,
        targetDate: t.src.dates.addMonths(today, 12),
        monthlyReservation: 25000,
      },
      201,
    );
    // The salary of this month opens a payday with the goal's monthly amount.
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        {
          externalId: 'salary-0',
          accountRef: CURRENT,
          bookingDate: today,
          amount: 250000,
          description: 'SALARIS EMPLOYER BV',
          counterpartyName: 'EMPLOYER BV',
        },
      ],
    });
    const before = await owner.get('/api/set-aside');
    assert.equal(before.payday?.status, 'open', 'the salary opened a payday');
    assert.equal(before.payday.total, 25000);

    const { transferId } = await owner.ok(
      'POST',
      `/api/set-aside/payday/${before.payday.id}`,
      { action: 'transfer' },
      202,
    );
    assert.equal((await owner.get('/api/set-aside')).payday.status, 'open', 'the payday waits for the outcome');
    assert.equal((await results({ requestId: transferId, eventId: 'payday-executed', status: 'EXECUTED' })).applied, 1);

    const afterwards = await owner.get('/api/set-aside');
    assert.equal(afterwards.payday.status, 'done');
    assert.equal(afterwards.payday.decidedBy, 'transfer');
    const goal = ((await owner.get('/api/goals')).goals as { name: string; balance: number }[]).find(
      (g) => g.name === 'Holiday',
    );
    assert.equal(goal?.balance, 25000, 'the planned amount went to the goal');
  });

  test('a scheduled payment the bank refused moves on to its next date and says so itself', async () => {
    const { scheduled } = await owner.ok(
      'POST',
      '/api/payments',
      {
        key: randomUUID(),
        fromId: current,
        toAccountId: savings,
        amount: 5000,
        description: 'Monthly savings',
        schedule: { start: today, cadence: 'monthly' },
      },
      201,
    );
    const asked = (await transfers()).find((x) => x.scheduledId === scheduled.id);
    assert.ok(asked, 'the first date, today, was asked for at once');
    assert.equal(
      (
        await results({
          requestId: asked.id,
          eventId: 'scheduled-rejected',
          status: 'REJECTED',
          reasonText: 'Not enough money.',
        })
      ).applied,
      1,
    );

    const order = ((await owner.get('/api/payments')).scheduled as { id: string; nextDate: string }[]).find(
      (x) => x.id === scheduled.id,
    );
    assert.equal(order?.nextDate, t.src.dates.addMonths(today, 1), 'this date is skipped');
    const sent = await titles();
    assert.ok(
      sent.some((x) => /^Scheduled €50\.00 to Savings did not go through/.test(x)),
      `the scheduled payment's own message: ${sent.join(' | ')}`,
    );
    assert.ok(
      !sent.some((x) => /^Your transfer of €50\.00 didn't go through/.test(x)),
      'not the general message as well',
    );
    // Paying it by hand takes the same payment, filled in: nothing to type.
    assert.deepEqual((await nudge(/^Scheduled €50\.00 to Savings/)).actions, [
      {
        label: 'Pay it now',
        screen: 'pay',
        payment: { from: current, iban: SAVINGS, amount: 5000, description: 'Monthly savings' },
      },
    ]);
  });

  test('a scheduled payment the bank carried out is reported as paid', async () => {
    const { scheduled } = await owner.ok(
      'POST',
      '/api/payments',
      {
        key: randomUUID(),
        fromId: current,
        toAccountId: savings,
        amount: 1500,
        schedule: { start: today, cadence: 'weekly' },
      },
      201,
    );
    const asked = (await transfers()).find((x) => x.scheduledId === scheduled.id)!;
    assert.equal(
      (await results({ requestId: asked.id, eventId: 'scheduled-executed', status: 'EXECUTED' })).applied,
      1,
    );
    assert.deepEqual(
      (await nudge(/^€15\.00 to Savings paid as planned/)).actions,
      [],
      'a payment that went through needs nothing done',
    );
  });

  test('a cover for a bill that failed opens the bill again, with its own message', async () => {
    // Tomorrow's rent is more than the current account holds: covering asks the savings account for the rest.
    const balance = ((await owner.get('/api/accounts')) as { ref: string; balance: number }[]).find(
      (a) => a.ref === CURRENT,
    )!.balance;
    await owner.ok(
      'POST',
      '/api/payments',
      {
        key: randomUUID(),
        fromId: current,
        name: 'Landlord',
        iban: LANDLORD,
        amount: balance + 30000,
        description: 'Rent',
        schedule: { start: t.src.dates.addDays(today, 1), cadence: 'monthly' },
        password: PASSWORD,
        acceptName: true,
      },
      201,
    );
    await owner.ok('PUT', '/api/bill-cover', { enabled: true, accountId: savings, leadDays: 2 });
    const cover = (await transfers()).find((x) => x.purpose === 'bill_cover');
    assert.ok(cover, 'a transfer to cover the bill was asked for');
    assert.equal((await results({ requestId: cover.id, eventId: 'cover-failed', status: 'FAILED' })).applied, 1);

    const recent = (await owner.get('/api/bill-cover')).recent as { outcome: string; reason: string | null }[];
    assert.deepEqual(
      recent.map((r) => [r.outcome, r.reason]),
      [['not_possible', 'failed']],
    );
    const sent = await titles();
    assert.ok(
      sent.some((x) => /does not fit your balance/.test(x)),
      `the bill's own message: ${sent.join(' | ')}`,
    );
    assert.ok(
      !sent.some((x) => /^Your transfer of €300\.00 didn't go through/.test(x)),
      'not the general message as well',
    );
    // Moving it by hand: what is short, from the account that was to cover it, into the bill's account.
    const [move, ...rest] = (await nudge(/does not fit your balance/)).actions;
    assert.equal(rest.length, 0);
    assert.equal(move.screen, 'pay');
    assert.match(move.label, /^Move €/);
    assert.equal(move.payment?.from, savings);
    assert.equal(move.payment?.iban, CURRENT);
    assert.ok((move.payment?.amount ?? 0) > 0, 'the amount that is short');
    assert.match(move.payment?.description ?? '', /^Cover for /);
  });

  test('a transfer nobody follows gets the general message', async () => {
    const { id } = await owner.ok(
      'POST',
      '/api/payments',
      { key: randomUUID(), fromId: current, toAccountId: savings, amount: 2000 },
      202,
    );
    assert.equal(
      (await results({ requestId: id, eventId: 'own-failed', status: 'FAILED', reasonText: 'The bank is closed.' }))
        .applied,
      1,
    );
    const failed = await nudge(/^Your transfer of €20\.00 didn't go through/);
    assert.deepEqual(failed.actions, [
      { label: 'Try again', screen: 'pay', payment: { from: current, iban: SAVINGS, amount: 2000 } },
    ]);
    assert.equal(
      (await results({ requestId: id, eventId: 'own-failed', status: 'FAILED' })).duplicates,
      1,
      'the same answer twice changes nothing',
    );

    // Following the action counts as acting on the nudge; it stays in the inbox.
    assert.deepEqual(await owner.ok('POST', `/api/nudges/${failed.id}/acted`), { ok: true });
    assert.equal((await nudge(/^Your transfer of €20\.00 didn't go through/)).state, 'acted');
    await owner.ok('POST', `/api/nudges/${randomUUID()}/acted`, undefined, 404);
    await owner.ok('POST', '/api/nudges/not-an-id/acted', undefined, 404);
  });

  test('a nudge from before nudges had actions gets those of its event', async () => {
    const { id } = (await nudge(/^Your transfer of €20\.00 didn't go through/)) as { id: string };
    await t.pool.query(`UPDATE nudge SET action = NULL WHERE id = $1`, [id]);
    assert.deepEqual((await nudge(/^Your transfer of €20\.00 didn't go through/)).actions, [
      { label: 'Try again', screen: 'pay' },
    ]);
  });
});
