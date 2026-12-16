/**
 * Money moving in the language of the user: what Pay refuses or warns about is Dutch for a Dutch
 * user and English for another, a field that is wrong is told in Dutch too, and the public page of
 * a payment request speaks the language the browser asks for (nobody is signed in there).
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('money moving in the language of the user', { skip }, () => {
  let t: TestApp;
  let dutch: Client;
  let english: Client;
  let path: string;

  /** A current and a savings account for a user; answers their ids. */
  const accounts = async (who: Client, n: number) => {
    await who.ok('POST', '/api/accounts', { name: 'Current', ref: `NL91TEST00000001${n}1`, type: 'current' }, 201);
    await who.ok(
      'POST',
      '/api/accounts',
      { name: 'Savings', ref: `NL91TEST00000001${n}2`, type: 'savings', balance: 50000 },
      201,
    );
    const list = (await who.get('/api/payments')).accounts as { id: string; type: string }[];
    return { current: list.find((a) => a.type === 'current')!.id, savings: list.find((a) => a.type === 'savings')!.id };
  };
  /** Amounts in Dutch have a space that is not a plain one. */
  const plain = (s: string) => s.replace(/\s/g, ' ');

  let mine: { current: string; savings: string };
  let theirs: { current: string; savings: string };

  before(async () => {
    t = await startApp();
    dutch = await signIn(t);
    english = (await addUser(t, dutch, 'noa')).client;
    mine = await accounts(dutch, 1);
    theirs = await accounts(english, 2);
    // A payment that is split, with a link to ask the share back: made while the app still speaks English.
    const iban = 'NL91ABNA0417164300';
    await dutch.ok('POST', '/api/accounts', { name: 'Shared', ref: iban, type: 'current' }, 201);
    await dutch.ok('POST', '/api/transactions/batch', {
      source: 'test',
      transactions: [
        {
          externalId: 'pizza',
          accountRef: iban,
          bookingDate: t.src.dates.today(),
          amount: -4000,
          description: 'PIZZERIA NAPOLI',
          counterpartyName: 'Pizzeria',
        },
      ],
    });
    const tx = (await dutch.get('/api/transactions?q=PIZZERIA')).items[0];
    const split = await dutch.ok('PUT', `/api/transactions/${tx.id}/split`, {
      shares: [{ name: 'Sam', amount: 2000, iban: null }],
      expectedOn: t.src.dates.addDays(t.src.dates.today(), 7),
      note: 'Pizza',
    });
    const { link } = await dutch.ok('POST', `/api/payment-requests/${split.shares[0].id}/link`, { fromName: 'Noor' });
    path = new URL(link.url).pathname;
    await dutch.ok('PUT', '/api/language', { language: 'nl' });
  });
  after(() => t?.close());

  test('Pay refuses in Dutch, with the amount as Dutch writes it', async () => {
    const order = { fromId: mine.current, toAccountId: mine.savings, amount: 100_000_000 };
    const r = await dutch.ok('POST', '/api/payments/check', order, 400);
    assert.equal(plain(r.error), 'Eén overboeking kan maximaal € 999.999,99 zijn');
    assert.equal(r.field, 'amount');
    // A fixed refusal of the same check, and one that names the account.
    assert.equal(
      (await dutch.ok('POST', '/api/payments/check', { ...order, amount: 0 }, 400)).error,
      'Vul een bedrag boven nul in',
    );
    const out = { fromId: mine.savings, name: 'J. de Vries', iban: 'NL18DEMO0123456781', amount: 1000 };
    assert.equal(
      (await dutch.ok('POST', '/api/payments/check', out, 400)).error,
      'Savings is een spaarrekening: je kunt er alleen mee overboeken naar je eigen rekeningen',
    );
    assert.equal(
      (await dutch.ok('POST', '/api/payments/check', { ...out, fromId: mine.current, iban: 'NL18DEMO012345' }, 400))
        .error,
      'Een IBAN uit NL heeft 18 tekens; dit heeft er 14',
    );
  });

  test('a warning on an order that is allowed is Dutch as well', async () => {
    const r = await dutch.ok('POST', '/api/payments/check', {
      fromId: mine.savings,
      toAccountId: mine.current,
      amount: 60000,
    });
    assert.deepEqual(r.warnings.map(plain), [
      'Dat is meer dan de € 500,00 op Savings. De bank weigert het waarschijnlijk.',
    ]);
  });

  test('another user gets the same refusals in English', async () => {
    const order = { fromId: theirs.current, toAccountId: theirs.savings, amount: 100_000_000 };
    assert.equal(
      (await english.ok('POST', '/api/payments/check', order, 400)).error,
      'One transfer can be at most €999,999.99',
    );
    const r = await english.ok('POST', '/api/payments/check', {
      fromId: theirs.savings,
      toAccountId: theirs.current,
      amount: 60000,
    });
    assert.deepEqual(r.warnings, ['That is more than the €500.00 in Savings. The bank will probably refuse it.']);
  });

  test('a field that is wrong is told in Dutch: the refusal comes from the contract', async () => {
    const pot = { accountId: mine.savings, name: 'x'.repeat(41), amount: 100 };
    assert.equal((await dutch.ok('POST', '/api/pots', pot, 400)).error, 'Geef het potje een naam (maximaal 40 tekens)');
    assert.equal(
      (await english.ok('POST', '/api/pots', { ...pot, accountId: theirs.savings }, 400)).error,
      'Give the pot a name (40 characters at most)',
    );
  });

  test('the page of a payment request speaks the language the browser asks for', async () => {
    const open = (language?: string) =>
      t.app.inject({ method: 'GET', url: path, headers: language ? { 'accept-language': language } : {} });
    const nl = await open('nl-NL,nl;q=0.9');
    assert.equal(nl.statusCode, 200);
    assert.match(nl.body, /<html lang="nl">/);
    assert.match(plain(nl.body), /<h1>Noor vraagt je om € 20,00 terug te betalen<\/h1>/);
    assert.match(nl.body, /Jouw aandeel in Pizza, betaald op /);
    assert.match(nl.body, /<dt>Bedrag<\/dt>/);
    assert.match(nl.body, /<dd>Aandeel in Pizza<\/dd>/);
    assert.match(nl.body, /<a href="\/\?r=[^"]+">Log in<\/a> om het aan je eigen app toe te voegen/);
    const en = await open();
    assert.match(en.body, /<html lang="en">/);
    assert.match(en.body, /<h1>Noor asks you to pay back €20\.00<\/h1>/);
    assert.match(en.body, /<dt>Amount<\/dt>/);
    assert.match(en.body, /<dd>Share of Pizza<\/dd>/);
    assert.match(en.body, /<a href="\/\?r=[^"]+">Sign in<\/a> to add it to yours/);
    // A link that does not work is told in the same language.
    const broken = await t.app.inject({ method: 'GET', url: '/r/nothing', headers: { 'accept-language': 'nl' } });
    assert.equal(broken.statusCode, 404);
    assert.match(broken.body, /<h1>Deze link werkt niet<\/h1>/);
  });
});
