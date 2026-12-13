/**
 * The routes of the API contract, through the API: a request that does not follow it is refused
 * with the sentence for the field and the field, before anything is stored; a request without a
 * session is refused before its body is looked at. Every answer here is checked against the
 * contract by the harness.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { client, type Client, PASSWORD, signIn, skip, startApp, type TestApp } from './harness.js';

describe('the API contract', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let inAYear: string;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    inAYear = t.src.dates.addMonths(t.src.dates.today(), 12);
  });
  after(() => t?.close());

  const refused = async (method: string, url: string, body: unknown) => {
    const r = await owner.call(method, url, body);
    assert.equal(r.statusCode, 400, `${method} ${url}: ${r.body}`);
    return r.json() as { error: string; field?: string };
  };

  test('without a session a request is refused before its body is checked', async () => {
    const r = await client(t).call('POST', '/api/goals', { targetAmount: 'lots' });
    assert.equal(r.statusCode, 401);
  });

  test('a body that is not JSON is answered as on every other route', async () => {
    const login = await t.app.inject({ method: 'POST', url: '/api/login', payload: { password: PASSWORD } });
    const cookie = `pfm_session=${login.cookies.find((c) => c.name === 'pfm_session')!.value}`;
    for (const url of ['/api/goals', '/api/budgets']) {
      const r = await t.app.inject({
        method: 'POST',
        url,
        headers: { cookie, 'content-type': 'application/json' },
        payload: '{"name":',
      });
      assert.equal(r.statusCode, 400, url);
      assert.equal(r.json().code, 'FST_ERR_CTP_INVALID_JSON_BODY', `${url}: ${r.body}`);
    }
  });

  test('a goal is checked field by field, and nothing is stored when one is wrong', async () => {
    assert.deepEqual(await refused('POST', '/api/goals', { targetAmount: 100_000, targetDate: inAYear }), {
      error: 'Give the goal a name (80 characters at most)',
      field: 'name',
    });
    assert.deepEqual(
      await refused('POST', '/api/goals', { name: 'Bike', targetAmount: '100000', targetDate: inAYear }),
      { error: 'Fill in the amount you want to save', field: 'targetAmount' },
    );
    assert.deepEqual(await refused('POST', '/api/goals', { name: 'Bike', targetAmount: 100_000, targetDate: 'soon' }), {
      error: 'Choose the date you want to have it by',
      field: 'targetDate',
    });
    assert.deepEqual(
      await refused('POST', '/api/goals', {
        name: 'Bike',
        targetAmount: 100_000,
        targetDate: inAYear,
        categoryId: randomUUID(),
      }),
      { error: 'Unknown category', field: 'categoryId' },
      'a category that does not exist',
    );
    assert.deepEqual(
      await refused('POST', '/api/goals', { name: 'Bike', targetAmount: 100_000, targetDate: '2020-01-01' }),
      { error: 'The target date must be after the start date', field: 'targetDate' },
    );
    assert.deepEqual((await owner.get('/api/goals')).goals, [], 'nothing was stored');

    const { id } = await owner.ok(
      'POST',
      '/api/goals',
      { name: 'Bike', targetAmount: 100_000, targetDate: inAYear, balance: 10_000 },
      201,
    );
    assert.deepEqual(await refused('PATCH', `/api/goals/${id}`, { deposit: 0 }), {
      error: 'Fill in an amount to add or take out',
      field: 'deposit',
    });
    assert.deepEqual(await refused('PATCH', `/api/goals/${id}`, { deposit: 5_000, balance: 1 }), {
      error: 'Send either a new balance or an amount to add, not both',
      field: 'deposit',
    });
    assert.deepEqual(await refused('PATCH', `/api/goals/${id}`, { deposit: -20_000 }), {
      error: 'You can take out €100.00 at most',
      field: 'deposit',
    });
    assert.deepEqual(
      await owner.ok('PATCH', `/api/goals/${id}`, { deposit: 20_000 }),
      { ok: true, nudges: 1 },
      'from 10% to 30%: the 25% milestone',
    );
    const [goal] = (await owner.get('/api/goals')).goals;
    assert.deepEqual([goal.name, goal.balance, goal.progress], ['Bike', 30_000, 30]);
    assert.equal((await owner.call('PATCH', `/api/goals/${randomUUID()}`, { deposit: 1 })).statusCode, 404);
    assert.deepEqual(await owner.ok('DELETE', `/api/goals/${id}`), { ok: true });
    assert.equal((await owner.call('DELETE', `/api/goals/${id}`)).statusCode, 404);
  });

  test('setting aside and the look take only the values they know', async () => {
    assert.deepEqual(await refused('PATCH', '/api/set-aside', { smoothBills: 'yes' }), {
      error: 'smoothBills must be true or false',
      field: 'smoothBills',
    });
    const on = await owner.ok('PATCH', '/api/set-aside', { smoothBills: true });
    assert.equal(typeof on.freeToSpend, 'number');
    assert.equal((await owner.get('/api/set-aside')).bills.smoothing, true);
    assert.deepEqual(await refused('POST', `/api/set-aside/payday/${randomUUID()}`, { action: 'later' }), {
      error: 'Choose done, skip or transfer',
      field: 'action',
    });
    assert.equal(
      (await owner.call('POST', `/api/set-aside/payday/${randomUUID()}`, { action: 'skip' })).statusCode,
      404,
    );

    assert.deepEqual(await refused('PUT', '/api/look', { theme: 'neon', mode: 'dark' }), {
      error: 'Choose one of the themes: violet, ocean, forest, sunset, rose, slate',
      field: 'theme',
    });
    assert.deepEqual(await owner.ok('PUT', '/api/look', { theme: 'forest', mode: 'dark' }), {
      theme: 'forest',
      mode: 'dark',
    });
    assert.deepEqual((await owner.get('/api/me')).look, { theme: 'forest', mode: 'dark' });
    assert.ok((await owner.get('/api/categories')).length > 50, 'the categories, as the contract describes them');
  });
});
