import { buildApp, prepareDatabase } from './app.js';
import { password, passwordWasGenerated } from './auth.js';
import { config } from './config.js';
import { today } from './dates.js';
import { pool, tx } from './db.js';
import { assignMissingExperiences } from './experience.js';
import { seedDemo } from './seed.js';
import { seedDemoGoals } from './goals.js';
import { startKeepingUp } from './recompute.js';
import { startCamunda } from './camunda/index.js';

const { app } = await buildApp();

async function main() {
  if ((await prepareDatabase()).created) app.log.info('database schema created');
  if (config.seedDemo) {
    const user = await tx((c) => seedDemo(c, today()));
    if (user) {
      await tx((c) => seedDemoGoals(c, user, today()));
      app.log.info('demo data loaded');
    }
  }
  // Without demo data there is still one (empty) household to sign in to.
  await pool.query(
    `INSERT INTO app_user (external_ref, display_name, role) SELECT 'owner', 'My household', 'administrator' WHERE NOT EXISTS (SELECT 1 FROM app_user)`,
  );
  // Every user is in a group that says how much of the app they see; who has none yet gets one from what they have.
  await tx(assignMissingExperiences);
  // Users are brought up to date from a queue: those behind now, everyone after the day changes
  // (the outlook moves with the calendar even when no transaction arrives), and whoever gets transactions.
  await startKeepingUp((e) => app.log.error(e));

  if (passwordWasGenerated) app.log.warn(`APP_PASSWORD is not set; generated one for this run: ${password}`);
  await app.listen({ port: config.port, host: '0.0.0.0' });
  // Camunda follows the app's actions as processes; nothing in the app waits for it.
  startCamunda(app.log);
}

main().catch((e) => {
  app.log.error(e);
  process.exit(1);
});
