/**
 * The shared view through the API: one user asks another by sign-in name, the other accepts, each
 * chooses accounts of their own, and both then see the same picture of those accounts together. An
 * account that was not chosen stays out, a joint account counts once, a third user sees nothing,
 * and after stopping neither sees anything of the other.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { SharedView, SharesAnswer } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const JOINT = 'NL91TEST0000000400';

describe('the shared view', { skip }, () => {
  let t: TestApp;
  let sam: Client;
  let noa: Client;
  let kim: Client;
  let day: (n: number) => string;
  let month: string;
  const accounts: Record<string, string> = {};
  let link: string;

  const account = async (who: Client, key: string, name: string, ref: string, balance: number, type = 'current') => {
    accounts[key] = (await who.ok('POST', '/api/accounts', { name, ref, type, balance }, 201)).id;
  };
  const pay = (who: Client, ref: string, id: string, amount: number, name: string) =>
    who.ok('POST', '/api/transactions/batch', {
      transactions: [
        {
          externalId: id,
          accountRef: ref,
          bookingDate: month,
          amount,
          description: name.toUpperCase(),
          counterpartyName: name,
        },
      ],
    });
  const view = async (who: Client) => (await who.get(`/api/shared/${link}/view`)) as SharedView;

  before(async () => {
    t = await startApp();
    sam = await signIn(t);
    noa = (await addUser(t, sam, 'noa')).client;
    kim = (await addUser(t, sam, 'kim')).client;
    const d = t.src.dates;
    day = (n) => d.addDays(d.today(), n);
    month = d.monthStart(d.today());
    await account(sam, 'samOwn', 'Sam current', 'NL91TEST0000000401', 100000);
    await account(sam, 'samPrivate', 'Sam savings', 'NL91TEST0000000402', 900000, 'savings');
    await account(sam, 'samJoint', 'Household', JOINT, 50000);
    await account(noa, 'noaOwn', 'Noa current', 'NL91TEST0000000403', 30000);
    await account(noa, 'noaJoint', 'Our account', JOINT, 50000);
    await account(kim, 'kimOwn', 'Kim current', 'NL91TEST0000000404', 1000);
    await pay(sam, 'NL91TEST0000000401', 's1', -6000, 'Marqt');
    await pay(sam, 'NL91TEST0000000402', 's2', -99900, 'Secret Shop');
    await pay(noa, 'NL91TEST0000000403', 'n1', -2000, 'Marqt');
    // The joint account is the same account for both: each holds the same payment.
    await pay(sam, JOINT, 'j1', -4000, 'Marqt');
    await pay(noa, JOINT, 'j1', -4000, 'Marqt');
  });
  after(() => t?.close());

  test('asking needs the sign-in name of someone else, and accounts of your own', async () => {
    assert.equal(
      (await sam.ok('POST', '/api/shared', { name: 'nobody' }, 404)).error,
      'No one here signs in with that name',
    );
    assert.equal(
      (await noa.ok('POST', '/api/shared', { name: 'noa' }, 400)).error,
      'That is you: fill in the name of someone else',
    );
    assert.equal(
      (await sam.ok('POST', '/api/shared', { name: 'noa', accountIds: [accounts.noaOwn] }, 400)).error,
      'Choose from your own accounts',
    );
    const asked = (await sam.ok(
      'POST',
      '/api/shared',
      { name: 'Noa', accountIds: [accounts.samOwn, accounts.samJoint] },
      201,
    )) as SharesAnswer;
    link = asked.links[0].id;
    assert.deepEqual(
      asked.links.map((l) => [l.status, l.invitedByMe, l.with, l.myAccounts.length]),
      [['invited', true, 'noa', 2]],
    );
    await sam.ok('POST', '/api/shared', { name: 'noa' }, 409);
    await noa.ok('POST', '/api/shared', { name: (await sam.get('/api/me')).name }, 409);
  });

  test('nothing is shown before the other one accepts, and only the one who was asked can accept', async () => {
    await sam.ok('GET', `/api/shared/${link}/view`, undefined, 404);
    await noa.ok('GET', `/api/shared/${link}/view`, undefined, 404);
    await sam.ok('POST', `/api/shared/${link}/accept`, { accountIds: [] }, 404);
    await kim.ok('POST', `/api/shared/${link}/accept`, { accountIds: [] }, 404);
    const theirs = (await noa.get('/api/shared')) as SharesAnswer;
    assert.deepEqual(
      theirs.links.map((l) => [l.status, l.invitedByMe, l.theirAccounts]),
      [['invited', false, 2]],
    );
    await noa.ok('POST', `/api/shared/${link}/accept`, { accountIds: [accounts.samOwn] }, 400);
    await noa.ok('POST', `/api/shared/${link}/accept`, { accountIds: [accounts.noaOwn, accounts.noaJoint] });
  });

  test('both see the chosen accounts together: a joint account once, an account not chosen not at all', async () => {
    const mine = await view(sam);
    assert.equal(mine.with, 'noa');
    assert.deepEqual(
      mine.accounts.map((a) => [a.name, a.owner]),
      [
        ['Household', 'both'],
        ['Noa current', 'them'],
        ['Sam current', 'me'],
      ],
    );
    // 1,000 − 60 and 300 − 20 of their own, and the joint 500 − 40 once
    assert.equal(mine.balance, 94000 + 28000 + 46000);
    assert.deepEqual(mine.paid, { me: 6000, them: 2000, both: 4000, myShare: 75 });
    assert.equal(mine.spent, 12000);
    assert.deepEqual(
      mine.spending.map((s) => [s.amount, s.me, s.them, s.both]),
      [[12000, 6000, 2000, 4000]],
    );
    assert.ok(!JSON.stringify(mine).includes('Secret'), 'the savings account was not chosen');

    const theirs = await view(noa);
    assert.deepEqual(
      theirs.accounts.map((a) => [a.name, a.owner]),
      [
        ['Noa current', 'me'],
        ['Our account', 'both'],
        ['Sam current', 'them'],
      ],
    );
    assert.deepEqual([theirs.balance, theirs.spent], [mine.balance, mine.spent]);
    assert.deepEqual(theirs.paid, { me: 2000, them: 6000, both: 4000, myShare: 25 });
  });

  test('a third user sees nothing of it and cannot change or stop it', async () => {
    await kim.ok('GET', `/api/shared/${link}/view`, undefined, 404);
    await kim.ok('PUT', `/api/shared/${link}/accounts`, { accountIds: [accounts.kimOwn] }, 404);
    await kim.ok('DELETE', `/api/shared/${link}`, undefined, 404);
    assert.deepEqual(((await kim.get('/api/shared')) as SharesAnswer).links, []);
  });

  test('choosing again takes an account out of the view for both', async () => {
    await sam.ok('PUT', `/api/shared/${link}/accounts`, { accountIds: [accounts.samJoint] });
    const theirs = await view(noa);
    assert.deepEqual(
      theirs.accounts.map((a) => a.name),
      ['Noa current', 'Our account'],
    );
    assert.deepEqual(theirs.paid, { me: 2000, them: 0, both: 4000, myShare: 100 });
    await noa.ok('GET', `/api/shared/${link}/view?month=${day(40)}`, undefined, 400);
  });

  test('after stopping neither sees anything of the other, and the accounts themselves are untouched', async () => {
    await noa.ok('DELETE', `/api/shared/${link}`);
    await sam.ok('GET', `/api/shared/${link}/view`, undefined, 404);
    await noa.ok('GET', `/api/shared/${link}/view`, undefined, 404);
    assert.deepEqual(((await sam.get('/api/shared')) as SharesAnswer).links, []);
    assert.equal(((await sam.get('/api/accounts')) as unknown[]).length, 3);
    assert.equal((await t.pool.query(`SELECT count(*)::int AS n FROM share_account`)).rows[0].n, 0);
  });
});
