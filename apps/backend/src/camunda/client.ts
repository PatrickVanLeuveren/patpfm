/**
 * The connection with Camunda: one client of Camunda's official TypeScript SDK
 * (@camunda8/orchestration-cluster-api, REST API v2), built from the app's own CAMUNDA_* settings.
 * The SDK signs in (basic or OAuth), retries what is worth retrying and runs the job workers.
 */
import { createCamundaClient, isSdkError } from '@camunda8/orchestration-cluster-api';
import { config } from '../config.js';

export type Camunda = ReturnType<typeof createCamundaClient>;

let client: Camunda | null = null;

/** The client, made on first use. Only called when CAMUNDA_URL is set. */
export function camunda(): Camunda {
  if (client) return client;
  const k = config.camunda;
  const auth: Record<string, string> = k.clientId
    ? {
        CAMUNDA_AUTH_STRATEGY: 'OAUTH',
        CAMUNDA_CLIENT_ID: k.clientId,
        CAMUNDA_CLIENT_SECRET: k.clientSecret,
        CAMUNDA_TOKEN_AUDIENCE: k.audience,
        ...(k.tokenUrl ? { CAMUNDA_OAUTH_URL: k.tokenUrl } : {}),
      }
    : k.user
      ? { CAMUNDA_AUTH_STRATEGY: 'BASIC', CAMUNDA_BASIC_AUTH_USERNAME: k.user, CAMUNDA_BASIC_AUTH_PASSWORD: k.password }
      : { CAMUNDA_AUTH_STRATEGY: 'NONE' };
  client = createCamundaClient({ config: { CAMUNDA_REST_ADDRESS: k.url, ...auth } });
  return client;
}

/** The HTTP status of a failed call; 0 when Camunda was not reached at all. */
export function statusOf(e: unknown): number {
  if (isSdkError(e) && 'status' in e && typeof e.status === 'number') return e.status;
  return 0;
}

/** What went wrong, in Camunda's own words when it gave any. */
export function messageOf(e: unknown): string {
  const status = statusOf(e);
  const detail = e as { detail?: string; title?: string; message?: string } | null;
  const text = detail?.detail ?? detail?.title ?? detail?.message ?? String(e);
  return (status ? `${status} ${text}` : `Camunda cannot be reached: ${text}`).slice(0, 500);
}

/** A refusal that will not change by trying again. Sign-in problems and overload are not that. */
export const isPermanent = (status: number) => status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);

/** Where a process instance can be looked at. */
export const operateLink = (processInstanceKey: string | null) =>
  config.camunda.url && processInstanceKey ? `${config.camunda.operateUrl}/processes/${processInstanceKey}` : null;

// ---- What the admin screen shows --------------------------------------------------------------------

export const at = () => new Date().toISOString();
export const state = {
  deployed: null as null | { at: string; processes: { id: string; version: number }[]; forms: string[] },
  deployError: null as string | null,
  relay: { at: null as string | null, sent: 0, error: null as string | null },
  worker: { at: null as string | null, reported: 0, nudged: 0, error: null as string | null },
};
