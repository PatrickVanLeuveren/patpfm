/**
 * Too little bank data in a calculation, through the API. Blocks that read more history than there is
 * give no value with the reason; a calculation's guard says what it needs as a whole, and what its
 * widgets and rules get until then: nothing, a sentence, or another calculation.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000077';
type Res = { value?: { type: string; value: number | boolean | null; why?: string }; error?: string };
type Preview = { result: Res; fields: Record<string, Res>; guard?: { met: boolean; why: string | null } };

describe('too little bank data in a calculation', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  const one = (type: string, params: Record<string, unknown> = {}) => ({
    nodes: [{ id: 'b', type, x: 0, y: 0, params }],
    edges: [],
    output: 'b',
  });
  const preview = async (graph: unknown, who = owner) =>
    (await who.ok('POST', '/api/calculations/preview', { graph })) as Preview;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    const d = t.src.dates;
    const thisMonth = d.monthStart(d.today());
    // Bank data from the 15th, two months ago: one full month (last month) and part of the one before.
    const start = d.addDays(d.addMonths(thisMonth, -2), 14);
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 250000 }, 201);
    const transactions = [];
    for (let day = start, n = 0; day <= d.today(); day = d.addDays(day, 4), n++)
      transactions.push({
        externalId: `shop-${n}`,
        accountRef: CURRENT,
        bookingDate: day,
        amount: -(2500 + (n % 5) * 310),
        description: 'BOODSCHAPPEN',
        counterpartyName: 'Supermarkt Plein',
      });
    await owner.ok('POST', '/api/transactions/batch', { transactions });
  });
  after(() => t?.close());

  test('a block over a period the bank data does not cover gives no value, with the reason', async () => {
    const avg = await preview(one('spending', { period: 'avg_3_months' }));
    assert.deepEqual(avg.result.value, { type: 'money', value: null, why: 'Only 1 of 3 months of bank data' });
    const year = await preview(one('income', { period: 'last_year' }));
    assert.equal(year.result.value?.value, null);
    assert.match(year.result.value?.why ?? '', /^Your bank data starts on \d+ \w+ \d{4}, after this period starts/);
    const last = await preview(one('spending', { period: 'last_month' }));
    assert.ok((last.result.value?.value as number) > 0, 'last month is covered');
  });

  test('usual spending per day needs a full month: there is one, a new user has none', async () => {
    assert.ok(((await preview(one('day_to_day'))).result.value?.value as number) > 0);
    const { client: fresh } = await addUser(t, owner, 'fresh');
    const r = await preview(one('day_to_day'), fresh);
    assert.deepEqual(r.result.value, { type: 'money', value: null, why: 'There is no bank data yet' });
  });

  test('a guard not met: no outcome with the reason, or the sentence; met: the outcome', async () => {
    const graph = { ...one('spending', { period: 'last_month' }), outputs: [{ name: 'spent', node: 'b' }] };
    const nothing = await preview({ ...graph, guard: { months: 3, otherwise: 'nothing' } });
    const why = 'Only 1 of 3 full months of bank data so far';
    assert.deepEqual(nothing.guard, { met: false, why, otherwise: 'nothing' });
    assert.deepEqual(nothing.result.value, { type: 'money', value: null, why });
    assert.deepEqual(nothing.fields.spent.value, { type: 'money', value: null, why });
    const sentence = await preview({
      ...graph,
      guard: { months: 3, otherwise: 'sentence', sentence: 'Back when there are three months of data' },
    });
    assert.equal(sentence.result.value?.why, 'Back when there are three months of data');
    const income = await preview({ ...graph, guard: { months: 1, income: true, otherwise: 'nothing' } });
    assert.equal(income.guard?.why, 'No regular income found yet');
    const met = await preview({ ...graph, guard: { months: 1, otherwise: 'nothing' } });
    assert.equal(met.guard?.met, true);
    assert.ok((met.result.value?.value as number) > 0);
  });

  test('a guard that asks for nothing is refused, with the sentence of the field', async () => {
    const r = await owner.call('POST', '/api/calculations/preview', {
      graph: { ...one('spending', { period: 'last_month' }), guard: { months: 30, otherwise: 'nothing' } },
    });
    assert.equal(r.statusCode, 400);
    assert.equal(r.json().error, 'Needs: choose 1 to 24 months of bank data');
  });

  test('not met, use another calculation: saved only when it gives the same kind; its outcome is used', async () => {
    const constant = (value: number, unit: string) => ({
      nodes: [{ id: 'c', type: 'constant', x: 0, y: 0, params: { value, unit } }],
      edges: [],
      output: 'c',
    });
    const { id: simple } = await owner.ok(
      'POST',
      '/api/calculations',
      { name: 'Simple estimate', graph: constant(50, 'money') },
      201,
    );
    const { id: count } = await owner.ok(
      'POST',
      '/api/calculations',
      { name: 'A count', graph: constant(3, 'number') },
      201,
    );
    const graph = (calculation: string) => ({
      ...one('spending', { period: 'last_month' }),
      guard: { months: 3, otherwise: 'calculation', calculation },
    });
    const refused = await owner.call('POST', '/api/calculations', { name: 'Spending', graph: graph(count) });
    assert.equal(refused.statusCode, 400);
    assert.match(refused.json().error, /"A count" gives a number, this calculation an amount/);
    const { id } = await owner.ok('POST', '/api/calculations', { name: 'Spending', graph: graph(simple) }, 201);
    const view = await owner.get(`/api/calculations/${id}`);
    assert.deepEqual(view.result.value, { type: 'money', value: 5000 });
    assert.equal(view.guard.met, false);
    assert.ok((view.nodes.b.value.value as number) > 0, 'its own blocks keep their values');
    const self = await owner.call('PUT', `/api/calculations/${id}`, { name: 'Spending', graph: graph(id) });
    assert.equal(self.statusCode, 400);
    assert.match(self.json().error, /using itself/);
  });

  test('a widget on a calculation that says a sentence shows the sentence', async () => {
    const { id } = await owner.ok(
      'POST',
      '/api/calculations',
      {
        name: 'Three months',
        graph: {
          ...one('spending', { period: 'last_month' }),
          guard: { months: 3, otherwise: 'sentence', sentence: 'Back when there are three months of data' },
        },
      },
      201,
    );
    await owner.ok(
      'POST',
      '/api/custom-widgets',
      { calculationId: id, screen: 'home', title: 'Spent last month', visual: 'number', fields: { value: 'result' } },
      201,
    );
    const shown = ((await owner.get('/api/widgets?screen=home')) as { custom?: boolean; notice?: string }[]).filter(
      (w) => w.custom,
    );
    assert.equal(shown.length, 1);
    assert.equal(shown[0].notice, 'Back when there are three months of data');
  });
});
