/**
 * The security headers the proxy sends: Traefik on the VPS and Caddy in the stand-alone set-up must
 * send the same ones, the app's script policy must stay strict, and the payment-request page /r/...
 * must keep the stricter policy it sends itself.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const TRAEFIK = read('deploy/vps/docker-compose.traefik.yml');
const CADDY = read('deploy/Caddyfile');

/** The Traefik labels of the app, as key and value. */
const labels = new Map(
  TRAEFIK.split('\n')
    .map((l) => l.match(/^\s*- "?(traefik\.[^=]+)=(.*?)"?$/))
    .filter((m) => m !== null)
    .map((m) => [m[1], m[2]]),
);

/** The headers a Traefik headers middleware sends, from its labels. */
function middleware(name: string): Record<string, string> {
  const prefix = `traefik.http.middlewares.${name}.headers.`;
  const out: Record<string, string> = {};
  for (const [key, value] of labels) {
    if (!key.startsWith(prefix)) continue;
    const option = key.slice(prefix.length);
    if (option === 'stsSeconds') out['Strict-Transport-Security'] = `max-age=${value}`;
    else if (option === 'contentTypeNosniff' && value === 'true') out['X-Content-Type-Options'] = 'nosniff';
    else if (option === 'frameDeny' && value === 'true') out['X-Frame-Options'] = 'DENY';
    else if (option === 'referrerPolicy') out['Referrer-Policy'] = value;
    else if (option === 'permissionsPolicy') out['Permissions-Policy'] = value;
    else if (option === 'contentSecurityPolicy') out['Content-Security-Policy'] = value;
    else if (option.startsWith('customResponseHeaders.')) out[option.slice('customResponseHeaders.'.length)] = value;
    else assert.fail(`the test does not know Traefik's option ${option}: add it here`);
  }
  return out;
}

/** The headers Caddy sends on every answer, and the policy it sends on the app's own. */
function caddy() {
  const block = CADDY.match(/\theader \{\n([\s\S]*?)\n\t\}/);
  assert.ok(block, 'the Caddyfile has a header block');
  const all = Object.fromEntries(
    block[1]
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => {
        const [, name, value] = l.match(/^(\S+)\s+(.*)$/)!;
        return [name, value.replace(/^"(.*)"$/, '$1')];
      }),
  );
  const csp = CADDY.match(/^\theader @app Content-Security-Policy "(.*)"$/m)?.[1];
  return { all, csp };
}

const csp = () => middleware('patpfm-csp')['Content-Security-Policy'];

test('Traefik and Caddy send the same security headers', () => {
  const all = middleware('patpfm-headers');
  assert.deepEqual(Object.keys(all).sort(), [
    'Cross-Origin-Opener-Policy',
    'Permissions-Policy',
    'Referrer-Policy',
    'Strict-Transport-Security',
    'X-Content-Type-Options',
    'X-Frame-Options',
  ]);
  assert.deepEqual(Object.keys(middleware('patpfm-csp')), ['Content-Security-Policy']);
  assert.deepEqual(caddy().all, all);
  assert.equal(caddy().csp, csp());
});

test('the app gets every header; the payment-request page keeps its own, stricter policy', () => {
  assert.equal(labels.get('traefik.http.routers.patpfm.middlewares'), 'patpfm-headers,patpfm-csp');
  assert.match(labels.get('traefik.http.routers.patpfm-request.rule') ?? '', /&& PathPrefix\(`\/r\/`\)$/);
  assert.equal(labels.get('traefik.http.routers.patpfm-request.middlewares'), 'patpfm-headers');
  assert.equal(labels.get('traefik.http.routers.patpfm-request.service'), 'patpfm');
  for (const key of ['entrypoints', 'tls.certresolver'])
    assert.equal(
      labels.get(`traefik.http.routers.patpfm-request.${key}`),
      labels.get(`traefik.http.routers.patpfm.${key}`),
      key,
    );
  assert.match(CADDY, /^\t@app not path \/r\/\*$/m, 'Caddy leaves the policy of /r/ to the page');
});

test("only the app's own scripts run, and no other site shows the app in a frame", () => {
  const d = Object.fromEntries(
    csp()
      .split(';')
      .map((x) => x.trim().split(/\s+/))
      .map(([k, ...v]) => [k, v]),
  );
  assert.deepEqual(d['script-src'], ["'self'"], 'no inline scripts, no eval, no other hosts');
  assert.deepEqual(d['default-src'], ["'self'"]);
  assert.deepEqual(d['object-src'], ["'none'"]);
  assert.deepEqual(d['frame-ancestors'], ["'none'"]);
  assert.deepEqual(d['connect-src'], ["'self'"], 'the web app only talks to its own API');
});
