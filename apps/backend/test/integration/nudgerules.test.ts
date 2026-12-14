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
      offer: { offer: 'event' },
      enabled: true,
      version: 1,
      fired: 0,
      acted: 0,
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
      {
        id: made.id,
        ...change,
        offer: { offer: 'event' },
        enabled: true,
        version: 2,
        fired: 0,
        acted: 0,
        lastFiredAt: null,
      },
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
      [{ offer: { offer: 'later' } }, 'Choose what the nudge offers', 'offer'],
      [{ offer: 'screen' }, 'Choose what the nudge offers', 'offer'],
      [
        { offer: { offer: 'event', label: 'x'.repeat(41) } },
        'Write the text of the button (40 characters at most)',
        'offer',
      ],
      [{ offer: { offer: 'screen', label: 'Go', screen: 'admin' } }, 'Choose the screen the button opens', 'offer'],
      [
        { offer: { offer: 'screen', label: 'Go', screen: 'pay', item: '../x' } },
        'Choose a part of that screen',
        'offer',
      ],
    ];
    for (const [patch, error, field] of cases)
      assert.deepEqual(await refused(patch), { error, field }, JSON.stringify(patch));
    // What the schema cannot check, the rule check does.
    for (const [patch, error] of [
      [{ trigger: { type: 'event', event: 'rain' } }, 'Choose what the rule reacts to'],
      [{ trigger: { type: 'schedule', every: 'week' } }, 'Choose a day of the week'],
      [{ offer: { offer: 'screen', screen: 'goals' } }, 'Write the text of the button (40 characters at most)'],
      [{ offer: { offer: 'screen', label: 'Go' } }, 'Choose the screen the button opens'],
      [{ offer: { offer: 'screen', label: 'Go', screen: 'goals', item: 'owed' } }, 'Choose a part of that screen'],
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

  test("a rule's own button reaches its nudges, and following one is counted", async () => {
    // Daily rules without a condition: the day's first run sends each once.
    const daily = (name: string, offer: Record<string, unknown>, condition: unknown = null) =>
      owner.ok('POST', '/api/nudge-rules', rule({ name, condition, message: { title: name, body: '' }, offer }), 201);
    const plan = await daily('Plan your payday', {
      offer: 'screen',
      label: 'Plan {{free_to_spend}}',
      screen: 'goals',
      item: 'payday',
    });
    await daily('Only telling', { offer: 'none' });
    // On free to spend, the event's own button opens its explanation; the rule gives it another text.
    await daily('Low today', { offer: 'event', label: 'How come?' }, rule().condition);
    await daily('Low as usual', { offer: 'event' }, rule().condition);

    assert.deepEqual((await owner.get(`/api/nudge-rules/${plan.id}`)).offer, {
      offer: 'screen',
      label: 'Plan {{free_to_spend}}',
      screen: 'goals',
      item: 'payday',
    });
    const tried = await owner.ok(
      'POST',
      '/api/nudge-rules/test',
      rule({ offer: { offer: 'event', label: 'How come?' } }),
    );
    assert.deepEqual(tried.actions, [{ label: 'How come?', screen: 'free-to-spend' }]);
    assert.equal(tried.filled, false);
    const failed = await owner.ok(
      'POST',
      '/api/nudge-rules/test',
      rule({ trigger: { type: 'event', event: 'transfer_failed' }, condition: null }),
    );
    assert.deepEqual(failed.actions, [{ label: 'Try again', screen: 'pay' }]);
    assert.equal(failed.filled, true, 'a failed transfer brings its own payment');
    const options = await owner.get('/api/nudge-rules/options');
    assert.deepEqual(
      options.screens.find((s: { screen: string }) => s.screen === 'goals'),
      { screen: 'goals', name: 'Goals', parts: [{ item: 'payday', name: 'Payday' }] },
    );

    const { refreshAll } = await import('../../src/recompute.js');
    await refreshAll('day_passed', (e) => {
      throw e;
    });
    const items = (await owner.get('/api/nudges')).items as { id: string; title: string; actions: unknown[] }[];
    const sent = (title: string) => {
      const n = items.find((x) => x.title === title);
      assert.ok(n, `${title}: ${items.map((x) => x.title).join(' | ')}`);
      return n;
    };
    assert.deepEqual(sent('Plan your payday').actions, [
      { label: (sent('Plan your payday').actions[0] as { label: string }).label, screen: 'goals', item: 'payday' },
    ]);
    assert.match((sent('Plan your payday').actions[0] as { label: string }).label, /^Plan -?€/);
    assert.deepEqual(sent('Only telling').actions, []);
    assert.deepEqual(sent('Low today').actions, [{ label: 'How come?', screen: 'free-to-spend' }]);
    assert.deepEqual(sent('Low as usual').actions, [{ label: 'See how it adds up', screen: 'free-to-spend' }]);

    await owner.ok('POST', `/api/nudges/${sent('Plan your payday').id}/acted`);
    const counted = await owner.get(`/api/nudge-rules/${plan.id}`);
    assert.equal(counted.fired, 1);
    assert.equal(counted.acted, 1);
    assert.equal(typeof counted.lastFiredAt, 'string');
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
