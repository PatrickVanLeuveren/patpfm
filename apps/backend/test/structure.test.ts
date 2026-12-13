/**
 * How the backend's modules may use each other (see apps/backend/README.md, "Where code goes"):
 *
 * - no import cycles, also not through a type or a dynamic import();
 * - only the web layer knows Fastify: app.ts, api.ts and the route files in src/routes/;
 * - route files are registered by api.ts and used by nothing else;
 * - the logic does not import recompute.ts: a function that has to recalculate gets `recompute`
 *   passed in by its caller.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((f) => f.endsWith('.ts'))
  .map((f) => f.split('\\').join('/'))
  .sort();

/** What each module imports: other modules by their path under src/, packages by their name. */
const imports = new Map(
  files.map((file) => {
    const text = readFileSync(join(SRC, file), 'utf8');
    const specs = [
      ...text.matchAll(/^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*'([^']+)'/gm),
      ...text.matchAll(/^\s*import\s*'([^']+)'/gm),
      ...text.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g),
    ].map((m) => m[1]);
    const resolved = specs.map((s) =>
      s.startsWith('.')
        ? relative(SRC, resolve(SRC, dirname(file), s))
            .split('\\')
            .join('/')
            .replace(/\.js$/, '.ts')
        : s,
    );
    return [file, [...new Set(resolved)]];
  }),
);
const modules = (file: string) => imports.get(file)!.filter((i) => imports.has(i));

const WEB = (f: string) => f === 'app.ts' || f === 'api.ts' || f.startsWith('routes/');

test('the backend modules import each other without a cycle', () => {
  const done = new Set<string>();
  const path: string[] = [];
  const visit = (file: string): string[] | null => {
    if (path.includes(file)) return [...path.slice(path.indexOf(file)), file];
    if (done.has(file)) return null;
    path.push(file);
    for (const next of modules(file)) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    path.pop();
    done.add(file);
    return null;
  };
  for (const file of files) {
    const cycle = visit(file);
    assert.equal(
      cycle,
      null,
      `Import cycle: ${cycle?.join(' → ')}. Move what both need to a module below them, or pass the function in.`,
    );
  }
});

test('only the web layer imports Fastify', () => {
  const wrong = files.filter(
    (f) => !WEB(f) && imports.get(f)!.some((i) => i === 'fastify' || i.startsWith('@fastify/')),
  );
  assert.deepEqual(
    wrong,
    [],
    'Keep Fastify in app.ts, api.ts and src/routes/: the logic takes plain values and a database client.',
  );
});

test('route files are registered by api.ts and used by nothing else', () => {
  const wrong = files.filter(
    (f) => f !== 'api.ts' && !f.startsWith('routes/') && modules(f).some((i) => i.startsWith('routes/')),
  );
  assert.deepEqual(
    wrong,
    [],
    'Only api.ts imports from src/routes/; logic that a route file holds belongs in a module outside it.',
  );
});

test('the logic does not import recompute.ts', () => {
  const wrong = files.filter((f) => !WEB(f) && f !== 'index.ts' && modules(f).includes('recompute.ts'));
  assert.deepEqual(
    wrong,
    [],
    'Take `recompute: Recompute` (recompute-types.ts) as a parameter; the route that calls it passes it in.',
  );
});

test('the checks above see the modules and their imports', () => {
  assert.ok(files.length > 50 && files.includes('routes/home.ts'), 'finds the source files');
  assert.ok(modules('api.ts').includes('routes/home.ts'), 'reads a static import');
  assert.ok(imports.get('app.ts')!.includes('fastify'), 'reads a package import');
});
