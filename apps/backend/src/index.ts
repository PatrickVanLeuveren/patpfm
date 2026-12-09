import { existsSync } from 'node:fs';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { routes } from './api.js';
import { password, passwordWasGenerated } from './auth.js';
import { recompute } from './budget.js';
import { config } from './config.js';
import { today } from './dates.js';
import { migrate, upgrade, pool, tx, waitForDb } from './db.js';
import { seedReference } from './reference.js';
import { seedDemo } from './seed.js';
import { seedDemoGoals } from './goals.js';

const app = Fastify({ logger: true, trustProxy: true, bodyLimit: 20 * 1024 * 1024 });

async function refreshAll(cause: 'day_passed' | 'initial') {
  const users = await pool.query(`SELECT id FROM app_user WHERE status = 'active'`);
  for (const u of users.rows) await tx((c) => recompute(c, u.id, today(), { type: cause }));
}

async function main() {
  await waitForDb();
  if (await migrate()) app.log.info('database schema created');
  await upgrade();
  await tx(seedReference);
  if (config.seedDemo) {
    const user = await tx((c) => seedDemo(c, today()));
    if (user) { await tx((c) => seedDemoGoals(c, user, today())); app.log.info('demo data loaded'); }
  }
  // Without demo data there is still one (empty) household to sign in to.
  await pool.query(`INSERT INTO app_user (external_ref, display_name, role) SELECT 'owner', 'My household', 'administrator' WHERE NOT EXISTS (SELECT 1 FROM app_user)`);
  await refreshAll('initial');
  // The outlook moves with the calendar even when no transaction arrives.
  let last = today();
  setInterval(() => {
    if (today() === last) return;
    last = today();
    refreshAll('day_passed').catch((e) => app.log.error(e));
  }, 10 * 60_000).unref();

  await app.register(cookie);
  await app.register(routes);
  if (existsSync(config.webDir)) {
    await app.register(fastifyStatic, { root: config.webDir });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/') ? reply.code(404).send({ error: 'Not found' }) : reply.sendFile('index.html'));
  }
  if (passwordWasGenerated) app.log.warn(`APP_PASSWORD is not set; generated one for this run: ${password}`);
  await app.listen({ port: config.port, host: '0.0.0.0' });
}

main().catch((e) => {
  app.log.error(e);
  process.exit(1);
});
