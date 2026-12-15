/**
 * Challenges, through the API: what is offered follows from the user's own money, a challenge is
 * lost on the payment that breaks it and won once its days have passed, both with a nudge, the
 * streak counts the wins in a row, and a challenge is its user's alone.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { ChallengesAnswer, Nudge } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000101';
const SAVINGS = 'NL91TEST0000000102';
const OTHERS = 'NL91TEST0000000103';

describe('challenges', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let day: (n: number) => string;

  const book = (externalId: string, n: number, amount: number, name: string, accountRef = CURRENT) => ({
    externalId,
    accountRef,
    bookingDate: day(n),
    amount,
    description: name.toUpperCase(),
    counterpartyName: name,
  });
  const batch = (...transactions: ReturnType<typeof book>[]) =>
    owner.ok('POST', '/api/transactions/batch', { transactions });
  const state = async (who: Client = owner) => (await who.get('/api/challenges')) as ChallengesAnswer;
  const told = async (who: Client = owner) =>
    ((await who.get('/api/nudges')).items as Nudge[])
      .filter((n) => /^(You made it|Not this time)/.test(n.title))
      .map((n) => n.title)
      .sort();

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    const d = t.src.dates;
    day = (n) => d.addDays(d.today(), n);
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 500000 }, 201);
    await owner.ok('POST', '/api/accounts', { name: 'Savings', ref: SAVINGS, type: 'savings', balance: 100000 }, 201);
    await other.ok('POST', '/api/accounts', { name: 'Current', ref: OTHERS, type: 'current', balance: 500000 }, 201);
    // Seven weeks of €20 every other day, the last one nine days ago: €480 in eight weeks, €60 a week.
    await batch(...Array.from({ length: 24 }, (_, i) => book(`home-${i}`, -9 - i * 2, -2000, `Shop ${i}`)));
  });
  after(() => t?.close());

  test('what is offered follows from the money: a usual week, and savings to save to', async () => {
    const mine = await state();
    assert.deepEqual(
      mine.offers.map((o) => [o.kind, o.target]),
      [
        ['no_spend_weekend', null],
        ['week_under_usual', 6000],
        ['save_more_each_week', 500],
      ],
    );
    assert.deepEqual([mine.active, mine.past, mine.streak, mine.won], [[], [], 0, 0]);
    assert.match(mine.offers[1].what, /€60 a week/);
    // No payments to take a usual week from and no savings account: only the weekend.
    assert.deepEqual(
      (await state(other)).offers.map((o) => o.kind),
      ['no_spend_weekend'],
    );
    await other.ok('POST', '/api/challenges', { kind: 'week_under_usual' }, 409);
    await owner.ok('POST', '/api/challenges', { kind: 'a_year_without_coffee' }, 400);
  });

  test('a week under the usual runs on what is spent, and is lost on the payment that goes over', async () => {
    const started = (await owner.ok('POST', '/api/challenges', { kind: 'week_under_usual' }, 201)) as ChallengesAnswer;
    assert.equal(started.active.length, 1);
    assert.deepEqual(
      [started.active[0].startsOn, started.active[0].endsOn, started.active[0].target, started.active[0].daysLeft],
      [day(0), day(6), 6000, 7],
    );
    assert.ok(!started.offers.some((o) => o.kind === 'week_under_usual'), 'not offered while it runs');
    await owner.ok('POST', '/api/challenges', { kind: 'week_under_usual' }, 409);

    await batch(book('lunch', 0, -2500, 'Lunchroom'), book('salary', 0, 250000, 'Werkgever'));
    let now = await state();
    assert.equal(now.active[0].status, 'active');
    assert.equal(now.active[0].progress, '€25 of €60 spent, €35 left for 7 days.');
    assert.deepEqual(await told(), []);

    await batch(book('shoes', 0, -4000, 'Shoe Shop'));
    now = await state();
    assert.deepEqual(now.active, []);
    assert.deepEqual([now.past[0].status, now.past[0].progress], ['lost', 'You spent €65, over your usual €60.']);
    assert.deepEqual([now.streak, now.won], [0, 0]);
    assert.deepEqual(await told(), ['Not this time: a week under your usual']);
    assert.ok(
      now.offers.some((o) => o.kind === 'week_under_usual'),
      'it can be started again',
    );
  });

  test('a weekend without spending is won once its days have passed', async () => {
    const started = (await owner.ok('POST', '/api/challenges', { kind: 'no_spend_weekend' }, 201)) as ChallengesAnswer;
    const { id } = started.active[0];
    // The weekend was three and two days ago: days without a payment.
    await t.pool.query(`UPDATE challenge SET starts_on = $2, ends_on = $3 WHERE id = $1`, [id, day(-3), day(-2)]);
    await batch(book('refund', 0, 1000, 'Webshop'));
    const now = await state();
    assert.deepEqual(now.active, []);
    assert.deepEqual(
      [now.past[0].id, now.past[0].status, now.past[0].progress, now.past[0].donePct],
      [id, 'won', 'A whole weekend without spending.', 100],
    );
    assert.deepEqual([now.streak, now.won], [1, 1], 'the lost one before it does not count in the streak');
    assert.deepEqual(await told(), ['Not this time: a week under your usual', 'You made it: a no-spend weekend']);
  });

  test('a euro more each week counts what goes to savings, and stopping it leaves the streak', async () => {
    const started = (await owner.ok(
      'POST',
      '/api/challenges',
      { kind: 'save_more_each_week' },
      201,
    )) as ChallengesAnswer;
    const mine = started.active[0];
    assert.equal(mine.progress, 'Week 1 of 4: €0 of €5 to savings.');
    await batch(book('to-savings', 0, 500, 'Own account', SAVINGS));
    assert.equal((await state()).active[0].progress, 'Week 1 of 4: €5 to savings, done for this week.');

    await other.ok('DELETE', `/api/challenges/${mine.id}`, undefined, 404);
    assert.deepEqual((await state(other)).active, [], 'another user sees nothing of it');
    await owner.ok('DELETE', `/api/challenges/${mine.id}`);
    await owner.ok('DELETE', `/api/challenges/${mine.id}`, undefined, 404);
    const now = await state();
    assert.deepEqual(now.active, []);
    assert.deepEqual([now.past[0].status, now.past[0].progress], ['stopped', 'You stopped it.']);
    assert.deepEqual([now.streak, now.won], [1, 1]);
    assert.equal((await told()).length, 2, 'stopping tells nothing');
  });
});
