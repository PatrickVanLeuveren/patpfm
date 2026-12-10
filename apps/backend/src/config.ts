export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres@localhost:5432/patpfm',
  appPassword: process.env.APP_PASSWORD ?? '',
  sessionSecret: process.env.SESSION_SECRET ?? '',
  ingestToken: process.env.INGEST_TOKEN ?? '',
  secureCookie: (process.env.COOKIE_SECURE ?? 'false') === 'true',
  // How many users are brought up to date at the same time, at start and when the day changes.
  refreshConcurrency: Math.max(1, Math.min(8, Number(process.env.REFRESH_CONCURRENCY ?? 4) || 4)),
  seedDemo: (process.env.SEED_DEMO ?? 'true') === 'true',
  webDir: process.env.WEB_DIR ?? new URL('../../web/dist', import.meta.url).pathname,
  schemaFile: process.env.SCHEMA_FILE ?? new URL('../db/schema.sql', import.meta.url).pathname,
};
