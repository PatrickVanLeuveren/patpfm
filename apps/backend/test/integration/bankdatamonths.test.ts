/**
 * The block *Months of bank data*, through the API: the full months of bank data, counted as the
 * guard *What it needs* counts them, so a calculation can work something out another way while there
 * is little history (with Compare and If … then … else).
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

type Run = { result: { value?: { type: string; value: number | null } }; nodes: Record<string, { value?: unknown }> };

describe('months of bank data', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let d: TestApp['src']['dates'];
  const months = { id: 'm', type: 'bank_data_months', x: 0, y: 0 };
  /** Three or more full months: 111 (say, an average of six months), otherwise 222 (last month). */
  const branch = {
    nodes: [
      months,
      { id: 'three', type: 'constant', x: 0, y: 100, params: { unit: 'number', value: 3 } },
      { id: 'enough', type: 'compare', x: 200, y: 50, params: { op: 'gte' } },
      { id: 'long', type: 'constant', x: 0, y: 200, params: { unit: 'number', value: 111 } },
      { id: 'short', type: 'constant', x: 0, y: 300, params: { unit: 'number', value: 222 } },
      { id: 'pick', type: 'if', x: 400, y: 150 },
    ],
    edges: [
      { from: 'm', to: 'enough', port: 'a' },
      { from: 'three', to: 'enough', port: 'b' },
      { from: 'enough', to: 'pick', port: 'cond' },
      { from: 'long', to: 'pick', port: 'a' },
      { from: 'short', to: 'pick', port: 'b' },
    ],
    output: 'pick',
  };
  const count = async (who: Client) =>
    ((await who.ok('POST', '/api/calculations/preview', { graph: { nodes: [months], edges: [], output: 'm' } })) as Run)
      .result.value;
  /** An account with one payment a week from `from` until today. */
  const dataFrom = async (who: Client, ref: string, from: string) => {
    await who.ok('POST', '/api/accounts', { name: 'Current', ref, type: 'current', balance: 100000 }, 201);
    const transactions = [];
    for (let day = from, n = 0; day <= d.today(); day = d.addDays(day, 7), n++)
      transactions.push({
        externalId: `p-${n}`,
        accountRef: ref,
        bookingDate: day,
        amount: -1500,
        description: 'BAKKER',
      });
    await who.ok('POST', '/api/transactions/batch', { transactions });
  };

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    d = t.src.dates;
  });
  after(() => t?.close());

  test('no bank data: 0, a number and not an empty value', async () => {
    assert.deepEqual(await count(owner), { type: 'number', value: 0 });
    const run = (await owner.ok('POST', '/api/calculations/preview', { graph: branch })) as Run;
    assert.equal(run.result.value?.value, 222);
  });

  test('the month the data starts in counts only from its first day, and this month never', async () => {
    const thisMonth = d.monthStart(d.today());
    // From the 20th of the month before last: only last month is full.
    const { client: late } = await addUser(t, owner, 'late');
    await dataFrom(late, 'NL91TEST0000000101', d.addDays(d.addMonths(thisMonth, -2), 19));
    assert.equal((await count(late))?.value, 1);
    // From the first of four months back: four full months.
    const { client: long } = await addUser(t, owner, 'long');
    await dataFrom(long, 'NL91TEST0000000102', d.addMonths(thisMonth, -4));
    assert.equal((await count(long))?.value, 4);
    const run = (await long.ok('POST', '/api/calculations/preview', { graph: branch })) as Run;
    assert.equal(run.result.value?.value, 111);
    assert.equal((run.nodes.enough.value as { value: boolean }).value, true);
  });

  test('it agrees with the guard of the calculation', async () => {
    const { client: two } = await addUser(t, owner, 'two');
    await dataFrom(two, 'NL91TEST0000000103', d.addMonths(d.monthStart(d.today()), -2));
    const run = (await two.ok('POST', '/api/calculations/preview', {
      graph: { ...branch, guard: { months: 3, otherwise: 'nothing' } },
    })) as Run & { guard?: { met: boolean; why: string | null } };
    assert.equal((run.nodes.m.value as { value: number }).value, 2);
    assert.equal(run.guard?.met, false);
    assert.equal(run.guard?.why, 'Only 2 of 3 full months of bank data so far');
  });

  test('on an example person: as much as the data they were given', async () => {
    const on = async (data: string) =>
      (
        (await owner.ok('POST', '/api/calculations/preview', {
          graph: { nodes: [months], edges: [], output: 'm' },
          example: { person: 'working_home', data },
        })) as Run
      ).result.value?.value;
    assert.equal(await on('none'), 0);
    assert.equal(await on('three_weeks'), 0);
    assert.ok((await on('six_months'))! >= 5);
  });
});
