/** Savings pots as pure logic: what is in the pots of an account, what is free, and what does not fit. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrange, type PotRow } from '../src/pots.js';

const A = { id: 'a', name: 'Savings', balance: 100000 };
const B = { id: 'b', name: 'Rainy day', balance: 5000 };
const row = (kind: 'goal' | 'pot', id: string, balance: number, accountId: string | null): PotRow => ({
  kind,
  id,
  name: id,
  balance,
  target: kind === 'goal' ? 200000 : null,
  accountId,
});

test('an account shows its own pots, their sum and what is left free', () => {
  const out = arrange(
    [A, B],
    [row('goal', 'trip', 30000, 'a'), row('pot', 'buffer', 25000, 'a'), row('pot', 'gifts', 1000, 'b')],
  );
  const [a, b] = out.accounts;
  assert.deepEqual(
    a!.pots.map((p) => p.id),
    ['trip', 'buffer'],
  );
  assert.equal(a!.inPots, 55000);
  assert.equal(a!.free, 45000);
  assert.equal(a!.short, 0);
  assert.equal(b!.inPots, 1000);
  assert.equal(b!.free, 4000);
  assert.deepEqual(out.loose, []);
  assert.equal('accountId' in a!.pots[0]!, false, 'a pot is sent without the account it is listed under');
});

test('pots that hold more than the account are short, and nothing is free', () => {
  const [a] = arrange([B], [row('goal', 'trip', 4000, 'b'), row('pot', 'buffer', 2500, 'b')]).accounts;
  assert.equal(a!.free, 0);
  assert.equal(a!.short, 1500);
});

test('a goal in no account, or in one that is no longer a savings account, is loose', () => {
  const out = arrange(
    [A],
    [row('goal', 'trip', 100, null), row('goal', 'car', 200, 'gone'), row('goal', 'bike', 300, 'a')],
  );
  assert.deepEqual(
    out.loose.map((p) => p.id),
    ['trip', 'car'],
  );
  assert.equal(out.accounts[0]!.inPots, 300);
});

test('an account without pots is free in full', () => {
  const [a] = arrange([A], []).accounts;
  assert.deepEqual([a!.inPots, a!.free, a!.short, a!.pots.length], [0, 100000, 0, 0]);
});
