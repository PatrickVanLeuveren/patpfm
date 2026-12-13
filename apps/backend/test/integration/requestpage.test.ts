/**
 * The payment-request page /r/... is the one page anyone can open without signing in, and it shows
 * names and text other people typed. It sends a stricter policy of its own (no scripts at all); the
 * proxy leaves that policy to the page (deploy/vps/docker-compose.traefik.yml, deploy/Caddyfile).
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { signIn, skip, startApp, type TestApp } from './harness.js';

describe('the payment-request page', { skip }, () => {
  let t: TestApp;
  let path: string;

  before(async () => {
    t = await startApp();
    const owner = await signIn(t);
    const iban = 'NL91ABNA0417164300';
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: iban, type: 'current' }, 201);
    await owner.ok('POST', '/api/transactions/batch', {
      source: 'test',
      transactions: [
        {
          externalId: 'pizza',
          accountRef: iban,
          bookingDate: t.src.dates.today(),
          amount: -4000,
          description: 'PIZZERIA <script>alert(1)</script>',
          counterpartyName: 'Pizzeria',
        },
      ],
    });
    const tx = (await owner.get('/api/transactions?q=PIZZERIA')).items[0];
    const split = await owner.ok('PUT', `/api/transactions/${tx.id}/split`, {
      shares: [{ name: 'Sam', amount: 2000, iban: null }],
      expectedOn: t.src.dates.addDays(t.src.dates.today(), 7),
      note: 'Pizza <b>night</b>',
    });
    const { link } = await owner.ok('POST', `/api/payment-requests/${split.shares[0].id}/link`, { fromName: 'Noor' });
    path = new URL(link.url).pathname;
  });
  after(() => t?.close());

  test('it sends its own policy without scripts, and shows typed text as text', async () => {
    const r = await t.app.inject({ method: 'GET', url: path });
    assert.equal(r.statusCode, 200);
    const csp = String(r.headers['content-security-policy']);
    assert.match(csp, /^default-src 'none';/);
    assert.doesNotMatch(csp, /script-src/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(r.headers['referrer-policy'], 'no-referrer');
    assert.doesNotMatch(r.body, /<script/i);
    assert.match(r.body, /Pizza &lt;b&gt;night&lt;\/b&gt;/);
  });
});
