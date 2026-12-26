/** How much of the app a user sees: the layouts that come with the app, and checking one that is sent in. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXPERIENCES } from '@patpfm/api-contract';
import { BUILT_IN, cleanLayout, PAGES } from '../src/experience.js';

const ids = (page: string) => PAGES.find((p) => p.id === page)!.elements.map((e) => e.id);

test('experience: every layout that comes with the app is one an administrator could have made', () => {
  for (const key of EXPERIENCES) assert.deepEqual(cleanLayout(BUILT_IN[key]), BUILT_IN[key], key);
});

test('experience: each group shows at least what the group before it shows', () => {
  for (let i = 1; i < EXPERIENCES.length; i++) {
    const less = BUILT_IN[EXPERIENCES[i - 1]],
      more = BUILT_IN[EXPERIENCES[i]];
    for (const page of less.nav) assert.ok(more.nav.includes(page), `${EXPERIENCES[i]} has ${page} in the menu`);
    for (const [page, shown] of Object.entries(less.pages))
      for (const e of shown)
        assert.ok(
          more.pages[page].some((x) => x.id === e.id),
          `${EXPERIENCES[i]} shows ${page}.${e.id}`,
        );
  }
});

test('experience: the widest group has every page and every element, in full', () => {
  assert.deepEqual(
    BUILT_IN.expert.nav,
    PAGES.map((p) => p.id),
  );
  for (const p of PAGES.filter((x) => x.elements.length)) {
    assert.deepEqual(
      BUILT_IN.expert.pages[p.id].map((e) => e.id),
      ids(p.id),
    );
    assert.ok(BUILT_IN.expert.pages[p.id].every((e) => e.variant === 'full'));
  }
});

test('experience: a layout keeps its order, and gets the width and variant an element has when none is given', () => {
  const made = cleanLayout({
    nav: ['goals', 'home'],
    pages: { home: [{ id: 'accounts', variant: 'simple' }, { id: 'free', width: 'full' }, { id: 'nudges' }] },
  });
  assert.ok(!('error' in made));
  assert.deepEqual(made.nav, ['goals', 'home']);
  assert.deepEqual(made.pages.home, [
    { id: 'accounts', width: 'half', variant: 'simple' },
    { id: 'free', width: 'full', variant: 'full' },
    { id: 'nudges', width: 'full', variant: 'full' },
  ]);
  // A page it says nothing about stays as the app has it.
  assert.deepEqual(
    made.pages.outlook.map((e) => e.id),
    ids('outlook'),
  );
});

test('experience: an element with a place of its own on the page keeps its width', () => {
  // On Pay the cards stand next to the form and Sent lately under it, whatever a layout asks.
  const made = cleanLayout({ nav: ['home'], pages: { pay: [{ id: 'payees', width: 'half' }, { id: 'recent' }] } });
  assert.ok(!('error' in made));
  assert.deepEqual(made.pages.pay, [
    { id: 'payees', width: 'full', variant: 'full' },
    { id: 'recent', width: 'full', variant: 'full' },
  ]);
  assert.match(
    (cleanLayout({ nav: ['home'], pages: { picture: [{ id: 'facts' }] } }) as { error: string }).error,
    /Picture does not work without "Key figures"/,
  );
});

test('experience: a simple variant is only kept for an element that has one', () => {
  const made = cleanLayout({ nav: ['home'], pages: { home: [{ id: 'spending', variant: 'simple' }] } });
  assert.ok(!('error' in made));
  assert.equal(made.pages.home[0].variant, 'full');
});

test('experience: a layout is refused without Home, with something unknown or twice, or without what a page needs', () => {
  const refused = (layout: Parameters<typeof cleanLayout>[0]) => {
    const r = cleanLayout(layout);
    assert.ok('error' in r, JSON.stringify(layout));
    return r.error;
  };
  assert.match(refused({ nav: ['pay'], pages: {} }), /Home is always in the menu/);
  assert.match(refused({ nav: ['home', 'crypto'], pages: {} }), /no page "crypto"/);
  assert.match(refused({ nav: ['home', 'home'], pages: {} }), /twice/);
  assert.match(refused({ nav: ['home'], pages: { home: [{ id: 'weather' }] } }), /no element "weather"/);
  assert.match(refused({ nav: ['home'], pages: { home: [{ id: 'free' }, { id: 'free' }] } }), /twice/);
  assert.match(refused({ nav: ['home'], pages: { goals: [{ id: 'pots' }] } }), /does not work without "Your goals"/);
  assert.match(refused({ nav: ['home'], pages: { nudges: [] } }), /no page "nudges" with elements/);
});
