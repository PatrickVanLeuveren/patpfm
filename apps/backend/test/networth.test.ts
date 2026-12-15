/** What you own and owe, as pure logic: an account as a line, the two sides and their totals, what a user can add. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountLine, balanceSheet, readItem, WorthError, type WorthLine } from '../src/networth.js';

const own = (name: string, amount: number): WorthLine => ({
  id: null,
  source: 'own',
  type: 'other',
  name,
  amount,
  note: null,
  valuedOn: null,
  link: null,
});

test('an account in the black is owned, one in the red is owed', () => {
  const plus = accountLine({ name: 'Current', type: 'current', balance: 12345 });
  assert.equal(plus.side, 'asset');
  assert.equal(plus.line.type, 'payment');
  assert.equal(plus.line.amount, 12345);
  const red = accountLine({ name: 'Current', type: 'current', balance: -5000 });
  assert.equal(red.side, 'debt');
  assert.equal(red.line.type, 'overdrawn');
  assert.equal(red.line.amount, 5000);
  assert.equal(accountLine({ name: 'Card', type: 'credit_card', balance: -2500 }).line.type, 'credit_card');
});

test('the two sides: largest first, nothing of 0, and the difference', () => {
  const s = balanceSheet([own('Car', 400000), own('Empty', 0), own('Crypto', 900000)], [own('Study', 2000000)]);
  assert.deepEqual(
    s.assets.map((x) => x.name),
    ['Crypto', 'Car'],
  );
  assert.equal(s.totalAssets, 1300000);
  assert.equal(s.totalDebts, 2000000);
  assert.equal(s.net, -700000);
  assert.deepEqual(balanceSheet([], []), { assets: [], debts: [], totalAssets: 0, totalDebts: 0, net: 0 });
});

test('what a user adds needs a name and a kind of its side', () => {
  assert.deepEqual(readItem({ side: 'asset', type: 'crypto', name: '  My   coins ', amount: 100 }), {
    side: 'asset',
    type: 'crypto',
    name: 'My coins',
    amount: 100,
  });
  const refused = (b: Parameters<typeof readItem>[0], field: string) =>
    assert.throws(
      () => readItem(b),
      (e: unknown) => e instanceof WorthError && e.field === field,
    );
  refused({ side: 'asset', type: 'crypto', name: '   ', amount: 100 }, 'name');
  // Study debt is something you owe, not something you own.
  refused({ side: 'asset', type: 'study', name: 'DUO', amount: 100 }, 'type');
  refused({ side: 'debt', type: 'crypto', name: 'Coins', amount: 100 }, 'type');
});
