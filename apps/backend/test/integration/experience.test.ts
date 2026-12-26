/**
 * How much of the app a user sees, through the API: every user is in a group and gets its layout
 * with `/api/me`; an administrator makes a layout, gives it to a group or to one user; a user
 * chooses their own group. Only administrators change what users see.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { ExperienceChoice, LayoutsAnswer, Me } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('experience: groups and layouts', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let noa: { id: string; client: Client };
  let sam: { id: string; client: Client };
  const me = async (who: Client) => (await who.get('/api/me')) as Me;
  const overview = async () => (await owner.get('/api/admin/layouts')) as LayoutsAnswer;
  const shown = (m: Me, page: string) => m.experience.layout.pages[page].map((e) => e.id);

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    noa = await addUser(t, owner, 'noa');
    sam = await addUser(t, owner, 'sam', { prototype: 'couple_renting' });
  });
  after(() => t.close());

  test('a new user is put in the group that fits what they have', async () => {
    // Nothing yet: just the basics. A household with an investment plan: everything.
    const a = await me(noa.client);
    assert.equal(a.experience.type, 'essentials');
    assert.deepEqual(a.experience.layout.nav, ['home', 'pay', 'transactions', 'nudges']);
    assert.ok(!shown(a, 'home').includes('measures'));
    assert.deepEqual(shown(a, 'pay'), ['asked', 'scheduled', 'payees', 'recent']);
    assert.deepEqual(shown(a, 'picture'), ['stats', 'have', 'facts']);
    assert.equal(a.experience.layout.pages.home.find((e) => e.id === 'free')?.variant, 'simple');
    const b = await me(sam.client);
    assert.equal(b.experience.type, 'expert');
    assert.ok(b.experience.layout.nav.includes('outlook'));
    const users = (await overview()).users;
    assert.equal(users.find((u) => u.id === noa.id)?.chosenBy, 'app');
    assert.match(users.find((u) => u.id === sam.id)!.reasons.join(), /investment plan/);
  });

  test('a user chooses their own group and gets its screens, in their language', async () => {
    const before = (await noa.client.get('/api/experience')) as ExperienceChoice;
    assert.equal(before.type, 'essentials');
    assert.equal(before.types.length, 4);
    const chosen = (await noa.client.ok('PUT', '/api/experience', { type: 'planner' })) as ExperienceChoice;
    assert.equal(chosen.type, 'planner');
    assert.equal(chosen.chosenBy, 'user');
    assert.ok((await me(noa.client)).experience.layout.nav.includes('outlook'));
    const refused = await noa.client.call('PUT', '/api/experience', { type: 'wizard' });
    assert.equal(refused.statusCode, 400);
    assert.equal(refused.json().error, 'Choose how much you want to see');
    await noa.client.ok('PUT', '/api/language', { language: 'nl' });
    assert.equal(((await noa.client.get('/api/experience')) as ExperienceChoice).types[0].name, 'Alleen de basis');
    await noa.client.ok('PUT', '/api/language', { language: 'en' });
    // The other user is where they were.
    assert.equal((await me(sam.client)).experience.type, 'expert');
  });

  test('an administrator makes a layout and gives it to a group: every user of the group follows', async () => {
    const { id } = await owner.ok(
      'POST',
      '/api/admin/layouts',
      { name: 'Planner, short', copyOf: 'builtin:planner' },
      201,
    );
    await owner.ok('PUT', `/api/admin/layouts/${id}`, {
      name: 'Planner, short',
      description: 'Outlook first',
      nav: ['home', 'outlook', 'goals'],
      pages: {
        home: [
          { id: 'comingup', width: 'full' },
          { id: 'free', variant: 'simple' },
        ],
      },
    });
    // Until it is given to the group nothing changes for its users.
    assert.ok((await me(noa.client)).experience.layout.nav.includes('pay'));
    await owner.ok('PUT', '/api/admin/experiences/planner/layout', { layoutId: id });
    const m = await me(noa.client);
    assert.deepEqual(m.experience.layout.nav, ['home', 'outlook', 'goals']);
    assert.deepEqual(m.experience.layout.pages.home, [
      { id: 'comingup', width: 'full', variant: 'full' },
      { id: 'free', width: 'half', variant: 'simple' },
    ]);
    assert.equal(m.experience.personal, false);
    // Another group is not touched.
    assert.ok((await me(sam.client)).experience.layout.nav.includes('pay'));
    const o = await overview();
    assert.deepEqual(o.layouts.find((l) => l.id === id)?.groups, ['planner']);
    assert.equal(o.groups.find((g) => g.key === 'planner')?.layoutId, id);
    // A layout a group uses stays.
    assert.equal((await owner.call('DELETE', `/api/admin/layouts/${id}`)).statusCode, 409);
    // Back to the one that comes with the app; then it can go.
    await owner.ok('PUT', '/api/admin/experiences/planner/layout', { layoutId: 'builtin:planner' });
    assert.ok((await me(noa.client)).experience.layout.nav.includes('pay'));
    await owner.ok('DELETE', `/api/admin/layouts/${id}`);
    assert.ok(!(await overview()).layouts.some((l) => l.id === id));
  });

  test('a layout for one user wins from the group, until the user chooses a group themselves', async () => {
    const { id } = await owner.ok(
      'POST',
      '/api/admin/layouts',
      { name: 'For sam', copyOf: 'builtin:expert', forUser: sam.id },
      201,
    );
    await owner.ok('PUT', `/api/admin/layouts/${id}`, {
      name: 'For sam',
      description: '',
      nav: ['home', 'investments'],
      pages: {},
    });
    let m = await me(sam.client);
    assert.equal(m.experience.personal, true);
    assert.deepEqual(m.experience.layout.nav, ['home', 'investments']);
    assert.equal((await overview()).layouts.find((l) => l.id === id)?.users, 1);
    // The group changes, the layout of their own stays.
    await owner.ok('PATCH', `/api/admin/users/${sam.id}/experience`, { type: 'guided' });
    m = await me(sam.client);
    assert.equal(m.experience.type, 'guided');
    assert.deepEqual(m.experience.layout.nav, ['home', 'investments']);
    // The user's own choice wins.
    await sam.client.ok('PUT', '/api/experience', { type: 'expert' });
    m = await me(sam.client);
    assert.equal(m.experience.personal, false);
    assert.ok(m.experience.layout.nav.includes('insights'));
    // Given again, and taken away by removing the layout: back to the group's.
    await owner.ok('PATCH', `/api/admin/users/${sam.id}/experience`, { layoutId: id });
    assert.equal((await me(sam.client)).experience.personal, true);
    await owner.ok('DELETE', `/api/admin/layouts/${id}`);
    assert.equal((await me(sam.client)).experience.personal, false);
  });

  test('what cannot be a layout is refused with a sentence', async () => {
    const { id } = await owner.ok('POST', '/api/admin/layouts', { name: 'Try', copyOf: 'builtin:guided' }, 201);
    const put = (body: object) =>
      owner.call('PUT', `/api/admin/layouts/${id}`, { name: 'Try', description: '', ...body });
    let r = await put({ nav: ['pay'], pages: {} });
    assert.equal(r.statusCode, 400);
    assert.deepEqual(r.json(), { error: 'Home is always in the menu', field: 'nav' });
    r = await put({ nav: ['home'], pages: { goals: [] } });
    assert.match(r.json().error, /does not work without/);
    assert.equal(
      (
        await owner.call('PUT', '/api/admin/layouts/builtin:guided', {
          name: 'x',
          description: '',
          nav: ['home'],
          pages: {},
        })
      ).statusCode,
      404,
    );
    assert.equal((await owner.call('POST', '/api/admin/layouts', { name: 'x', copyOf: 'nothing' })).statusCode, 404);
    assert.equal(
      (await owner.call('PUT', '/api/admin/experiences/guided/layout', { layoutId: 'builtin:expert' })).statusCode,
      400,
    );
    assert.equal((await owner.call('PUT', '/api/admin/experiences/wizard/layout', { layoutId: id })).statusCode, 404);
    await owner.ok('DELETE', `/api/admin/layouts/${id}`);
  });

  test('only an administrator sees or changes the layouts', async () => {
    assert.equal((await noa.client.call('GET', '/api/admin/layouts')).statusCode, 403);
    assert.equal(
      (await noa.client.call('POST', '/api/admin/layouts', { name: 'Mine', copyOf: 'builtin:expert' })).statusCode,
      403,
    );
    assert.equal(
      (await noa.client.call('PATCH', `/api/admin/users/${sam.id}/experience`, { type: 'essentials' })).statusCode,
      403,
    );
    assert.equal((await me(sam.client)).experience.type, 'expert');
  });
});
