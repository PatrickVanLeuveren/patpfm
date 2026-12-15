/**
 * What you own and owe, through the API: the accounts count by themselves, what the user adds
 * counts with them, a new figure is a figure of today, and one user's entries are theirs alone.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { NetWorthAnswer } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('what you own and owe', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let crypto: string;
  const worth = async (who: Client = owner) => (await who.get('/api/net-worth')) as NetWorthAnswer;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    await owner.ok(
      'POST',
      '/api/accounts',
      { name: 'Current', ref: 'NL91TEST0000000101', type: 'current', balance: 100000 },
      201,
    );
    await owner.ok(
      'POST',
      '/api/accounts',
      { name: 'Savings', ref: 'NL91TEST0000000102', type: 'savings', balance: 500000 },
      201,
    );
  });
  after(() => t?.close());

  test('the accounts count by themselves', async () => {
    const w = await worth();
    assert.deepEqual(
      w.assets.map((a) => [a.name, a.type, a.amount, a.source]),
      [
        ['Savings', 'savings', 500000, 'accounts'],
        ['Current', 'payment', 100000, 'accounts'],
      ],
    );
    assert.deepEqual(w.debts, []);
    assert.equal(w.net, 600000);
    assert.ok(w.types.asset.some((x) => x.type === 'crypto'));
    assert.ok(w.types.debt.some((x) => x.type === 'study'));
  });

  test('an account in the red is owed', async () => {
    await t.pool.query(`UPDATE account SET balance = -25000 WHERE name = 'Current'`);
    const w = await worth();
    assert.deepEqual(
      w.debts.map((d) => [d.name, d.type, d.amount]),
      [['Current', 'overdrawn', 25000]],
    );
    assert.equal(w.net, 475000);
    await t.pool.query(`UPDATE account SET balance = 100000 WHERE name = 'Current'`);
  });

  test('what the user adds counts with it', async () => {
    const added = (await owner.ok(
      'POST',
      '/api/net-worth/items',
      { side: 'asset', type: 'crypto', name: 'Bitcoin', amount: 250000 },
      201,
    )) as NetWorthAnswer;
    crypto = added.assets.find((a) => a.name === 'Bitcoin')!.id!;
    await owner.ok('POST', '/api/net-worth/items', { side: 'debt', type: 'study', name: 'DUO', amount: 2000000 }, 201);
    const w = await worth();
    assert.equal(w.totalAssets, 850000);
    assert.equal(w.totalDebts, 2000000);
    assert.equal(w.net, -1150000);
    const coin = w.assets.find((a) => a.id === crypto)!;
    assert.equal(coin.source, 'own');
    assert.equal(coin.valuedOn, t.src.dates.today());
  });

  test('a new figure is a figure of today; the same figure keeps its day', async () => {
    await t.pool.query(`UPDATE worth_item SET valued_on = valued_on - 40 WHERE name = 'Bitcoin'`);
    const before = t.src.dates.addDays(t.src.dates.today(), -40);
    let w = (await owner.ok('PUT', `/api/net-worth/items/${crypto}`, {
      side: 'asset',
      type: 'crypto',
      name: 'Coins',
      amount: 250000,
    })) as NetWorthAnswer;
    assert.equal(w.assets.find((a) => a.id === crypto)!.valuedOn, before);
    assert.equal(w.assets.find((a) => a.id === crypto)!.name, 'Coins');
    w = (await owner.ok('PUT', `/api/net-worth/items/${crypto}`, {
      side: 'asset',
      type: 'crypto',
      name: 'Coins',
      amount: 300000,
    })) as NetWorthAnswer;
    assert.equal(w.assets.find((a) => a.id === crypto)!.valuedOn, t.src.dates.today());
    assert.equal(w.totalAssets, 900000);
  });

  test('what is not something to add is refused', async () => {
    const wrong = await owner.ok(
      'POST',
      '/api/net-worth/items',
      { side: 'asset', type: 'study', name: 'DUO', amount: 100 },
      400,
    );
    assert.equal(wrong.field, 'type');
    await owner.ok('POST', '/api/net-worth/items', { side: 'asset', type: 'crypto', name: 'Coins', amount: 0 }, 400);
    await owner.ok('POST', '/api/net-worth/items', { side: 'asset', type: 'crypto', name: '  ', amount: 100 }, 400);
    await owner.ok('POST', '/api/net-worth/items', { side: 'both', type: 'crypto', name: 'Coins', amount: 100 }, 400);
  });

  test('another user sees none of it and cannot change or remove it', async () => {
    const theirs = await worth(other);
    assert.deepEqual([theirs.assets, theirs.debts, theirs.net], [[], [], 0]);
    await other.ok(
      'PUT',
      `/api/net-worth/items/${crypto}`,
      { side: 'asset', type: 'crypto', name: 'Mine', amount: 1 },
      404,
    );
    await other.ok('DELETE', `/api/net-worth/items/${crypto}`, undefined, 404);
    assert.equal((await worth()).assets.find((a) => a.id === crypto)!.amount, 300000);
  });

  test('removed, it no longer counts', async () => {
    await owner.ok('DELETE', `/api/net-worth/items/${crypto}`);
    await owner.ok('DELETE', `/api/net-worth/items/${crypto}`, undefined, 404);
    const w = await worth();
    assert.equal(w.totalAssets, 600000);
    assert.equal(w.net, -1400000);
  });
});
