/**
 * The reporting screen: what the app worked out, what triggered it, which rules were checked,
 * which nudges went out and which events it would publish. Also the rule that decides who sees
 * the admin parts of the app.
 *
 * An administrator sees every user; anyone else sees only their own runs and events.
 */
import { pool } from './db.js';

// ---- Who sees the admin parts ----
export type AdminAccess = 'everyone' | 'administrators';
export async function adminAccess(): Promise<AdminAccess> {
  const v = (await pool.query(`SELECT value FROM app_setting WHERE key = 'admin_access'`)).rows[0]?.value;
  return v === 'administrators' ? 'administrators' : 'everyone';
}
/** The parts of the API that belong to the admin side of the app. */
const ADMIN_PATHS = ['/api/care', '/api/reporting', '/api/calculations', '/api/custom-widgets', '/api/nudge-rules'];
export const isAdminPath = (url: string) =>
  ADMIN_PATHS.some((p) => url === p || url.startsWith(`${p}/`) || url.startsWith(`${p}?`));
