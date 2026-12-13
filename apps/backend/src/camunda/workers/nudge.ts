/**
 * Worker for job type `pfm.nudge`: a process decided it is time to tell the user something.
 *
 * Camunda decides *when* (a timer, or an administrator's choice in Tasklist); the app decides
 * *whether it is still true* and *how*: it checks the situation in its own database first and
 * sends the message through its existing nudge rules. Those rules keep one nudge per occasion, so a
 * job handed out twice, or a reminder the app's daily run already sent, gives no second message.
 *
 * The `nudge` header of the service task says which reminder:
 * - consent_soon, consent_last, consent_ended: the permission to read an account at another bank
 *   ends in two weeks, in three days, or has ended (process pfm-bank-consent);
 * - transfer_delayed: the bank has not carried out a transfer yet (process pfm-transfer-request).
 */
import { remindConsent } from '../../connections.js';
import { tx } from '../../db.js';
import { tellTransferDelayed } from '../../transfers.js';
import { at, state } from '../client.js';

export const NUDGES = ['consent_soon', 'consent_last', 'consent_ended', 'transfer_delayed'] as const;
export type NudgeKind = (typeof NUDGES)[number];

export interface NudgeJob {
  customHeaders?: Record<string, unknown>;
  variables?: Record<string, unknown>;
}

/** Sends the reminder a job asks for, if it still applies. `why` ends up in the process as a variable. */
export async function nudgeFor(job: NudgeJob): Promise<{ nudged: boolean; why: string }> {
  const kind = String(job.customHeaders?.nudge ?? '') as NudgeKind;
  const v = job.variables ?? {};
  const text = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
  if (kind.startsWith('consent_')) {
    if (!text('accountId') || !text('expiresAt')) throw new Error('A consent reminder needs accountId and expiresAt');
    const stage = kind === 'consent_soon' ? 'soon' : kind === 'consent_last' ? 'last' : 'ended';
    return tx((c) => remindConsent(c, text('accountId'), text('expiresAt'), stage));
  }
  if (kind === 'transfer_delayed') {
    if (!text('requestId')) throw new Error('A delayed transfer needs requestId');
    return tx((c) => tellTransferDelayed(c, text('requestId')));
  }
  throw new Error(`Unknown nudge "${kind}"`);
}

/** The handler the SDK's job worker calls. */
export async function handleNudge<R>(
  job: NudgeJob & {
    retries: number;
    complete: (variables?: Record<string, unknown>) => Promise<R>;
    fail: (body: unknown) => Promise<R>;
  },
): Promise<R> {
  try {
    const { nudged, why } = await nudgeFor(job);
    if (nudged) state.worker.nudged++;
    state.worker.at = at();
    state.worker.error = null;
    return await job.complete({ nudged, why });
  } catch (e) {
    state.worker.error = String((e as Error).message ?? e).slice(0, 500);
    return job.fail({ errorMessage: state.worker.error, retries: Math.max(0, job.retries - 1), retryBackOff: 10_000 });
  }
}
