/**
 * Ask, through the API: a question in plain words is answered from the user's own transactions,
 * what is not recognised becomes a search, and one user's question never reads another's money.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { AskAnswer, AskExamples, Terms } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000111';
const SAVINGS = 'NL91TEST0000000112';
const OTHERS = 'NL91TEST0000000113';

describe('ask', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let d: TestApp['src']['dates'];
  let groceries: string;

  const ask = async (question: string, who: Client = owner) =>
    (await who.ok('POST', '/api/ask', { question })) as AskAnswer;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    d = t.src.dates;
    const first = d.monthStart(d.today());
    const lastMonth = (n: number) => d.addDays(d.addMonths(first, -1), n);
    const cats = (await owner.get('/api/categories')) as { id: string; path: string }[];
    groceries = cats.find((k) => k.path === 'living.groceries')!.id;
    const eatingOut = cats.find((k) => k.path === 'leisure.eating_out')!.id;
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 150000 }, 201);
    await owner.ok('POST', '/api/accounts', { name: 'Rainy day', ref: SAVINGS, type: 'savings', balance: 40000 }, 201);
    await other.ok('POST', '/api/accounts', { name: 'Current', ref: OTHERS, type: 'current', balance: 999900 }, 201);
    const pay = (externalId: string, bookingDate: string, amount: number, name: string, accountRef = CURRENT) => ({
      externalId,
      accountRef,
      bookingDate,
      amount,
      description: name.toUpperCase(),
      counterpartyName: name,
    });
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        pay('g1', lastMonth(2), -4250, 'Marqt'),
        pay('g2', lastMonth(9), -3100, 'Marqt'),
        pay('g3', lastMonth(16), -2650, 'Ekoplaza'),
        pay('e1', lastMonth(5), -5800, 'Pizzeria Napoli'),
        pay('b1', lastMonth(7), -64900, 'Fietsenwinkel De Snelle'),
        pay('s1', lastMonth(20), 245000, 'Werkgever BV'),
      ],
    });
    await other.ok('POST', '/api/transactions/batch', {
      transactions: [pay('o1', lastMonth(3), -99900, 'Marqt', OTHERS)],
    });
    // The category is the user's own choice, as in the app.
    for (const who of [owner, other])
      for (const x of (await who.get('/api/transactions?limit=200')).items as { id: string; counterparty: string }[]) {
        const categoryId = /Marqt|Ekoplaza/.test(x.counterparty)
          ? groceries
          : /Pizzeria/.test(x.counterparty)
            ? eatingOut
            : null;
        if (categoryId) await who.ok('PATCH', `/api/transactions/${x.id}`, { categoryId });
      }
  });
  after(() => t?.close());

  test('what was spent on a category, with a link to the payments', async () => {
    const a = await ask('What did I spend on groceries last month?');
    assert.equal(a.understood, true);
    assert.match(a.text, /^You spent €100\.00 on groceries last month, in 3 payments\./);
    assert.deepEqual(a.facts.slice(0, 2), [
      { label: 'Payments', value: '3' },
      { label: 'On average', value: '€33.33' },
    ]);
    assert.match(a.links[0].href, new RegExp(`^#transactions\\?category=${groceries}&from=\\d{4}-\\d\\d-01&to=`));
    assert.match(
      (await ask('What did I spend on groceries last month?', other)).text,
      /^You spent €999\.00 on groceries/,
    );
  });

  test('a shop, the largest payment, what came in and the balances', async () => {
    assert.match(
      (await ask('How much at Marqt last month?')).text,
      /^You spent €73\.50 at “marqt” last month, in 2 payments\./,
    );
    assert.match(
      (await ask('What was my biggest payment last month?')).text,
      /was €649\.00 to Fietsenwinkel De Snelle, on /,
    );
    assert.match((await ask('What came in last month?')).text, /^€2,450\.00 came in last month, from Werkgever BV\./);
    const all = await ask('What is my balance?');
    assert.match(all.text, /in all, on 2 accounts\.$/);
    assert.deepEqual(
      all.facts.map((f) => f.label),
      ['Current', 'Rainy day'],
    );
    assert.match((await ask('How much do I have in savings?')).text, /^There is €\S+ on Rainy day\.$/);
    assert.match((await ask('How much at Marqt last year?', other)).text, /^You spent (nothing|€999\.00) /);
  });

  test('free to spend, whether something fits, and what a term means', async () => {
    assert.match(
      (await ask('How much can I still spend?')).text,
      /^(You can still spend €|There is nothing free to spend)/,
    );
    assert.match((await ask('Can I afford €50?')).text, /€50\.00/);
    const term = await ask('What is a direct debit?');
    assert.match(term.text, /^A direct debit is a payment a company takes/);
    assert.deepEqual(term.links, [{ label: 'See your recurring payments', href: '#recurring' }]);
    // The same texts are behind the ? next to a term on a screen.
    const { terms } = (await owner.get('/api/terms')) as Terms;
    assert.equal(terms.find((x) => x.id === 'direct-debit')?.text, term.text);
    assert.ok(terms.length >= 8 && terms.every((x) => x.name && x.text.length > 80));
  });

  test('what it does not know becomes a search, in the user’s own transactions only', async () => {
    const found = await ask('pizzeria');
    assert.equal(found.understood, true);
    assert.match(found.text, /^I found 1 transaction with “pizzeria”: €58\.00 paid\./);
    assert.equal(found.links[0].href, '#transactions?q=pizzeria');
    const none = await ask('pizzeria', other);
    assert.equal(none.understood, false);
    assert.match(none.text, /found no transactions with “pizzeria”/);
    assert.ok(none.more.length > 0);
    assert.equal((await ask('???')).understood, false);
  });

  test('examples to start from, and a question has to be a short text', async () => {
    assert.ok(((await owner.get('/api/ask')) as AskExamples).examples.length >= 4);
    await owner.ok('POST', '/api/ask', { question: '' }, 400);
    await owner.ok('POST', '/api/ask', { question: 'x'.repeat(201) }, 400);
    await owner.ok('POST', '/api/ask', {}, 400);
  });
});
