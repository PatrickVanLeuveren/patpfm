/**
 * What the app proposes, through the API, for someone whose income varies and whose balance is
 * sliding: budgets from the usual spending set at once, one step (a budget on the category that
 * grew most), a careful month with the buffer it asks for, a later date for a goal that is behind,
 * and "Did this help?" under a nudge. Every proposal is the user's own: another user gets none of it.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { BudgetProposal, GoalList, IncomeRhythm, NudgeInbox, StepAhead } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000077';

describe('what the app proposes', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let d: TestApp['src']['dates'];

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    d = t.src.dates;
    const today = d.today(),
      thisMonth = d.monthStart(today);
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 60000 }, 201);
    const transactions: object[] = [];
    const tx = (id: string, bookingDate: string, amount: number, description: string) =>
      transactions.push({ externalId: id, accountRef: CURRENT, bookingDate, amount, description });
    // Delivery work paid per month, less and less: €2,600, €2,200, €800, €850 and €500 last month.
    [50000, 85000, 80000, 220000, 260000].forEach((amount, i) =>
      tx(`pay-${i}`, d.addDays(d.addMonths(thisMonth, -(i + 1)), 3 + 4 * i), amount, 'LOON FLITS BEZORGING'),
    );
    // This month too, as far as its days have passed: a payment that stayed away for weeks would count as stopped.
    for (let k = 0; k <= 5; k++) tx(`rent-${k}`, d.addMonths(thisMonth, -k), -60000, 'VESTA WONEN HUUR');
    for (let n = 1; n <= 150; n++) {
      const day = d.addDays(today, -n);
      if (n % 7 === 0) tx(`shop-${n}`, day, -5000, 'SUPERMARKT PLEIN');
      // Eating out: €30 every ten days, and in the last month €40 every three days.
      if (n >= 30 ? n % 10 === 0 : n % 3 === 0) tx(`eat-${n}`, day, n >= 30 ? -3000 : -4000, 'RESTAURANT DE KADE');
    }
    await owner.ok('POST', '/api/transactions/batch', { transactions });
  });
  after(() => t?.close());

  test('one step when the balance slides: a budget on the category that grew most', async () => {
    const s = (await owner.get('/api/outlook/step')) as StepAhead;
    assert.equal(s.falling, true);
    assert.ok(s.perMonth! < 0);
    assert.ok(s.step?.kind === 'budget', JSON.stringify(s.step));
    // Nine times €40 in the last 30 days, against €90 in a usual 30 days (nine times €30 in the 90 days before).
    assert.deepEqual([s.step.now, s.step.usual, s.step.saves, s.step.amount], [36000, 9000, 27000, 9000]);
    assert.match(s.step.name, /eat|restaurant/i);
    // Someone without bank data has a flat balance and gets no step.
    const none = (await other.get('/api/outlook/step')) as StepAhead;
    assert.deepEqual([none.falling, none.step], [false, null]);
  });

  test('a careful month for income that varies, and the buffer it asks for', async () => {
    const r = (await owner.get('/api/income/rhythm')) as IncomeRhythm;
    assert.ok(r.months.length >= 3, `${r.months.length} full months`);
    assert.equal(r.varies, true);
    assert.deepEqual([r.lowest, r.careful], [50000, 50000]);
    assert.equal(r.carefulLeaves, 50000 - r.monthlyCosts);
    assert.ok(r.monthlyCosts > 60000, 'the rent and the usual day-to-day spending');
    assert.equal(r.suggestedBuffer, Math.ceil((r.monthlyCosts - 50000) / 5000) * 5000);
    await owner.ok('PATCH', '/api/preferences', { safetyBuffer: r.suggestedBuffer });
    const after = (await owner.get('/api/income/rhythm')) as IncomeRhythm;
    assert.deepEqual([after.buffer, after.suggestedBuffer], [r.suggestedBuffer, null]);
    const none = (await other.get('/api/income/rhythm')) as IncomeRhythm;
    assert.deepEqual([none.months, none.careful, none.varies], [[], null, false]);
  });

  test('budgets proposed from the usual spending are set at once, and not for fixed costs', async () => {
    const { budgets } = (await owner.get('/api/budgets/proposal')) as BudgetProposal;
    assert.equal(budgets.length, 2, JSON.stringify(budgets));
    assert.ok(!budgets.some((b) => /hous|rent/i.test(b.name)), 'the rent gets no budget');
    for (const b of budgets) assert.ok(b.amount >= b.usual && b.amount - b.usual < 1000 && b.amount % 1000 === 0);
    assert.deepEqual(await owner.ok('POST', '/api/budgets/proposal'), { ok: true, set: 2 });
    const set = (await owner.get('/api/budgets')).budgets as { categoryId: string; amount: number }[];
    assert.deepEqual(
      set.map((b) => [b.categoryId, b.amount]).sort(),
      budgets.map((b) => [b.categoryId, b.amount]).sort(),
    );
    // Nothing left to propose, and asking again changes nothing.
    assert.deepEqual(await owner.get('/api/budgets/proposal'), { budgets: [] });
    assert.deepEqual(await owner.ok('POST', '/api/budgets/proposal'), { ok: true, set: 0 });
    assert.deepEqual(await other.get('/api/budgets/proposal'), { budgets: [] });
    assert.deepEqual((await other.get('/api/budgets')).budgets, []);
    // With a budget on what grew, the step no longer proposes it.
    const s = (await owner.get('/api/outlook/step')) as StepAhead;
    assert.deepEqual([s.falling, s.step], [true, null]);
  });

  test('a goal that is behind: the later date puts it back on schedule', async () => {
    const today = d.today();
    const { id } = await owner.ok(
      'POST',
      '/api/goals',
      {
        name: 'Trip',
        targetAmount: 120000,
        startDate: d.addMonths(today, -6),
        targetDate: d.addMonths(today, 6),
        balance: 30000,
      },
      201,
    );
    const goal = async () => ((await owner.get('/api/goals')) as GoalList).goals.find((g) => g.id === id)!;
    const g = await goal();
    assert.equal(g.state, 'behind');
    assert.ok(g.laterDate && g.laterDate > g.targetDate, String(g.laterDate));
    await owner.ok('PATCH', `/api/goals/${id}`, { targetDate: g.laterDate });
    const moved = await goal();
    assert.equal(moved.state, 'on_track');
    assert.equal(moved.laterDate, null);
  });

  test('did this help? is kept with the nudge, for its owner only, and reaches Care', async () => {
    const { refreshAll } = await import('../../src/recompute.js');
    await refreshAll('day_passed', (e) => {
      throw e;
    });
    const inbox = async () => ((await owner.get('/api/nudges')) as NudgeInbox).items;
    const [n] = await inbox();
    assert.ok(n, 'a nudge to answer');
    assert.equal(n.helpful, null);
    assert.equal((await other.call('POST', `/api/nudges/${n.id}/helpful`, { helpful: true })).statusCode, 404);
    assert.equal((await owner.call('POST', `/api/nudges/${n.id}/helpful`, {})).statusCode, 400);
    await owner.ok('POST', `/api/nudges/${n.id}/helpful`, { helpful: false });
    assert.equal((await inbox()).find((x) => x.id === n.id)!.helpful, false);
    await owner.ok('POST', `/api/nudges/${n.id}/helpful`, { helpful: true });
    assert.equal((await inbox()).find((x) => x.id === n.id)!.helpful, true);
    const care = await owner.ok('POST', '/api/care/refresh');
    const said = (care.users as { parts: { key: string; indicators: { label: string; points: number | null }[] }[] }[])
      .flatMap((u) => u.parts.filter((p) => p.key === 'calm'))
      .flatMap((p) => p.indicators.filter((i) => i.label === 'Nudges the user said helped' && i.points !== null));
    assert.deepEqual(
      said.map((i) => i.points),
      [100],
    );
  });
});
