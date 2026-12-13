/**
 * A joint account: two people each have the same account (the same IBAN) in their own app, and the
 * bank sends both of them the same records, with the same transaction ids. Each gets their own copy;
 * what one does with it does not touch the other's.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const JOINT = 'NL91TEST0000000077';

describe('joint accounts', { skip }, () => {
  let t: TestApp;
  let alex: Client;
  let sam: Client;
  let today: string;
  /** The bank's records of the joint account: the same for both holders. */
  let records: Record<string, unknown>[];

  before(async () => {
    t = await startApp();
    alex = await signIn(t);
    sam = (await addUser(t, alex, 'sam')).client;
    today = t.src.dates.today();
    const d = t.src.dates;
    records = [
      {
        transactionId: 'jnt-1',
        accountRef: JOINT,
        bookingDate: d.addDays(today, -20),
        amount: -8450,
        description: 'BEA NR:1 SUPERMARKT PLEIN',
        counterpartyName: 'SUPERMARKT PLEIN',
      },
      {
        transactionId: 'jnt-2',
        accountRef: JOINT,
        bookingDate: d.addDays(today, -10),
        amount: -120000,
        description: 'SEPA INCASSO WOONSTAD HUUR',
        counterpartyName: 'WOONSTAD',
      },
      {
        transactionId: 'jnt-3',
        accountRef: JOINT,
        bookingDate: d.addDays(today, -5),
        amount: 150000,
        description: 'OVERBOEKING HUISHOUDPOT',
        counterpartyName: 'A EN S',
      },
    ];
  });
  after(() => t?.close());

  const joint = async (c: Client) =>
    ((await c.get('/api/accounts')) as { id: string; ref: string; balance: number }[]).find((a) => a.ref === JOINT);
  const list = async (c: Client) =>
    (await c.get('/api/transactions?q=')).items as {
      id: string;
      description: string;
      amount: number;
      categoryId: string;
    }[];

  test('both can add the same account number; one person cannot add it twice', async () => {
    await alex.ok('POST', '/api/accounts', { name: 'Joint', ref: JOINT, type: 'current' }, 201);
    await sam.ok('POST', '/api/accounts', { name: 'Ours', ref: JOINT, type: 'current' }, 201);
    const again = await sam.call('POST', '/api/accounts', { name: 'Ours again', ref: JOINT, type: 'current' });
    assert.equal(again.statusCode, 409);
    assert.notEqual((await joint(alex))!.id, (await joint(sam))!.id, 'each has an account of their own');
  });

  test('the same bank records reach both, each in their own ledger', async () => {
    const a = await alex.ok('POST', '/api/feeds/transactions', { records });
    assert.equal(a.inserted, records.length);
    const s = await sam.ok('POST', '/api/feeds/transactions', { records });
    assert.equal(s.inserted, records.length, "not taken for duplicates of the other holder's");
    assert.equal(s.duplicates, 0);
    const again = await sam.ok('POST', '/api/feeds/transactions', { records });
    assert.equal(again.duplicates, records.length, 'a repeat for the same person still is one');

    const total = records.reduce((x, r) => x + (r.amount as number), 0);
    assert.equal((await joint(alex))!.balance, total);
    assert.equal((await joint(sam))!.balance, total);
    const [la, ls] = [await list(alex), await list(sam)];
    assert.equal(la.length, records.length);
    assert.equal(ls.length, records.length);
    assert.equal(la.filter((x) => ls.some((y) => y.id === x.id)).length, 0, 'no transaction is shared between the two');
  });

  test('a statement upload creates the account for the one who uploads, also when the other has it', async () => {
    const other = 'NL91TEST0000000078';
    await alex.ok('POST', '/api/accounts', { name: 'Second joint', ref: other, type: 'savings' }, 201);
    const r = await sam.ok('POST', '/api/transactions/batch', {
      source: 'upload',
      transactions: [{ externalId: 'up-1', accountRef: other, bookingDate: today, amount: 5000, description: 'RENTE' }],
    });
    assert.equal(r.unknownAccount, 0);
    assert.equal(r.inserted, 1);
    assert.ok(((await sam.get('/api/accounts')) as { ref: string }[]).some((a) => a.ref === other));
  });

  test('a category from the bank and one chosen by hand stay with the person who got them', async () => {
    const clothing = ((await alex.get('/api/categories')) as { id: string; path: string }[]).find(
      (c) => c.path === 'shopping.clothing',
    )!;
    const groceries = (await list(alex)).find((x) => x.description.includes('SUPERMARKT'))!;
    const before = (await list(sam)).find((x) => x.description.includes('SUPERMARKT'))!.categoryId;
    await alex.ok('PATCH', `/api/transactions/${groceries.id}`, { categoryId: clothing.id });
    assert.equal((await list(sam)).find((x) => x.description.includes('SUPERMARKT'))!.categoryId, before);

    const feed = await sam.ok('POST', '/api/feeds/categories', {
      records: [{ transactionId: 'jnt-2', code: 'living.housing' }],
    });
    assert.equal(feed.applied + feed.kept, 1, "the bank's category finds Sam's own copy");
    assert.equal(feed.waiting, 0);
  });

  test('a reservation that is booked for one holder stays a reservation for the other until theirs is', async () => {
    const card = {
      transactionId: 'jnt-card',
      accountRef: JOINT,
      bookingDate: t.src.dates.addDays(today, -2),
      amount: -3000,
      description: 'BEA NR:9 BAKKERIJ',
      counterpartyName: 'BAKKERIJ',
      status: 'PENDING',
    };
    await alex.ok('POST', '/api/feeds/transactions', { records: [card] });
    await sam.ok('POST', '/api/feeds/transactions', { records: [card] });
    const booked = { ...card, status: 'BOOKED', amount: -3150, bookingDate: today };
    assert.equal((await alex.ok('POST', '/api/feeds/transactions', { records: [booked] })).booked, 1);
    /** The details carry the status, the list does not. */
    const bakery = async (c: Client) =>
      c.get(`/api/transactions/${(await list(c)).find((x) => x.description.includes('BAKKERIJ'))!.id}`);
    assert.equal((await bakery(alex)).status, 'booked');
    assert.equal((await bakery(sam)).status, 'pending');
    assert.equal((await bakery(sam)).amount, -3000);
    assert.equal((await sam.ok('POST', '/api/feeds/transactions', { records: [booked] })).booked, 1);
    assert.equal((await bakery(sam)).status, 'booked');
    assert.equal((await bakery(sam)).amount, -3150);
    assert.equal((await alex.ok('POST', '/api/feeds/transactions', { records: [booked] })).duplicates, 1);
  });
});
