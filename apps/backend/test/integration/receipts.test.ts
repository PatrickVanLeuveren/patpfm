/**
 * A photo of the receipt with a transaction, through the API: kept, read back as it was sent,
 * replaced and removed; only a picture is taken, and only the user whose transaction it is can
 * keep, read or remove it.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Receipt } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000095';
const address = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString('base64')}`;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(500, 3)]);

describe('a photo of the receipt', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let id: string;
  const listed = async () =>
    ((await owner.get('/api/transactions?limit=20')).items as { id: string; hasReceipt: boolean }[]).find(
      (x) => x.id === id,
    )!;

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    const d = t.src.dates;
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 100000 }, 201);
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        {
          externalId: 'laptop',
          accountRef: CURRENT,
          bookingDate: d.addDays(d.today(), -3),
          amount: -89900,
          description: 'LAPTOP WINKEL',
          counterpartyName: 'Laptop Winkel',
        },
      ],
    });
    id = ((await owner.get('/api/transactions?limit=20')).items as { id: string }[])[0].id;
  });
  after(() => t?.close());

  test('without a photo: 404, and the transaction says so', async () => {
    await owner.ok('GET', `/api/transactions/${id}/receipt`, undefined, 404);
    assert.equal((await owner.get(`/api/transactions/${id}`)).hasReceipt, false);
    assert.equal((await listed()).hasReceipt, false);
  });

  test('a photo is kept and read back as it was sent', async () => {
    const kept = (await owner.ok('PUT', `/api/transactions/${id}/receipt`, {
      image: address('image/jpeg', JPEG),
    })) as Receipt;
    assert.equal(kept.bytes, JPEG.length);
    const read = (await owner.get(`/api/transactions/${id}/receipt`)) as Receipt;
    assert.equal(read.image, address('image/jpeg', JPEG));
    assert.equal((await owner.get(`/api/transactions/${id}`)).hasReceipt, true);
    assert.equal((await listed()).hasReceipt, true);
  });

  test('a new photo takes the place of the one there was', async () => {
    await owner.ok('PUT', `/api/transactions/${id}/receipt`, { image: address('image/png', PNG) });
    const read = (await owner.get(`/api/transactions/${id}/receipt`)) as Receipt;
    assert.equal(read.image, address('image/png', PNG));
    const { rows } = await t.pool.query(`SELECT count(*)::int AS n FROM transaction_receipt`);
    assert.equal(rows[0].n, 1);
  });

  test('what is no picture is refused, and the photo there was stays', async () => {
    const svg = await owner.ok(
      'PUT',
      `/api/transactions/${id}/receipt`,
      { image: address('image/svg+xml', Buffer.from('<svg onload="alert(1)"/>')) },
      400,
    );
    assert.equal(svg.field, 'image');
    // A page that calls itself a JPEG.
    await owner.ok(
      'PUT',
      `/api/transactions/${id}/receipt`,
      { image: address('image/jpeg', Buffer.from('<html></html>')) },
      400,
    );
    await owner.ok('PUT', `/api/transactions/${id}/receipt`, { image: 'https://example.com/receipt.jpg' }, 400);
    const large = Buffer.concat([JPEG, Buffer.alloc(800 * 1024)]);
    await owner.ok('PUT', `/api/transactions/${id}/receipt`, { image: address('image/jpeg', large) }, 400);
    assert.equal(((await owner.get(`/api/transactions/${id}/receipt`)) as Receipt).image, address('image/png', PNG));
  });

  test('another user cannot read, replace or remove it', async () => {
    await other.ok('GET', `/api/transactions/${id}/receipt`, undefined, 404);
    await other.ok('PUT', `/api/transactions/${id}/receipt`, { image: address('image/jpeg', JPEG) }, 404);
    await other.ok('DELETE', `/api/transactions/${id}/receipt`, undefined, 404);
    assert.equal(((await owner.get(`/api/transactions/${id}/receipt`)) as Receipt).image, address('image/png', PNG));
  });

  test('removed, it is gone', async () => {
    await owner.ok('DELETE', `/api/transactions/${id}/receipt`);
    await owner.ok('GET', `/api/transactions/${id}/receipt`, undefined, 404);
    await owner.ok('DELETE', `/api/transactions/${id}/receipt`, undefined, 404);
    assert.equal((await owner.get(`/api/transactions/${id}`)).hasReceipt, false);
  });
});
