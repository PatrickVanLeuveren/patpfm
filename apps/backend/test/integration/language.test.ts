/**
 * The language of a user, through the API: what the app writes to a Dutch user is Dutch, whatever
 * way it is refused or answered, and another user keeps English.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, client, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('the language of a user', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let savings: string;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    await owner.ok(
      'POST',
      '/api/accounts',
      { name: 'Savings', ref: 'NL91TEST0000000095', type: 'savings', balance: 100000 },
      201,
    );
    savings = (await owner.get('/api/pots')).accounts[0].id;
  });
  after(() => t?.close());

  test('a user starts in English and can choose Dutch', async () => {
    assert.equal((await owner.get('/api/me')).language, 'en');
    assert.equal((await owner.ok('PUT', '/api/language', { language: 'de' }, 400)).error, 'Choose English or Dutch');
    assert.deepEqual(await owner.ok('PUT', '/api/language', { language: 'nl' }), { language: 'nl' });
    assert.equal((await owner.get('/api/me')).language, 'nl');
    assert.equal((await other.get('/api/me')).language, 'en');
  });

  test('a refusal comes in Dutch: from a route, from the check of the request, and with an amount', async () => {
    assert.equal((await owner.ok('DELETE', '/api/pots/nothing', undefined, 404)).error, 'Niet gevonden');
    assert.equal((await owner.ok('PUT', '/api/language', { language: 'de' }, 400)).error, 'Kies Engels of Nederlands');
    const r = await owner.ok('POST', '/api/pots', { accountId: savings, name: 'Buffer', amount: 100001 }, 400);
    assert.equal(
      r.error.replace(/\s/g, ' '),
      '€ 1.000,00 op Savings zit nog niet in een potje: meer kun je er niet in doen',
    );
  });

  test('another user is answered in English', async () => {
    assert.equal((await other.ok('DELETE', '/api/pots/nothing', undefined, 404)).error, 'Not found');
    await other.ok(
      'POST',
      '/api/accounts',
      { name: 'Savings', ref: 'NL91TEST0000000096', type: 'savings', balance: 5000 },
      201,
    );
    const theirs = (await other.get('/api/pots')).accounts[0].id;
    const r = await other.ok('POST', '/api/pots', { accountId: theirs, name: 'Buffer', amount: 6000 }, 400);
    assert.equal(r.error, '€50.00 in Savings is not in a pot yet: that is the most you can put in');
  });

  test('before signing in the app speaks the language the browser asks for', async () => {
    const call = (language?: string) =>
      t.app.inject({ method: 'GET', url: '/api/me', headers: language ? { 'accept-language': language } : {} });
    assert.equal((await call()).json().error, 'Not signed in');
    assert.equal((await call('nl')).json().error, 'Niet ingelogd');
    assert.equal((await call('nl-NL,nl;q=0.9,en;q=0.8')).json().error, 'Niet ingelogd');
    assert.equal((await call('en-GB')).json().error, 'Not signed in');
    assert.equal((await client(t).call('GET', '/api/me')).statusCode, 401);
  });

  test('the user can go back to English', async () => {
    await owner.ok('PUT', '/api/language', { language: 'en' });
    assert.equal((await owner.ok('DELETE', '/api/pots/nothing', undefined, 404)).error, 'Not found');
  });
});
