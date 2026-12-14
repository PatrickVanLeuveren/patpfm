/**
 * Life events through the API: the user adds what is coming or happened, each with a plan of what to
 * save for and what to arrange. A goal made from the plan is linked to the event; the points to
 * arrange are ticked off. Nothing of one user reaches another.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

interface PlanGoal {
  key: string;
  name: string;
  amount: number;
  categoryId: string | null;
  targetDate: string;
  goal: { id: string; target: number; balance: number; progress: number } | null;
}
interface Event {
  id: string;
  kind: string;
  label: string;
  on: string;
  planned: boolean;
  goals: PlanGoal[];
  checks: { key: string; done: boolean; href: string | null }[];
}

describe('life events', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let today: string;
  let addMonths: (d: never, n: number) => string;
  const events = async (who: Client) => (await who.get('/api/life-events')).events as Event[];

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noor')).client;
    today = t.src.dates.today();
    addMonths = t.src.dates.addMonths as never;
  });
  after(() => t?.close());

  test('a planned home comes with what to save for and what to arrange', async () => {
    const on = addMonths(today as never, 8);
    const { id } = await owner.ok('POST', '/api/life-events', { kind: 'home_bought', on }, 201);
    const [e] = await events(owner);
    assert.equal(e.id, id);
    assert.equal(e.label, 'Buying a home');
    assert.equal(e.planned, true);
    assert.deepEqual(
      e.goals.map((g) => [g.key, g.targetDate, g.goal]),
      [
        ['buying_costs', on, null],
        ['moving', on, null],
      ],
    );
    assert.ok(e.checks.some((k) => k.key === 'life_insurance' && !k.done));
    assert.equal(e.checks.find((k) => k.key === 'mortgage')?.href, '#mortgage');
    const kinds = (await owner.get('/api/life-events')).kinds as { kind: string }[];
    assert.deepEqual(
      kinds.map((k) => k.kind),
      ['living_together', 'home_bought', 'wedding', 'baby'],
    );
  });

  test('saving for a point of the plan makes a goal linked to the event', async () => {
    const [e] = await events(owner);
    const g = e.goals[0];
    const { id } = await owner.ok(
      'POST',
      '/api/goals',
      {
        name: g.name,
        categoryId: g.categoryId,
        targetAmount: 1_200_000,
        targetDate: g.targetDate,
        lifeEventId: e.id,
        planKey: g.key,
      },
      201,
    );
    const [after] = await events(owner);
    assert.deepEqual(after.goals[0].goal, { id, target: 1_200_000, balance: 0, progress: 0 });
    const goal = ((await owner.get('/api/goals')).goals as { id: string; lifeEventId: string | null }[]).find(
      (x) => x.id === id,
    );
    assert.equal(goal?.lifeEventId, e.id);
    // Another user cannot save for this event.
    await other.ok(
      'POST',
      '/api/goals',
      { name: 'Mine', targetAmount: 1000, targetDate: g.targetDate, lifeEventId: e.id, planKey: g.key },
      400,
    );
  });

  test('ticking off points, moving the day, and removing keeps the goal', async () => {
    const [e] = await events(owner);
    await owner.ok('PATCH', `/api/life-events/${e.id}`, { done: ['advice', 'life_insurance'] });
    await owner.ok('PATCH', `/api/life-events/${e.id}`, { done: ['nonsense'] }, 400);
    const past = addMonths(today as never, -2);
    await owner.ok('PATCH', `/api/life-events/${e.id}`, { on: past });
    const [moved] = await events(owner);
    assert.equal(moved.label, 'Bought a home');
    assert.equal(moved.planned, false);
    assert.deepEqual(
      moved.checks.filter((k) => k.done).map((k) => k.key),
      ['advice', 'life_insurance'],
    );
    // Close or past: save within a year from today.
    assert.equal(moved.goals[1].targetDate, addMonths(today as never, 12));
    await owner.ok('PATCH', `/api/life-events/${e.id}`, { on: addMonths(today as never, 200) }, 400);

    // Another user can neither change nor remove it.
    await other.ok('PATCH', `/api/life-events/${e.id}`, { done: [] }, 404);
    await other.ok('DELETE', `/api/life-events/${e.id}`, undefined, 404);
    assert.equal((await events(other)).length, 0);

    const goalId = moved.goals[0].goal!.id;
    await owner.ok('DELETE', `/api/life-events/${e.id}`);
    assert.equal((await events(owner)).length, 0);
    const goal = ((await owner.get('/api/goals')).goals as { id: string; lifeEventId: string | null }[]).find(
      (x) => x.id === goalId,
    );
    assert.ok(goal, 'the goal stays');
    assert.equal(goal.lifeEventId, null);
  });

  test('planned events come before what happened, soonest first', async () => {
    await owner.ok('POST', '/api/life-events', { kind: 'wedding', on: addMonths(today as never, 14) }, 201);
    await owner.ok('POST', '/api/life-events', { kind: 'baby', on: addMonths(today as never, 5) }, 201);
    await owner.ok('POST', '/api/life-events', { kind: 'living_together', on: addMonths(today as never, -20) }, 201);
    assert.deepEqual(
      (await events(owner)).map((e) => e.label),
      ['A baby on the way', 'Getting married', 'Moved in together'],
    );
  });
});
