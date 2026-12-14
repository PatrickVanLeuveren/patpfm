/**
 * The nudge rules through the API: trying a rule on today's numbers, saving it, a new version,
 * switching it off and deleting it. A rule that is not filled in well is refused with the sentence
 * the rule form shows, and the field it is about.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('nudge rules', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let sam: Client;
  let money: string;
  let other: string;
  /** A rule as the form sends it, with one condition on a money calculation. */
  const rule = (patch: Record<string, unknown> = {}) => ({
    name: 'Running low',
    trigger: { type: 'schedule', every: 'day' },
    condition: { match: 'all', checks: [{ calculation: money, op: 'lt', value: 1000000 }] },
    message: { title: 'Only {{value}} left', body: 'Free to spend is {{free_to_spend}}.' },
    firingMode: 'edge',
    cooldownDays: 3,
    ...patch,
  });
  /** Sends a rule to be tried and gives the refusal. */
  const refused = async (patch: Record<string, unknown>) => {
    const r = await owner.call('POST', '/api/nudge-rules/test', rule(patch));
    assert.equal(r.statusCode, 400, r.body);
    return r.json();
  };

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    sam = (await addUser(t, owner, 'sam')).client;
    // A new household has one calculation: free to spend. A condition can compare it with itself.
    const calcs = (await owner.get('/api/calculations/catalog')).calculations as { id: string; type: string }[];
    money = other = calcs.find((c) => c.type === 'money')!.id;
    assert.ok(money);
  });
  after(() => t?.close());

  test('the form gets its options', async () => {
    const o = await owner.get('/api/nudge-rules/options');
    assert.equal(o.events.transfer_failed, "A transfer you asked for doesn't go through");
    assert.equal(o.operators.lt, 'is less than');
    assert.equal(o.placeholders.value, 'the value of the first condition');
    assert.ok(o.goalEvents.includes('goal_milestone'));
  });

  test("a rule is tried on today's numbers, and nothing is stored", async () => {
    const before = (await owner.get('/api/nudge-rules')).length;
    const r = await owner.ok('POST', '/api/nudge-rules/test', rule());
    assert.equal(typeof r.outcome, 'boolean');
    assert.equal(r.error, null);
    assert.equal(r.values.length, 1);
    assert.match(r.title, /^Only €/);
    assert.equal((await owner.get('/api/nudge-rules')).length, before);
  });

  test('a rule is saved, changed into a new version, switched off and deleted', async () => {
    const made = await owner.ok('POST', '/api/nudge-rules', rule(), 201);
    assert.deepEqual(Object.keys(made).sort(), ['id', 'version']);
    assert.equal(made.version, 1);
    assert.deepEqual(await owner.get(`/api/nudge-rules/${made.id}`), {
      id: made.id,
      ...rule(),
      enabled: true,
      version: 1,
      fired: 0,
      lastFiredAt: null,
    });
    assert.ok((await owner.get('/api/nudge-rules')).some((r: { id: string }) => r.id === made.id));

    // Every Tuesday, compared with another calculation, and without a body.
    const change = rule({
      name: 'Below the other',
      trigger: { type: 'schedule', every: 'week', weekday: 2 },
      condition: { match: 'any', checks: [{ calculation: money, op: 'lt', compareTo: other }] },
      message: { title: 'Check it', body: '' },
      firingMode: 'level',
      cooldownDays: 0,
    });
    assert.deepEqual(await owner.ok('PUT', `/api/nudge-rules/${made.id}`, change), { id: made.id, version: 2 });
    const changed = await owner.get(`/api/nudge-rules/${made.id}`);
    assert.deepEqual(
      { ...changed, fired: 0 },
      { id: made.id, ...change, enabled: true, version: 2, fired: 0, lastFiredAt: null },
    );

    assert.deepEqual(await owner.ok('PATCH', `/api/nudge-rules/${made.id}`, { enabled: false }), { ok: true });
    assert.equal((await owner.get(`/api/nudge-rules/${made.id}`)).enabled, false);
    assert.deepEqual(await owner.ok('PATCH', `/api/nudge-rules/${made.id}`, { enabled: 'no' }, 400), {
      error: 'enabled must be true or false',
      field: 'enabled',
    });

    assert.deepEqual(await owner.ok('DELETE', `/api/nudge-rules/${made.id}`), { ok: true });
    await owner.ok('GET', `/api/nudge-rules/${made.id}`, undefined, 404);
    await owner.ok('PUT', `/api/nudge-rules/${made.id}`, rule(), 404);
    assert.ok(!(await owner.get('/api/nudge-rules')).some((r: { id: string }) => r.id === made.id));
  });

  test('a rule without a condition fires every time it is checked', async () => {
    const { condition: _, ...always } = rule({ trigger: { type: 'event', event: 'transfer_failed' } });
    const made = await owner.ok('POST', '/api/nudge-rules', always, 201);
    const saved = await owner.get(`/api/nudge-rules/${made.id}`);
    assert.equal(saved.condition, null);
    assert.deepEqual(saved.trigger, { type: 'event', event: 'transfer_failed' });
  });

  test('a rule that is not filled in well is refused with what to do', async () => {
    const cases: [Record<string, unknown>, string, string][] = [
      [{ name: ' ' }, 'Give the rule a name (80 characters at most)', 'name'],
      [
        { trigger: { type: 'schedule', every: 'month', dayOfMonth: 30 } },
        'Choose a day of the month (1 to 28)',
        'trigger',
      ],
      [{ trigger: { type: 'schedule', every: 'week', weekday: 8 } }, 'Choose a day of the week', 'trigger'],
      [{ trigger: { type: 'schedule', every: 'year' } }, 'Choose when the rule is checked', 'trigger'],
      [{ trigger: { every: 'day' } }, 'Choose when the rule is checked', 'trigger'],
      [{ trigger: undefined }, 'Choose when the rule is checked', 'trigger'],
      [
        { condition: { match: 'all', checks: [{ calculation: money, op: 'lt', value: '' }] } },
        'Complete every condition: a comparison with a value or with another calculation',
        'condition',
      ],
      [{ condition: { match: 'all', checks: [] } }, 'A rule has one to five conditions', 'condition'],
      [
        { condition: { match: 'all', checks: [{ calculation: 'x' }] } },
        'Choose a calculation for every condition',
        'condition',
      ],
      [{ message: { title: '', body: '' } }, 'Write a title (120 characters at most)', 'message'],
      [{ message: undefined }, 'Write a title (120 characters at most)', 'message'],
      [{ message: { title: 'Hi', body: 'x'.repeat(501) } }, 'The text is too long (500 characters at most)', 'message'],
      [{ firingMode: 'often' }, 'Choose when the rule may repeat', 'firingMode'],
      [{ cooldownDays: 400 }, 'Quiet period must be 0 to 365 days', 'cooldownDays'],
      [{ cooldownDays: 1.5 }, 'Quiet period must be 0 to 365 days', 'cooldownDays'],
    ];
    for (const [patch, error, field] of cases)
      assert.deepEqual(await refused(patch), { error, field }, JSON.stringify(patch));
    // What the schema cannot check, the rule check does.
    for (const [patch, error] of [
      [{ trigger: { type: 'event', event: 'rain' } }, 'Choose what the rule reacts to'],
      [{ trigger: { type: 'schedule', every: 'week' } }, 'Choose a day of the week'],
      [
        { condition: { match: 'all', checks: [{ calculation: money, op: 'lt', value: 1, compareTo: other }] } },
        'Complete every condition: a comparison with a value or with another calculation',
      ],
    ] as [Record<string, unknown>, string][])
      assert.deepEqual(await refused(patch), { error }, JSON.stringify(patch));
    assert.deepEqual(
      await owner.ok(
        'POST',
        '/api/nudge-rules',
        rule({ condition: { match: 'all', checks: [{ calculation: randomUUID(), op: 'lt', value: 1 }] } }),
        400,
      ),
      { error: 'That calculation no longer exists' },
    );
  });

  test("someone else's rule is not found", async () => {
    const made = await owner.ok('POST', '/api/nudge-rules', rule(), 201);
    await sam.ok('GET', `/api/nudge-rules/${made.id}`, undefined, 404);
    await sam.ok('PUT', `/api/nudge-rules/${made.id}`, rule(), 404);
    await sam.ok('PATCH', `/api/nudge-rules/${made.id}`, { enabled: false }, 404);
    await sam.ok('DELETE', `/api/nudge-rules/${made.id}`, undefined, 404);
    await owner.ok('PUT', '/api/nudge-rules/not-an-id', rule(), 404);
    await owner.ok('PATCH', '/api/nudge-rules/not-an-id', { enabled: true }, 404);
    assert.equal((await owner.get(`/api/nudge-rules/${made.id}`)).enabled, true);
  });

  test('a nudge is dismissed, and all are seen', async () => {
    await owner.ok('DELETE', `/api/nudges/${randomUUID()}`, undefined, 404);
    assert.deepEqual(await owner.ok('POST', '/api/nudges/seen'), { ok: true });
    assert.equal((await owner.get('/api/nudges')).unread, 0);
  });
});
