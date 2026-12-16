/**
 * The subscriptions hub through the API: the list asks whether a subscription is still used, keeps
 * the answer and that it was cancelled, tells how to cancel in the user's language, and nudges when
 * a free trial is about to end and when a cancelled subscription is collected again.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Nudge, SubscriptionsAnswer } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const REF = 'NL91TEST0000000301';

describe('the subscriptions hub', { skip }, () => {
  let t: TestApp;
  let me: Client;
  let other: Client;
  let day: (n: number) => string;
  let n = 0;

  const hub = async (who: Client = me) => (await who.get('/api/subscriptions')) as SubscriptionsAnswer;
  const stream = async () => (await hub()).subscriptions.find((s) => s.name === 'StreamMax')!;
  /** Something comes in today, so the app brings the user up to date. */
  const somethingHappens = () =>
    me.ok('POST', '/api/transactions/batch', {
      transactions: [
        {
          externalId: `coffee-${++n}`,
          accountRef: REF,
          bookingDate: day(0),
          amount: -350,
          description: 'KOFFIEHUIS NOORD',
          counterpartyName: 'Koffiehuis Noord',
        },
      ],
    });
  const told = async (event: string) =>
    ((await me.get('/api/nudges')).items as Nudge[]).filter((x) => x.reason.event === event);

  before(async () => {
    t = await startApp();
    me = await signIn(t);
    other = (await addUser(t, me, 'noa')).client;
    const d = t.src.dates;
    day = (k) => d.addDays(d.today(), k);
    await me.ok('POST', '/api/accounts', { name: 'Current', ref: REF, type: 'current', balance: 150000 }, 201);
    await me.ok('POST', '/api/transactions/batch', {
      transactions: [-125, -95, -65, -35, -5].map((k) => ({
        externalId: `stream-${k}`,
        accountRef: REF,
        bookingDate: day(k),
        amount: -1399,
        description: 'SEPA INCASSO STREAMMAX ABO',
        counterpartyName: 'StreamMax',
      })),
    });
  });
  after(() => t?.close());

  test('a subscription asks whether it is still used and tells how to cancel', async () => {
    const s = await stream();
    assert.ok(s, 'StreamMax is a subscription');
    assert.deepEqual([s.used, s.ask, s.cancelledOn, s.paidAfterCancel], [null, true, null, null]);
    assert.match(s.cancel[0], /^Cancel in your account on their site/);
    assert.deepEqual((await hub()).unused, { count: 0, perYear: 0 });
  });

  test('"not really" counts it as unused with what cancelling saves; cancelling takes it off that count', async () => {
    const said = (await me.ok('PUT', `/api/subscriptions/${(await stream()).id}`, {
      used: 'no',
    })) as SubscriptionsAnswer;
    assert.deepEqual(said.unused, { count: 1, perYear: 12 * 1399 });
    const s = await stream();
    assert.deepEqual([s.used, s.ask], ['no', false]);
    const cancelled = (await me.ok('PUT', `/api/subscriptions/${s.id}`, { cancelled: true })) as SubscriptionsAnswer;
    assert.equal(cancelled.unused.count, 0);
    assert.equal((await stream()).cancelledOn, day(0));
  });

  test('another user cannot answer for it, and an answer that is neither yes nor no is refused', async () => {
    const id = (await stream()).id;
    await other.ok('PUT', `/api/subscriptions/${id}`, { used: 'yes' }, 404);
    assert.equal((await stream()).used, 'no');
    assert.equal((await me.ok('PUT', `/api/subscriptions/${id}`, { used: 'maybe' }, 400)).error, 'Say yes or no');
  });

  test('a cancelled subscription that is collected five weeks later is told once', async () => {
    const id = (await stream()).id;
    await somethingHappens();
    assert.equal((await told('cancelled_still_paid')).length, 0, 'cancelled today: nothing to tell yet');
    // As if it was cancelled fifty days ago: the test database holds only this user's answer for it.
    await t.pool.query(`UPDATE subscription_check SET cancelled_on = $2 WHERE series_id = $1`, [id, day(-50)]);
    assert.deepEqual((await stream()).paidAfterCancel, { date: day(-5), amount: 1399 });
    await somethingHappens();
    await somethingHappens();
    const nudges = await told('cancelled_still_paid');
    assert.equal(nudges.length, 1);
    assert.equal(nudges[0].title, 'StreamMax still collected €13.99 🧐');
  });

  test('a free trial is listed, told once when it ends within three days, and can be removed', async () => {
    assert.equal(
      (await me.ok('POST', '/api/subscriptions/trials', { name: 'Readly', endsOn: day(-1), amount: 999 }, 400)).error,
      'A trial that already ended cannot be added',
    );
    const added = (await me.ok(
      'POST',
      '/api/subscriptions/trials',
      { name: 'Readly', endsOn: day(2), amount: 999 },
      201,
    )) as SubscriptionsAnswer;
    assert.deepEqual(
      added.trials.map((x) => [x.name, x.daysLeft, x.cadence, x.perYear]),
      [['Readly', 2, 'monthly', 11988]],
    );
    await me.ok(
      'POST',
      '/api/subscriptions/trials',
      { name: 'Later', endsOn: day(20), amount: 500, cadence: 'yearly' },
      201,
    );
    await somethingHappens();
    await somethingHappens();
    const nudges = await told('trial_ending');
    assert.equal(nudges.length, 1);
    assert.equal(nudges[0].title, 'Your trial of Readly ends in 2 days ⏳');
    assert.match(nudges[0].body, /^After that it costs €9\.99 a month, €119\.88 a year\./);

    assert.deepEqual((await hub(other)).trials, []);
    const id = added.trials[0].id;
    await other.ok('DELETE', `/api/subscriptions/trials/${id}`, undefined, 404);
    await me.ok('DELETE', `/api/subscriptions/trials/${id}`);
    await me.ok('DELETE', `/api/subscriptions/trials/${id}`, undefined, 404);
    assert.deepEqual(
      (await hub()).trials.map((x) => x.name),
      ['Later'],
    );
  });

  test('how to cancel comes in Dutch for a Dutch user', async () => {
    await me.ok('PUT', '/api/language', { language: 'nl' });
    assert.match((await stream()).cancel[0], /^Zeg op in je account op hun site/);
    await me.ok('PUT', '/api/language', { language: 'en' });
  });
});
