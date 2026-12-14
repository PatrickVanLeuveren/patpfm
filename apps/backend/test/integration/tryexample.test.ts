/**
 * Trying a calculation on an example person, through the API. The person is made up for the request
 * only, with as much bank data as asked, and worked out like a real user: the blocks and the guard read
 * them as they would read someone in that situation. Nothing of them is left afterwards.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

type Res = { value?: { type: string; value: number | boolean | null; why?: string }; error?: string };
type Preview = {
  result: Res;
  nodes: Record<string, Res>;
  fields: Record<string, Res>;
  guard?: { met: boolean; why: string | null };
};

describe('trying a calculation on an example person', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  // Spending over the last three months, a regular income and three full months of bank data needed.
  const graph = {
    nodes: [
      { id: 'avg', type: 'spending', x: 0, y: 0, params: { period: 'avg_3_months' } },
      { id: 'main', type: 'income_pattern', x: 0, y: 200, params: { what: 'main_income' } },
    ],
    edges: [],
    output: 'avg',
    outputs: [{ name: 'income', node: 'main' }],
    guard: { months: 3, income: true, otherwise: 'nothing' },
  };
  const tryOn = async (data: string | null, g: unknown = graph, person = 'working_home') =>
    (await owner.ok('POST', '/api/calculations/preview', {
      graph: g,
      ...(data ? { example: { person, data } } : {}),
    })) as Preview;
  const count = async (table: string) => Number((await t.pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
  });
  after(() => t?.close());

  test('the example persons are listed', async () => {
    const persons = (await owner.ok('GET', '/api/prototypes')) as { key: string; name: string }[];
    assert.ok(persons.some((p) => p.key === 'working_home' && p.name === 'Working, living with parents'));
  });

  test('your own data: the owner has none yet', async () => {
    const own = await tryOn(null);
    assert.equal(own.guard?.met, false);
    assert.equal(own.nodes.avg.value?.why, 'There is no bank data yet');
  });

  test('two years of bank data: what the calculation needs is there, and the blocks have values', async () => {
    const r = await tryOn('two_years');
    assert.deepEqual(r.guard, { met: true, why: null, otherwise: 'nothing' });
    assert.ok((r.result.value?.value as number) > 0, 'spending over the last three months');
    assert.ok((r.fields.income.value?.value as number) > 0, 'a main income');
  });

  test('two months: the period and the guard say why there is no outcome yet', async () => {
    const r = await tryOn('two_months');
    assert.equal(r.guard?.met, false);
    assert.match(r.guard?.why ?? '', /^Only 1 of 3 full months of bank data so far/);
    assert.match(r.nodes.avg.value?.why ?? '', /^Only 1 of 3 months of bank data/);
    assert.equal(r.result.value?.value, null);
  });

  test('three weeks: no full month and no regular income found yet', async () => {
    const r = await tryOn('three_weeks');
    assert.equal(r.guard?.why, 'Only 0 of 3 full months of bank data so far; No regular income found yet');
    assert.equal(r.nodes.main.value?.why, 'No regular income found yet');
  });

  test('no bank data yet', async () => {
    const r = await tryOn('none');
    assert.equal(r.nodes.avg.value?.why, 'There is no bank data yet');
    assert.equal(r.nodes.main.value?.why, 'No regular income found yet');
  });

  test('the example person is gone afterwards, and nothing of them was kept', async () => {
    const before = await Promise.all(['app_user', 'transaction', 'account', 'goal', 'nudge'].map(count));
    await tryOn('six_months', graph, 'family_baby');
    const afterwards = await Promise.all(['app_user', 'transaction', 'account', 'goal', 'nudge'].map(count));
    assert.deepEqual(afterwards, before);
  });

  test('a calculation of your own can be used on the example person', async () => {
    const { id } = await owner.ok(
      'POST',
      '/api/calculations',
      {
        name: 'Usual a day',
        graph: { nodes: [{ id: 'd', type: 'day_to_day', x: 0, y: 0, params: {} }], edges: [], output: 'd' },
      },
      201,
    );
    const uses = {
      nodes: [{ id: 'c', type: 'calculation', x: 0, y: 0, params: { calculation: id } }],
      edges: [],
      output: 'c',
    };
    const r = await tryOn('two_years', uses);
    assert.equal(r.result.error, undefined);
    assert.ok((r.result.value?.value as number) > 0);
  });

  test('an example person who does not exist, or an amount of data that is not offered, is refused', async () => {
    const nobody = await owner.call('POST', '/api/calculations/preview', {
      graph,
      example: { person: 'nobody', data: 'two_years' },
    });
    assert.equal(nobody.statusCode, 400);
    assert.deepEqual(nobody.json(), { error: 'Choose an example person', field: 'example.person' });
    const ten = await owner.call('POST', '/api/calculations/preview', {
      graph,
      example: { person: 'working_home', data: 'ten_years' },
    });
    assert.equal(ten.statusCode, 400);
    assert.equal(ten.json().error, 'Choose how much bank data the example person has');
  });

  test('one try at a time per user', async () => {
    const body = { graph, example: { person: 'working_home', data: 'two_years' } };
    const [a, b] = await Promise.all([
      owner.call('POST', '/api/calculations/preview', body),
      owner.call('POST', '/api/calculations/preview', body),
    ]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 429]);
    const busy = a.statusCode === 429 ? a : b;
    assert.deepEqual(busy.json(), { error: 'Still trying the previous change' });
  });
});
