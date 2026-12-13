/**
 * An answer comes after the commit: what a route says it stored is there for the very next request.
 * A route that answered from inside its transaction used to reply before the commit, so a quick
 * next request could miss the change (an account an upload did not know, a new user who could not
 * sign in yet).
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

describe('answers come after the commit', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  before(async () => {
    t = await startApp();
    owner = await signIn(t);
  });
  after(() => t?.close());

  test('an account that was added is there when the answer arrives', async () => {
    for (let i = 0; i < 25; i++) {
      const ref = `NL91TEST${String(100 + i).padStart(10, '0')}`;
      const { id } = await owner.ok('POST', '/api/accounts', { name: `Account ${i}`, ref, type: 'current' }, 201);
      const { rowCount } = await t.pool.query(`SELECT 1 FROM account WHERE id = $1`, [id]);
      assert.equal(rowCount, 1, `account ${i} was answered before it was stored`);
    }
  });

  test('a user who was added can sign in at once', async () => {
    for (let i = 0; i < 10; i++) {
      const login = `quick${i}`;
      await owner.ok(
        'POST',
        '/api/admin/users',
        { name: login, login, password: `${login}-password`, role: 'user' },
        201,
      );
      await signIn(t, login, `${login}-password`);
    }
  });
});

/** The callbacks given to `tx` in src/, as text: from `tx(async (c) => {` to its closing brace. */
function txCallbacks(text: string) {
  const out: string[] = [];
  for (const m of text.matchAll(/\btx\(\s*async\s*\(\w+\)\s*=>\s*\{/g)) {
    let i = m.index + m[0].length;
    for (let depth = 1; depth; i++) depth += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0;
    out.push(text.slice(m.index, i));
  }
  return out;
}

test('no route answers from inside tx: it uses txAnswer, so the answer waits for the commit', () => {
  const src = new URL('../../src/', import.meta.url);
  const found: string[] = [];
  for (const f of (readdirSync(src, { recursive: true }) as string[]).filter((n) => n.endsWith('.ts'))) {
    for (const body of txCallbacks(readFileSync(new URL(f, src), 'utf8')))
      if (/\breply\s*\.\s*(code|status|send|header|headers|type|redirect)\b/.test(body))
        found.push(`${f}: ${body.split('\n')[0]}`);
  }
  assert.deepEqual(found, []);
});
