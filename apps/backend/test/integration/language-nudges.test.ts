/**
 * Nudges and what writes them, in the language of the user they are for: a nudge is written in
 * Dutch for a Dutch user, with the amounts as Dutch writes them, and the same event gives another
 * user the English one. A rule whose wording was changed has no Dutch one and shows as it was
 * written, until the rule carries a Dutch wording of its own. The challenges and the allowances
 * check answer in the reader's language too.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { AllowanceCheck, ChallengesAnswer, Nudge } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('nudges in the language of the user', { skip }, () => {
  let t: TestApp;
  let dutch: Client;
  let english: Client;
  let goal: string;
  let day: (n: number) => string;

  /** A goal of €1,000 with nothing in it yet; the first goal brings the example rules. */
  const addGoal = async (who: Client) =>
    (await who.ok('POST', '/api/goals', { name: 'Bike', targetAmount: 100000, targetDate: day(200) }, 201))
      .id as string;
  /** The nudges about a milestone, newest first, with the spaces Dutch amounts have made plain. */
  const told = async (who: Client) =>
    ((await who.get('/api/nudges')).items as Nudge[])
      .filter((n) => n.reason.event === 'goal_milestone')
      .map((n) => ({ title: n.title, body: n.body.replace(/\s/g, ' ') }));

  before(async () => {
    t = await startApp();
    dutch = await signIn(t);
    english = (await addUser(t, dutch, 'noa')).client;
    const d = t.src.dates;
    day = (n) => d.addDays(d.today(), n);
    await dutch.ok('PUT', '/api/language', { language: 'nl' });
    goal = await addGoal(dutch);
  });
  after(() => t?.close());

  test('a milestone is told in Dutch to a Dutch user, with the amounts as Dutch writes them', async () => {
    assert.deepEqual(await dutch.ok('PATCH', `/api/goals/${goal}`, { deposit: 30000 }), { ok: true, nudges: 1 });
    assert.deepEqual(await told(dutch), [
      { title: 'Bike: 25% gespaard 🎉', body: 'Dat is € 300,00 van je doel van € 1.000,00. Ga zo door!' },
    ]);
  });

  test('the same milestone is told in English to another user', async () => {
    const theirs = await addGoal(english);
    assert.deepEqual(await english.ok('PATCH', `/api/goals/${theirs}`, { deposit: 30000 }), { ok: true, nudges: 1 });
    assert.deepEqual(await told(english), [
      { title: 'Bike: 25% saved 🎉', body: "That's €300.00 of your €1,000.00 target. Keep it up!" },
    ]);
  });

  test('a refusal with an amount in it comes in Dutch', async () => {
    const r = await dutch.ok('PATCH', `/api/goals/${goal}`, { deposit: -40000 }, 400);
    assert.equal(r.error.replace(/\s/g, ' '), 'Je kunt er hooguit € 300,00 uit halen');
    assert.equal(
      (await dutch.ok('PATCH', `/api/goals/${goal}`, { targetDate: day(-900) }, 400)).error,
      'De einddatum moet na de startdatum liggen',
    );
  });

  test('a rule whose wording was changed shows as written, and in Dutch once it has a Dutch wording', async () => {
    const rule = ((await dutch.get('/api/nudge-rules')) as { id: string; name: string }[]).find(
      (r) => r.name === 'Savings milestone reached',
    )!;
    await dutch.ok('PUT', `/api/nudge-rules/${rule.id}`, {
      name: rule.name,
      trigger: { type: 'event', event: 'goal_milestone' },
      condition: null,
      message: { title: '{{goal}} is at {{milestone}}', body: 'Still {{remaining}} to go.' },
      firingMode: 'level',
      cooldownDays: 0,
    });
    await dutch.ok('PATCH', `/api/goals/${goal}`, { deposit: 20000 });
    assert.deepEqual((await told(dutch))[0], { title: 'Bike is at 50%', body: 'Still € 500,00 to go.' });

    // The rule form writes the English wording only; a Dutch one is kept next to it in the version.
    await t.pool.query(
      `UPDATE nudge_rule_version v SET message = message || $2::jsonb FROM nudge_rule r
        WHERE r.id = $1 AND v.rule_id = r.id AND v.version = r.active_version`,
      [
        rule.id,
        JSON.stringify({ nl: { title: '{{goal}} staat op {{milestone}}', body: 'Nog {{remaining}} te gaan.' } }),
      ],
    );
    await dutch.ok('PATCH', `/api/goals/${goal}`, { deposit: 25000 });
    assert.deepEqual((await told(dutch))[0], { title: 'Bike staat op 75%', body: 'Nog € 250,00 te gaan.' });
    // The rule itself is shown as it was written, in English: the admin side has one language.
    const shown = (await dutch.get(`/api/nudge-rules/${rule.id}`)) as { message: { title: string } };
    assert.equal(shown.message.title, '{{goal}} is at {{milestone}}');
  });

  test('the challenges are offered in the language of who asks', async () => {
    const titles = async (who: Client) => ((await who.get('/api/challenges')) as ChallengesAnswer).offers[0];
    const mine = await titles(dutch);
    assert.equal(mine.title, 'Een weekend zonder uitgaven');
    assert.match(mine.what, /^Geef niets uit op zaterdag \d+ \p{L}+ en de zondag erna\. /u);
    const theirs = await titles(english);
    assert.equal(theirs.title, 'A no-spend weekend');
    assert.match(theirs.what, /^Spend nothing on Saturday \d+ \p{L}+ and the Sunday after it\. /u);
  });

  test('the allowances check uses the Dutch names', async () => {
    const check = async (who: Client) =>
      ((await who.get('/api/allowances')) as AllowanceCheck).items.map((i) => [i.name, i.why]);
    assert.deepEqual((await check(dutch)).slice(0, 3), [
      ['Zorgtoeslag', 'De app ziet geen zorgpremie op je rekeningen.'],
      ['Huurtoeslag', 'De app ziet geen huur op je rekeningen.'],
      ['Kinderopvangtoeslag', 'De app ziet geen kinderopvang op je rekeningen.'],
    ]);
    assert.deepEqual((await check(dutch))[3][0], 'Studentenreisproduct');
    assert.deepEqual((await check(english)).slice(0, 3), [
      ['Care allowance', 'The app sees no health insurance premium on your accounts.'],
      ['Rent allowance', 'The app sees no rent on your accounts.'],
      ['Childcare allowance', 'The app sees no childcare on your accounts.'],
    ]);
  });
});
