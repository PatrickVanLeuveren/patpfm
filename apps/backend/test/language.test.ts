/**
 * The app in Dutch. The code holds the English text and passes it through `t`, `rich` or `plural`;
 * the Dutch one is in `nl/` (apps/web/src/nl and apps/backend/src/nl) under that English text.
 * This checks that every text in the code has its Dutch one, with the same `{names}` and `<tags>`,
 * and that a customer screen shows no text that does not go through `t`.
 *
 * The admin side and the manual are in English only: see `ENGLISH_ONLY`.
 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { contractRoutes } from '@patpfm/api-contract';
import { NL as WEB_NL, PARTS as WEB_PARTS } from '../../web/src/nl/index.ts';
import { NL as BACKEND_NL, PARTS as BACKEND_PARTS } from '../src/nl/index.js';
import { marks, scan } from './texts.mjs';

const WEB = fileURLToPath(new URL('../../web/src/', import.meta.url));
const BACKEND = fileURLToPath(new URL('../src/', import.meta.url));

/** Web files a customer does not see in Dutch: the admin side, the manual, and what holds no screen text. */
const ENGLISH_ONLY = new Set([
  'calc.tsx',
  'reporting.tsx',
  'care.tsx',
  'admin.tsx',
  'layouts.tsx',
  'adminmark.tsx',
  'manual.tsx',
  'guide.ts',
  'i18n.tsx',
  'main.tsx',
  'vite-env.d.ts',
]);
/** Text on a screen that is the same in every language. */
const SAME = new Set(['pfm']);

const files = (dir: string, sub = ''): string[] =>
  readdirSync(dir + sub, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === 'nl'
        ? []
        : files(dir, `${sub}${e.name}/`)
      : /\.tsx?$/.test(e.name)
        ? [sub + e.name]
        : [],
  );
const webFiles = files(WEB).filter((f) => !ENGLISH_ONLY.has(f));
const backendFiles = files(BACKEND);

/** What is wrong with the texts of these files against a dictionary, as lines to read. */
function missing(dir: string, list: string[], nl: Record<string, string>) {
  const out: string[] = [];
  for (const f of list) {
    const found = scan(dir + f);
    for (const k of found.keys) if (!(k.text in nl)) out.push(`${f}:${k.line} has no Dutch text: ${k.text}`);
    for (const d of found.dynamic) out.push(`${f}:${d.line} builds its text with \${…}; use {name}: ${d.text}`);
  }
  return out;
}

test('every text of a customer screen has its Dutch one', () => {
  assert.deepEqual(missing(WEB, webFiles, WEB_NL), []);
});

test('a customer screen shows no text outside t, rich and plural', () => {
  const bare = webFiles.flatMap((f) =>
    scan(WEB + f)
      .bare.filter((b) => !SAME.has(b.text))
      .map((b) => `${f}:${b.line} ${b.text}`),
  );
  assert.deepEqual(bare, []);
});

test('every text the backend writes through t has its Dutch one', () => {
  assert.deepEqual(missing(BACKEND, backendFiles, BACKEND_NL), []);
});

test('every refusal of the contract has its Dutch one', () => {
  const messages = new Set<string>();
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    for (const [key, value] of Object.entries(v))
      if (key === 'errorMessage' && typeof value === 'string') messages.add(value);
      else walk(value);
  };
  for (const r of contractRoutes()) walk(r.schema);
  assert.ok(messages.size > 50, 'the refusals of the contract were found');
  assert.deepEqual(
    [...messages].filter((m) => !(m in BACKEND_NL)),
    [],
  );
});

for (const [name, parts] of [
  ['web app', WEB_PARTS],
  ['backend', BACKEND_PARTS],
] as const) {
  test(`the Dutch texts of the ${name} keep the {names} and <tags> of the English ones`, () => {
    const wrong = Object.values(parts).flatMap((part) =>
      Object.entries(part)
        .filter(([en, nl]) => marks(en).join() !== marks(nl).join())
        .map(([en, nl]) => `${en} → ${nl}`),
    );
    assert.deepEqual(wrong, []);
  });

  test(`the same text has the same Dutch one in every part of the ${name}`, () => {
    const first = new Map<string, [string, string]>();
    const differs: string[] = [];
    for (const [part, texts] of Object.entries(parts))
      for (const [en, nl] of Object.entries(texts)) {
        const before = first.get(en);
        if (!before) first.set(en, [part, nl]);
        else if (before[1] !== nl) differs.push(`${en}: "${before[1]}" in ${before[0]}, "${nl}" in ${part}`);
      }
    assert.deepEqual(differs, []);
  });
}
