/** A payment divided over categories, as pure logic: what is accepted as its parts. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PartsError, readParts } from '../src/parts.js';

/** Categories by their path, as the reference data has them: the kind is the first part of the path. */
const id = (path: string) => path;
const kindOf = (c: string) =>
  c.startsWith('income') ? 'income' : c.startsWith('transfers') ? 'transfer' : c === 'nothing' ? undefined : 'expense';
const CASH = id('other.cash');
const refused = (parts: Parameters<typeof readParts>[0], own = 5000, message: RegExp) =>
  assert.throws(
    () => readParts(parts, own, CASH, kindOf),
    (e: unknown) => e instanceof PartsError && message.test(e.message),
  );

test('parts within the payment are taken, with the note trimmed', () => {
  const parts = readParts(
    [
      { categoryId: id('living.groceries'), amount: 2000, note: '  market  ' },
      { categoryId: id('leisure.eating_out.restaurants'), amount: 3000 },
    ],
    5000,
    CASH,
    kindOf,
  );
  assert.deepEqual(
    parts.map((p) => [p.amount, p.note]),
    [
      [2000, 'market'],
      [3000, null],
    ],
  );
});

test('more than the payment, a category twice, the own category, or no spending category is refused', () => {
  refused([{ categoryId: id('living.groceries'), amount: 5001 }], 5000, /more than the payment/);
  refused(
    [
      { categoryId: id('living.groceries'), amount: 100 },
      { categoryId: id('living.groceries'), amount: 100 },
    ],
    5000,
    /Each category once/,
  );
  refused([{ categoryId: CASH, amount: 100 }], 5000, /leave that one out/);
  refused([{ categoryId: id('income.salary'), amount: 100 }], 5000, /spending category/);
  refused([{ categoryId: id('transfers.own_accounts'), amount: 100 }], 5000, /spending category/);
  refused([{ categoryId: 'nothing', amount: 100 }], 5000, /Choose a category/);
  refused([{ categoryId: id('living.groceries'), amount: 0 }], 5000, /amount/);
  refused([{ categoryId: id('living.groceries'), amount: 10.5 }], 5000, /amount/);
});

test('what others pay back is not there to divide', () => {
  // A payment of 50.00 of which 30.00 comes back: 20.00 is the user's own.
  refused([{ categoryId: id('living.groceries'), amount: 2001 }], 2000, /more than the payment/);
  assert.equal(readParts([{ categoryId: id('living.groceries'), amount: 2000 }], 2000, CASH, kindOf).length, 1);
});
