/**
 * "Can I afford this?" and the question about a debt, through the API: an amount on a day is
 * checked against the predicted balance without storing anything, and a repayment that looks like a
 * debt gets one nudge asking what is still to repay, which opens that payment.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { AffordAnswer } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000066';

interface Nudge {
  title: string;
  body: string;
  actions: { label: string; screen: string; item?: string }[];
}

describe('afford and loan figures', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let d: TestApp['src']['dates'];
  const day = async () => {
    const { refreshAll } = await import('../../src/recompute.js');
    await refreshAll('day_passed', (e) => {
      throw e;
    });
  };
  const asked = async (who: Client) =>
    ((await who.get('/api/nudges')).items as Nudge[]).filter((n) => /^What do you still owe/.test(n.title));
  const check = async (amount: number, on: string) =>
    (await owner.ok('POST', '/api/afford', { amount, on })) as AffordAnswer;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    d = t.src.dates;
    const thisMonth = d.monthStart(d.today());
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 300000 }, 201);
    // Six months of salary, rent and a study debt repaid to DUO.
    const transactions = Array.from({ length: 6 }, (_, i) => i + 1).flatMap((k) => {
      const m = d.addMonths(thisMonth, -k);
      const tx = (id: string, n: number, amount: number, description: string, counterpartyName: string) => ({
        externalId: `${id}-${k}`,
        accountRef: CURRENT,
        bookingDate: d.addDays(m, n),
        amount,
        description,
        counterpartyName,
      });
      return [
        tx('salary', 24, 250000, 'SALARIS', 'Werkgever Noord'),
        tx('rent', 0, -90000, 'WOONSTAD HUUR', 'Woonstad Housing'),
        tx('duo', 23, -8500, 'DUO TERUGBETALING STUDIESCHULD', 'DUO Hoofdrekening'),
      ];
    });
    await owner.ok('POST', '/api/transactions/batch', { transactions });
  });
  after(() => t?.close());

  test('an amount on a day: the lowest balance with and without it, and the verdict', async () => {
    const outlook = await owner.get('/api/outlook?days=92');
    const small = await check(1000, d.today());
    assert.equal(small.lowest.balance, small.lowestWithout.balance - 1000);
    assert.equal(
      small.verdict,
      small.lowest.balance >= small.buffer ? 'yes' : small.lowest.balance >= 0 ? 'tight' : 'no',
    );
    // The same balance line as the Outlook shows.
    const line = (outlook.projection as { date: string; balance: number }[]).filter((p) => p.date <= small.until);
    assert.equal(small.lowestWithout.balance, Math.round(Math.min(...line.map((p) => p.balance))));
    // More than there is: no, and the room says what would fit.
    const big = await check(small.lowestWithout.balance + 100, d.today());
    assert.equal(big.verdict, 'no');
    assert.equal(big.room, Math.max(0, small.lowestWithout.balance - small.buffer));
  });

  test('nothing is stored by asking', async () => {
    await check(50000, d.addDays(d.today(), 10));
    assert.deepEqual(await owner.get('/api/expected'), []);
  });

  test('a day in the past or beyond what the app predicts is refused', async () => {
    for (const on of [d.addDays(d.today(), -1), d.addDays(d.today(), 120)]) {
      const r = await owner.call('POST', '/api/afford', { amount: 1000, on });
      assert.equal(r.statusCode, 400, on);
      assert.equal(r.json().field, 'on');
    }
    assert.equal((await owner.call('POST', '/api/afford', { amount: 0, on: d.today() })).statusCode, 400);
  });

  test('a repayment that looks like a debt: one nudge that opens it, for its owner only', async () => {
    await day();
    const duo = ((await owner.get('/api/recurring')) as { id: string; name: string }[]).find((s) =>
      /duo/i.test(s.name),
    )!;
    assert.ok(duo, 'the repayment is a pattern');
    const [n, ...more] = await asked(owner);
    assert.ok(n, 'the nudge is there');
    assert.deepEqual(more, []);
    assert.match(n.title, /Duo/i);
    assert.deepEqual(n.actions, [{ label: 'Fill in what is left', screen: 'recurring', item: duo.id }]);
    assert.deepEqual(await asked(other), []);
    // Not again on a later round.
    await day();
    assert.equal((await asked(owner)).length, 1);
  });

  test('with the figures filled in, the debt has an end', async () => {
    const duo = ((await owner.get('/api/recurring')) as { id: string; name: string }[]).find((s) =>
      /duo/i.test(s.name),
    )!;
    await owner.ok('PUT', `/api/recurring/${duo.id}/product`, {
      kind: 'loan',
      facts: { kind: 'study', balance: 1_200_000, ratePct: 2.5 },
      example: false,
    });
    await owner.ok('POST', '/api/care/refresh');
    const care = await owner.get('/api/care');
    const owe = (care.users as { name: string; parts: { key: string; answer: number | null }[] }[])
      .flatMap((u) => u.parts)
      .filter((p) => p.key === 'owe' && p.answer !== null);
    assert.deepEqual(
      owe.map((p) => p.answer),
      [100],
    );
  });
});
