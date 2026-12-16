/**
 * Answers and explanations in the user's language, through the API: the categories, Ask (which
 * also understands a question in Dutch), the glossary and the preferences come in Dutch for a
 * Dutch user, and another user keeps English.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { AskAnswer, AskExamples, Terms } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000121';
const OTHERS = 'NL91TEST0000000122';

describe('answers in the language of a user', { skip }, () => {
  let t: TestApp;
  let dutch: Client;
  let english: Client;
  type Category = { id: string; path: string; name: string; label: string };

  const ask = async (question: string, who: Client) => (await who.ok('POST', '/api/ask', { question })) as AskAnswer;
  /** An amount is written with a narrow space in Dutch: compared with plain spaces. */
  const plain = (s: string) => s.replace(/\s/g, ' ');

  before(async () => {
    t = await startApp();
    dutch = await signIn(t);
    english = (await addUser(t, dutch, 'noa')).client;
    const d = t.src.dates;
    const lastMonth = (n: number) => d.addDays(d.addMonths(d.monthStart(d.today()), -1), n);
    const groceries = ((await dutch.get('/api/categories')) as Category[]).find((k) => k.path === 'living.groceries')!;
    const pay = (externalId: string, bookingDate: string, amount: number, name: string, accountRef: string) => ({
      externalId,
      accountRef,
      bookingDate,
      amount,
      description: name.toUpperCase(),
      counterpartyName: name,
    });
    for (const [who, ref] of [
      [dutch, CURRENT],
      [english, OTHERS],
    ] as const) {
      await who.ok('POST', '/api/accounts', { name: 'Current', ref, type: 'current', balance: 150000 }, 201);
      await who.ok('POST', '/api/transactions/batch', {
        transactions: [
          pay(`${ref}-1`, lastMonth(2), -4250, 'Marqt', ref),
          pay(`${ref}-2`, lastMonth(9), -5750, 'Marqt', ref),
        ],
      });
      for (const x of (await who.get('/api/transactions?limit=200')).items as { id: string }[])
        await who.ok('PATCH', `/api/transactions/${x.id}`, { categoryId: groceries.id });
    }
    await dutch.ok('PUT', '/api/language', { language: 'nl' });
  });
  after(() => t?.close());

  test('the categories have Dutch names for a Dutch user, and the same ids and paths', async () => {
    const nl = (await dutch.get('/api/categories')) as Category[];
    const en = (await english.get('/api/categories')) as Category[];
    const of = (list: Category[], path: string) => list.find((k) => k.path === path)!;
    assert.equal(of(nl, 'living.groceries').name, 'Boodschappen');
    assert.equal(of(nl, 'living.housing.energy').label, 'Wonen en leven › Wonen › Energie');
    assert.equal(of(en, 'living.groceries').name, 'Groceries');
    assert.equal(of(en, 'living.housing.energy').label, 'Living › Housing › Energy');
    assert.deepEqual(
      nl.map((k) => [k.id, k.path]),
      en.map((k) => [k.id, k.path]),
    );
    // Every category has a Dutch name of its own: none is left in English by accident.
    const same = nl.filter((k, i) => k.name === en[i].name).map((k) => k.name);
    assert.deepEqual(
      same.sort(),
      ['Crypto', 'Restaurants', 'Water'].filter((n) => same.includes(n)),
    );
  });

  test('Ask answers a Dutch question in Dutch, and the same question in English for another user', async () => {
    const nl = await ask('Hoeveel heb ik vorige maand uitgegeven aan boodschappen?', dutch);
    assert.equal(nl.understood, true);
    assert.match(plain(nl.text), /^Je hebt vorige maand € 100,00 uitgegeven aan boodschappen, in 2 betalingen\./);
    assert.deepEqual(
      nl.facts.slice(0, 2).map((f) => [f.label, plain(f.value)]),
      [
        ['Betalingen', '2'],
        ['Gemiddeld', '€ 50,00'],
      ],
    );
    assert.equal(nl.links[0].label, 'Bekijk deze betalingen');
    assert.deepEqual(nl.more, ['Wat heb ik dit jaar uitgegeven aan boodschappen?']);

    const en = await ask('What did I spend on groceries last month?', english);
    assert.match(en.text, /^You spent €100\.00 on groceries last month, in 2 payments\./);
    assert.equal(en.links[0].label, 'See these payments');
    // The link leads to the same payments in both languages.
    assert.equal(nl.links[0].href.replace(/category=[^&]+/, ''), en.links[0].href.replace(/category=[^&]+/, ''));
  });

  test('a question is understood in either language, and answered in the user’s own', async () => {
    // An English question from the Dutch user, a Dutch one from the English user.
    assert.match(
      plain((await ask('What did I spend on groceries last month?', dutch)).text),
      /^Je hebt vorige maand € 100,00 uitgegeven aan boodschappen/,
    );
    assert.match(
      (await ask('Hoeveel heb ik vorige maand uitgegeven aan boodschappen?', english)).text,
      /^You spent €100\.00 on groceries last month/,
    );
    assert.match(
      plain((await ask('hoeveel bij Marqt vorige maand', dutch)).text),
      /uitgegeven bij “marqt”, in 2 betalingen/,
    );
    assert.match(plain((await ask('Hoeveel staat er op mijn rekening?', dutch)).text), /^Er staat € \S+ op Current\.$/);
    assert.match((await ask('Wat zijn mijn vaste lasten?', dutch)).text, /vaste lasten/);
    assert.match((await ask('Wanneer krijg ik salaris?', dutch)).text, /^Ik zie de komende drie maanden niets/);
    assert.match(
      plain((await ask('Wat kan ik nog uitgeven?', dutch)).text),
      /^(Je kunt tot .* nog € |Tot .* is er niets vrij te besteden|Dat kan ik nog niet zeggen)/,
    );
    const none = await ask('xyzzy', dutch);
    assert.equal(none.understood, false);
    assert.equal(none.text, 'Dat weet ik niet, en ik vond geen transacties met “xyzzy”.');
  });

  test('the questions to start from are in the user’s language, and each is understood', async () => {
    const nl = ((await dutch.get('/api/ask')) as AskExamples).examples;
    const en = ((await english.get('/api/ask')) as AskExamples).examples;
    assert.equal(nl[1], 'Hoeveel kan ik nog uitgeven?');
    assert.equal(en[1], 'How much can I still spend?');
    for (const q of nl) assert.equal((await ask(q, dutch)).understood, true, q);
  });

  test('an explanation from the glossary is in Dutch, also behind a Dutch question', async () => {
    const terms = ((await dutch.get('/api/terms')) as Terms).terms;
    const debit = terms.find((x) => x.id === 'direct-debit')!;
    assert.equal(debit.name, 'Een automatische incasso');
    assert.match(
      debit.text,
      /^Een automatische incasso is een betaling die een bedrijf zelf van je rekening afschrijft/,
    );
    assert.deepEqual(debit.link, { label: 'Bekijk je terugkerende betalingen', href: '#recurring' });
    const answer = await ask('Wat is een automatische incasso?', dutch);
    assert.equal(answer.text, debit.text);
    const theirs = ((await english.get('/api/terms')) as Terms).terms.find((x) => x.id === 'direct-debit')!;
    assert.match(theirs.text, /^A direct debit is a payment a company takes/);
    assert.equal((await ask('Wat is een automatische incasso?', english)).text, theirs.text);
  });

  test('the moments of a month name their categories in the user’s language', async () => {
    const d = t.src.dates;
    const from = d.addMonths(d.monthStart(d.today()), -1);
    const span = `/api/insights?from=${from}&to=${d.addDays(d.monthStart(d.today()), -1)}`;
    const names = async (who: Client) => ((await who.get(span)).moments as { name: string }[]).map((m) => m.name);
    assert.deepEqual(await names(dutch), ['Boodschappen']);
    assert.deepEqual(await names(english), ['Groceries']);
  });

  test('the preferences and the review speak Dutch too', async () => {
    const field = (r: { fields: { key: string; group: string; label: string; shown: string }[] }) =>
      r.fields.find((f) => f.key === 'smoothBills')!;
    const nl = field(await dutch.get('/api/preferences'));
    assert.deepEqual([nl.group, nl.label, nl.shown], ['Vrij te besteden', 'Jaarlijkse rekeningen spreiden', 'uit']);
    const en = field(await english.get('/api/preferences'));
    assert.deepEqual([en.group, en.label, en.shown], ['Free to spend', 'Smooth yearly bills', 'off']);
    const bad = await dutch.ok('PATCH', '/api/preferences', { safetyBuffer: -1 }, 400);
    assert.match(plain(bad.error), /^Buffer: tussen € 0,00 en € /);

    const review = await dutch.get('/api/review');
    assert.ok(
      (review.highlights as string[]).some((h) =>
        /^Het meeste ging naar Wonen en leven: € 100, 100% van je uitgaven\.$/.test(plain(h)),
      ),
      review.highlights.join(' | '),
    );
    assert.match(
      (await english.get('/api/review')).highlights.join(' | '),
      /Most went to Living: €100, 100% of your spending\./,
    );
  });
});
