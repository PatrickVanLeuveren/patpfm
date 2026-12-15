/**
 * Savings pots, through the API: a savings account divided over a goal and pots, money moved
 * between them, never more than there is, and never in or out of what another user has.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { PotsAnswer } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('savings pots', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let savings: string;
  let othersSavings: string;
  let goal: string;
  let buffer: string;

  const list = (who: Client) => who.get('/api/pots') as Promise<PotsAnswer>;
  const account = async (who: Client = owner) => (await list(who)).accounts[0]!;
  const pot = async (name: string) => (await account()).pots.find((p) => p.name === name)!;
  const move = (
    from: object | null,
    to: object | null,
    amount: number,
    status = 200,
    who = owner,
    accountId = savings,
  ) => who.ok('POST', '/api/pots/move', { accountId, from, to, amount }, status);

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    const d = t.src.dates;
    await owner.ok(
      'POST',
      '/api/accounts',
      { name: 'Current', ref: 'NL91TEST0000000091', type: 'current', balance: 250000 },
      201,
    );
    await owner.ok(
      'POST',
      '/api/accounts',
      { name: 'Savings', ref: 'NL91TEST0000000092', type: 'savings', balance: 100000 },
      201,
    );
    await other.ok(
      'POST',
      '/api/accounts',
      { name: 'Savings', ref: 'NL91TEST0000000093', type: 'savings', balance: 80000 },
      201,
    );
    savings = (await account()).id;
    othersSavings = (await account(other)).id;
    goal = (
      await owner.ok(
        'POST',
        '/api/goals',
        { name: 'Trip', targetAmount: 100000, targetDate: d.addDays(d.today(), 200), balance: 20000 },
        201,
      )
    ).id;
  });
  after(() => t?.close());

  test('only savings accounts are divided, and a new goal is in none of them', async () => {
    const p = await list(owner);
    assert.deepEqual(
      p.accounts.map((a) => [a.name, a.balance, a.inPots, a.free]),
      [['Savings', 100000, 0, 100000]],
    );
    assert.deepEqual(
      p.loose.map((g) => [g.kind, g.name, g.balance, g.target]),
      [['goal', 'Trip', 20000, 100000]],
    );
  });

  test('a goal kept in the account takes its balance out of what is free', async () => {
    const p = (await owner.ok('PUT', `/api/pots/goals/${goal}`, { accountId: savings })) as PotsAnswer;
    assert.deepEqual([p.accounts[0]!.inPots, p.accounts[0]!.free, p.loose.length], [20000, 80000, 0]);
  });

  test('a pot takes money from what is free, and not more than that', async () => {
    const r = await owner.ok('POST', '/api/pots', { accountId: savings, name: 'Buffer', amount: 80001 }, 400);
    assert.equal(r.field, 'amount');
    assert.match(r.error, /800\.00/);
    const p = (await owner.ok(
      'POST',
      '/api/pots',
      { accountId: savings, name: ' Buffer ', amount: 30000 },
      201,
    )) as PotsAnswer;
    buffer = p.accounts[0]!.pots.find((x) => x.kind === 'pot')!.id;
    assert.deepEqual(
      p.accounts[0]!.pots.map((x) => [x.kind, x.name, x.balance]),
      [
        ['goal', 'Trip', 20000],
        ['pot', 'Buffer', 30000],
      ],
    );
    assert.deepEqual([p.accounts[0]!.inPots, p.accounts[0]!.free], [50000, 50000]);
    await owner.ok('POST', '/api/pots', { accountId: savings, name: '  ' }, 400);
    await owner.ok('POST', '/api/pots', { accountId: savings, name: 'Taxes' }, 201);
    assert.equal((await pot('Taxes')).balance, 0);
  });

  test('money moves into a pot, between pots and out again, and the goal follows', async () => {
    const into = await move(null, { kind: 'goal', id: goal }, 30000);
    assert.equal(into.nudges >= 0, true);
    assert.equal((await pot('Trip')).balance, 50000);
    assert.equal((await account()).free, 20000);
    const goals = await owner.get('/api/goals');
    assert.equal(goals.goals[0].balance, 50000, 'the goal itself has the money');

    await move({ kind: 'pot', id: buffer }, { kind: 'goal', id: goal }, 10000);
    assert.deepEqual(
      [(await pot('Buffer')).balance, (await pot('Trip')).balance, (await account()).free],
      [20000, 60000, 20000],
    );

    await move({ kind: 'goal', id: goal }, null, 5000);
    assert.deepEqual([(await pot('Trip')).balance, (await account()).free], [55000, 25000]);
  });

  test('a move never takes more than there is', async () => {
    assert.match((await move({ kind: 'pot', id: buffer }, null, 20001, 400)).error, /200\.00/);
    assert.match((await move(null, { kind: 'pot', id: buffer }, 25001, 400)).error, /250\.00/);
    await move({ kind: 'pot', id: buffer }, { kind: 'pot', id: buffer }, 100, 400);
    await move(null, null, 100, 400);
    await move(null, { kind: 'pot', id: buffer }, 0, 400);
    assert.deepEqual([(await pot('Buffer')).balance, (await account()).free], [20000, 25000], 'nothing changed');
  });

  test('when the account drops under its pots, that shows as short', async () => {
    await t.pool.query(`UPDATE account SET balance = 70000 WHERE id = $1`, [savings]);
    const a = await account();
    assert.deepEqual([a.inPots, a.free, a.short], [75000, 0, 5000]);
    await move(null, { kind: 'pot', id: buffer }, 1, 400);
    await t.pool.query(`UPDATE account SET balance = 100000 WHERE id = $1`, [savings]);
  });

  test('a pot can be renamed and removed; its money is free again', async () => {
    await owner.ok('PATCH', `/api/pots/${buffer}`, { name: 'Rainy day' });
    assert.equal((await pot('Rainy day')).balance, 20000);
    await owner.ok('DELETE', `/api/pots/${buffer}`);
    assert.equal((await account()).free, 45000);
    await owner.ok('DELETE', `/api/pots/${buffer}`, undefined, 404);
  });

  test('a goal can leave the account again and keeps its money', async () => {
    const p = (await owner.ok('PUT', `/api/pots/goals/${goal}`, { accountId: null })) as PotsAnswer;
    assert.deepEqual([p.loose[0]!.balance, p.accounts[0]!.free], [55000, 100000]);
    await owner.ok('PUT', `/api/pots/goals/${goal}`, { accountId: savings });
  });

  test('another user sees and touches none of it', async () => {
    const p = await list(other);
    assert.deepEqual([p.accounts.length, p.accounts[0]!.pots.length, p.loose.length], [1, 0, 0]);
    const taxes = (await pot('Taxes')).id;
    // Not into the owner's account, not with the owner's pots or goal, not the owner's goal into their own account.
    await other.ok('POST', '/api/pots', { accountId: savings, name: 'Mine' }, 404);
    await move(null, { kind: 'pot', id: taxes }, 100, 404, other);
    await move(null, { kind: 'pot', id: taxes }, 100, 404, other, othersSavings);
    await move(null, { kind: 'goal', id: goal }, 100, 404, other, othersSavings);
    await other.ok('PUT', `/api/pots/goals/${goal}`, { accountId: othersSavings }, 404);
    await other.ok('PATCH', `/api/pots/${taxes}`, { name: 'Theirs' }, 404);
    await other.ok('DELETE', `/api/pots/${taxes}`, undefined, 404);
    // And the owner cannot keep a goal in the other user's account, or in a current account.
    await owner.ok('PUT', `/api/pots/goals/${goal}`, { accountId: othersSavings }, 404);
    const a = await account();
    assert.deepEqual([a.inPots, a.pots.map((x) => x.name).join()], [55000, 'Trip,Taxes']);
  });
});
