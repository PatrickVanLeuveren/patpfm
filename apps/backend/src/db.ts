import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { config } from './config.js';

pg.types.setTypeParser(20, (v) => Number(v)); // bigint: amounts in minor units fit a JS number
pg.types.setTypeParser(1082, (v) => v); // date stays 'YYYY-MM-DD'

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
export type Client = pg.PoolClient;

export async function tx<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Changes since the first schema. Every statement can run again safely; they run at each start. */
const UPGRADES = `
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS login text;
  ALTER TABLE app_user ADD COLUMN IF NOT EXISTS password_hash text;
  ALTER TABLE recurring_series ADD COLUMN IF NOT EXISTS manual boolean NOT NULL DEFAULT false;
  ALTER TABLE forecast_item ADD COLUMN IF NOT EXISTS label text;
  CREATE INDEX IF NOT EXISTS transaction_tags_idx ON transaction USING gin (tags);
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS latitude double precision;
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS longitude double precision;
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS address text;
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS city text;
  ALTER TABLE merchant ADD COLUMN IF NOT EXISTS country char(2);
  CREATE UNIQUE INDEX IF NOT EXISTS app_user_login_key ON app_user (lower(login));
`;
export const upgrade = () => tx((c) => c.query(UPGRADES));

/** Applies the schema on an empty database. Later changes will become numbered migrations. */
export async function migrate() {
  const { rows } = await pool.query(`SELECT to_regclass('public.app_user') AS t`);
  if (rows[0].t) return false;
  const sql = await readFile(config.schemaFile, 'utf8');
  await tx((c) => c.query(sql));
  return true;
}

export async function waitForDb(attempts = 30) {
  for (let i = 0; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      if (i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}
