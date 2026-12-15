/**
 * Care through the API: the eleven questions with two sides each (the app has an answer, the user
 * is better off), questions that do not apply to a user left out, and a score stored in an older
 * shape worked out again.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { CareOverview } from '@patpfm/api-contract';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000055';

describe('care', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  const refresh = async () => (await owner.ok('POST', '/api/care/refresh')) as CareOverview;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    const d = t.src.dates;
    const thisMonth = d.monthStart(d.today());
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 400000 }, 201);
    // Six months of salary, rent and energy, each on its own day for the same amount.
    const transactions = Array.from({ length: 6 }, (_, i) => i + 1).flatMap((k) => {
      const m = d.addMonths(thisMonth, -k);
      const tx = (id: string, day: number, amount: number, description: string, counterpartyName: string) => ({
        externalId: `${id}-${k}`,
        accountRef: CURRENT,
        bookingDate: d.addDays(m, day),
        amount,
        description,
        counterpartyName,
      });
      return [
        tx('salary', 24, 280000, 'SALARIS', 'Werkgever Noord'),
        tx('rent', 0, -110000, 'WOONSTAD HUUR', 'Woonstad Housing'),
        tx('energy', 6, -12000, 'NOORDENERGIE TERMIJN', 'NoordEnergie'),
        tx('food', 10, -8000, 'SUPERMARKT', 'Supermarkt Zuid'),
      ];
    });
    await owner.ok('POST', '/api/transactions/batch', { transactions });
  });
  after(() => t?.close());

  test('eleven questions that count for 100 together, each with two sides', async () => {
    const care = await refresh();
    assert.equal(care.questions.length, 11);
    assert.equal(
      care.questions.reduce((s, q) => s + q.weight, 0),
      100,
    );
    assert.deepEqual(care.questions.map((q) => q.key).slice(-3), ['owe', 'square', 'afford']);
    assert.equal(care.users.length, 1);
    const [user] = care.users;
    assert.equal(user.parts.length, 11);
    for (const p of user.parts)
      for (const i of p.indicators) assert.ok(i.side === 'answer' || i.side === 'outcome', `${p.key}: ${i.label}`);
    for (const side of ['answer', 'outcome'] as const) {
      const v = care[side];
      assert.ok(v !== null && v >= 0 && v <= 100, `${side}: ${v}`);
    }
  });

  test('a question that does not apply to the user is left out of their score', async () => {
    const { users, questions } = await refresh();
    const part = (key: string) => users[0].parts.find((p) => p.key === key)!;
    // No loans and nothing shared: nothing to score, and no user counted for these questions.
    for (const key of ['owe', 'square']) {
      assert.equal(part(key).score, null, key);
      assert.equal(questions.find((q) => q.key === key)!.users, 0, key);
    }
    // No budget set, yet enough history for the app to propose one.
    const grip = part('grip');
    assert.notEqual(grip.score, null);
    assert.ok(grip.indicators.some((i) => i.label === 'Has a budget, or the app can propose one' && i.points === 60));
    // The total is the weighted average of the questions that were scored.
    const scored = users[0].parts.filter((p) => p.score !== null);
    const weight = (key: string) => questions.find((q) => q.key === key)!.weight;
    const expected = Math.round(
      scored.reduce((s, p) => s + p.score! * weight(p.key), 0) / scored.reduce((s, p) => s + weight(p.key), 0),
    );
    assert.equal(users[0].total, expected);
  });

  test('the recurring payments came as expected', async () => {
    const { users } = await refresh();
    const coming = users[0].parts.find((p) => p.key === 'coming')!;
    const hit = coming.indicators.find((i) => i.label.startsWith('Recurring payments that came on the day'));
    assert.ok(hit, 'the back-test is scored');
    assert.equal(hit.side, 'answer');
    assert.equal(hit.points, 100);
  });

  test('a score stored in the older shape is worked out again', async () => {
    await refresh();
    await t.src.db.pool.query(
      `UPDATE care_score SET total = 1, parts = '[{"key":"spend","score":1,"indicators":[]}]'::jsonb`,
    );
    const care = (await owner.get('/api/care')) as CareOverview;
    assert.equal(care.users[0].parts.length, 11);
    assert.notEqual(care.users[0].total, 1);
  });
});
