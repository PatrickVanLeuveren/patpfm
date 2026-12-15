/** The calendar the app lives by: "today", the day a payment is due, the turn of the day. Dutch time unless set. */
const timeZone = process.env.APP_TIME_ZONE || 'Europe/Amsterdam';
try {
  new Intl.DateTimeFormat('en', { timeZone });
} catch {
  throw new Error(`APP_TIME_ZONE "${timeZone}" is not a time zone (for example Europe/Amsterdam)`);
}

export const config = {
  timeZone,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres@localhost:5432/patpfm',
  appPassword: process.env.APP_PASSWORD ?? '',
  sessionSecret: process.env.SESSION_SECRET ?? '',
  ingestToken: process.env.INGEST_TOKEN ?? '',
  secureCookie: (process.env.COOKIE_SECURE ?? 'false') === 'true',
  // How many users are brought up to date at the same time, at start and when the day changes.
  refreshConcurrency: Math.max(1, Math.min(8, Number(process.env.REFRESH_CONCURRENCY ?? 4) || 4)),
  // How long a user waits after a transaction came in before they are brought up to date, so a burst
  // of transactions costs one recalculation. 0 = at once, in the request that brings the transactions.
  recomputeDelayMs: Math.max(0, Number(process.env.RECOMPUTE_DELAY_MS ?? 2000) || 0),
  // The minutes the once-a-day work is spread over after the day changed. A user who opens the app
  // before their turn is brought up to date at that moment.
  dayRollSpreadMinutes: Math.max(0, Number(process.env.DAY_ROLL_SPREAD_MINUTES ?? 60) || 0),
  seedDemo: (process.env.SEED_DEMO ?? 'true') === 'true',
  webDir: process.env.WEB_DIR ?? new URL('../../web/dist', import.meta.url).pathname,
  schemaFile: process.env.SCHEMA_FILE ?? new URL('../db/schema.sql', import.meta.url).pathname,
  // Camunda 8 follows the app's actions as processes (docs/camunda.md). Off when CAMUNDA_URL is empty.
  camunda: {
    url: (process.env.CAMUNDA_URL ?? '').replace(/\/+$/, ''),
    operateUrl: (
      process.env.CAMUNDA_OPERATE_URL || `${(process.env.CAMUNDA_URL ?? '').replace(/\/+$/, '')}/operate`
    ).replace(/\/+$/, ''),
    // Either a user (basic authentication) …
    user: process.env.CAMUNDA_USER ?? '',
    password: process.env.CAMUNDA_PASSWORD ?? '',
    // … or a client of Identity/Keycloak (OAuth client credentials).
    clientId: process.env.CAMUNDA_CLIENT_ID ?? '',
    clientSecret: process.env.CAMUNDA_CLIENT_SECRET ?? '',
    tokenUrl: process.env.CAMUNDA_OAUTH_URL ?? '',
    audience: process.env.CAMUNDA_TOKEN_AUDIENCE ?? 'orchestration-api',
    relayMs: Math.max(500, Number(process.env.CAMUNDA_RELAY_MS ?? 2000) || 2000),
    // Where administrators handle tasks the processes give them; defaults to CAMUNDA_URL + /tasklist.
    tasklistUrl: (
      process.env.CAMUNDA_TASKLIST_URL || `${(process.env.CAMUNDA_URL ?? '').replace(/\/+$/, '')}/tasklist`
    ).replace(/\/+$/, ''),
    // How long a transfer may wait for the bank before an administrator gets a task (ISO 8601 duration).
    escalateAfter: process.env.CAMUNDA_ESCALATE_AFTER || 'PT4H',
    bpmnDir: process.env.BPMN_DIR ?? new URL('../bpmn', import.meta.url).pathname,
  },
};
