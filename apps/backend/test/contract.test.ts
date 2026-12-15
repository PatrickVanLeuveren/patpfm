/**
 * The API contract (`@patpfm/api-contract`): the routes in it are registered with their schema,
 * a request that does not follow it gets the sentence its schema gives, docs/openapi.yaml shows
 * it, and every route outside it is on the list below, which only gets shorter.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import {
  contractRoutes,
  GoalChange,
  GoalView,
  LookBody,
  NewGoal,
  PaydayAnswer,
  type Route,
} from '@patpfm/api-contract';
import { withContract } from '@patpfm/api-contract/openapi';
import { answerProblem, compileRequest, problemOf } from '../src/validation.js';

/** What the request checks answer for a body. */
const refusal = (schema: object, body: unknown) => {
  const check = compileRequest(schema, 'body');
  return check(body) ? null : problemOf(check.errors ?? []);
};

test('a request that does not follow the contract gets the sentence of the field that is wrong', () => {
  const goal = { name: 'Trip', targetAmount: 100_000, targetDate: '2027-06-01' };
  assert.equal(refusal(NewGoal, goal), null);
  assert.deepEqual(
    refusal(NewGoal, { ...goal, name: undefined }),
    { error: 'Give the goal a name (80 characters at most)', field: 'name' },
    'a missing field',
  );
  assert.deepEqual(
    refusal(NewGoal, { ...goal, name: '   ' }),
    { error: 'Give the goal a name (80 characters at most)', field: 'name' },
    'only spaces',
  );
  assert.deepEqual(refusal(NewGoal, { ...goal, targetAmount: 0 }), {
    error: 'Fill in the amount you want to save',
    field: 'targetAmount',
  });
  assert.deepEqual(
    refusal(NewGoal, { ...goal, targetAmount: '1000' }),
    { error: 'Fill in the amount you want to save', field: 'targetAmount' },
    'a body is taken as sent: text is not a number',
  );
  assert.deepEqual(
    refusal(NewGoal, { ...goal, targetAmount: 10.5 }),
    { error: 'Fill in the amount you want to save', field: 'targetAmount' },
    'cents are whole',
  );
  assert.deepEqual(
    refusal(NewGoal, { ...goal, targetDate: '2027-02-30' }),
    { error: 'Choose the date you want to have it by', field: 'targetDate' },
    'a day that does not exist',
  );
  assert.deepEqual(
    refusal(NewGoal, { ...goal, categoryId: 'nope' }),
    { error: 'Unknown category', field: 'categoryId' },
    'a field that may be null',
  );
  assert.equal(
    refusal(NewGoal, { ...goal, categoryId: null, somethingElse: 1 }),
    null,
    'null where allowed; fields the contract does not name are let through',
  );
  assert.equal(refusal(GoalChange, { balance: 500 }), null, 'a change names only what changes');
  assert.deepEqual(refusal(GoalChange, { deposit: 0 }), {
    error: 'Fill in an amount to add or take out',
    field: 'deposit',
  });
  assert.deepEqual(refusal(LookBody, { theme: 'violet' }), {
    error: 'Choose light, dark or the same as your device',
    field: 'mode',
  });
  assert.deepEqual(refusal(PaydayAnswer, { action: 'later' }), {
    error: 'Choose done, skip or transfer',
    field: 'action',
  });
  assert.deepEqual(
    refusal(PaydayAnswer, { action: 'done', amounts: { a: -1 } }),
    { error: 'Fill in an amount of 0 or more for each goal', field: 'amounts' },
    'a field inside a field',
  );
  assert.deepEqual(refusal(NewGoal, null), { error: 'Send the fields as a JSON object' }, 'no body');
  // Text in the path and the query string is read as the number or yes/no it says.
  const query = compileRequest({ type: 'object', properties: { limit: { type: 'integer' } } }, 'querystring');
  const q = { limit: '20' };
  assert.ok(query(q));
  assert.deepEqual(q, { limit: 20 });
});

test('an answer is checked as it goes out: as JSON, with exactly the fields the contract names', () => {
  const goal = {
    id: '0b8f6a5e-6f0e-4c1e-9d2a-2a8f3c1d4e5f',
    name: 'Trip',
    categoryId: null,
    target: 100_000,
    balance: 40_000,
    startBalance: 0,
    startDate: '2026-01-01',
    targetDate: '2027-01-01',
    monthlyReservation: 5_000,
    category: null,
    icon: '🎯',
    progress: 40,
    remaining: 60_000,
    expectedByNow: 45_000,
    pace: 89,
    neededPerMonth: 5_000,
    daysLeft: 19,
    milestone: 25,
    state: 'behind',
    nextMilestone: 50,
    lifeEventId: null,
    laterDate: null,
  };
  assert.equal(answerProblem(GoalView, goal), null);
  assert.match(
    answerProblem(GoalView, { ...goal, lastMilestone: 25 })!,
    /must NOT have additional properties/,
    'a field the contract does not name',
  );
  assert.match(answerProblem(GoalView, { ...goal, pace: 'fast' })!, /pace/, 'a field of the wrong kind');
  assert.match(answerProblem(GoalView, { ...goal, state: 'great' })!, /state/, 'a value the contract does not know');
  const { remaining: _, ...withoutRemaining } = goal;
  assert.match(answerProblem(GoalView, withoutRemaining)!, /remaining/, 'a missing field');
});

let routes: { method: string; url: string; schema?: unknown }[] = [];
let close = async () => {};
before(async () => {
  // The app is built without a database: registering the routes does not need one.
  const { buildApp } = await import('../src/app.js');
  const { pool } = await import('../src/db.js');
  const built = await buildApp({ logger: false });
  await built.app.ready();
  routes = built.routeList;
  close = async () => {
    await built.app.close();
    await pool.end();
  };
});
after(() => close());

test('every route of the contract is registered with its schema', () => {
  for (const r of contractRoutes()) {
    const registered = routes.find((x) => x.method === r.method && x.url === r.url);
    assert.ok(registered, `${r.method} ${r.url} is in the contract but not in the backend`);
    assert.equal(
      registered.schema,
      r.schema,
      `${r.method} ${r.url}: register it with { schema: ….schema } from @patpfm/api-contract`,
    );
  }
});

/** Routes of the API that are not in the contract yet. Take a route off when it moves in; never add one. */
const NOT_YET = new URL('./not-in-contract.txt', import.meta.url);

test('a new route of the API is in the contract, and the list of routes outside it only gets shorter', () => {
  const listed = readFileSync(NOT_YET, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const inContract = new Set(contractRoutes().map((r: Route) => `${r.method} ${r.url}`));
  const outside = routes
    .filter((r) => r.url.startsWith('/api/') && !inContract.has(`${r.method} ${r.url}`))
    .map((r) => `${r.method} ${r.url}`);
  assert.deepEqual(
    outside.filter((r) => !listed.includes(r)),
    [],
    'A new route goes into packages/api-contract (its body and answers as schemas) and is registered with that schema; see packages/api-contract/README.md',
  );
  assert.deepEqual(
    listed.filter((r) => !outside.includes(r)),
    [],
    'These routes are in the contract now, or gone: take them off test/not-in-contract.txt',
  );
});

test('docs/openapi.yaml shows the contract', () => {
  const text = readFileSync(new URL('../../../docs/openapi.yaml', import.meta.url), 'utf8');
  assert.ok(
    withContract(text) === text,
    'docs/openapi.yaml does not show the contract as it is: run pnpm --filter @patpfm/api-contract openapi',
  );
});
