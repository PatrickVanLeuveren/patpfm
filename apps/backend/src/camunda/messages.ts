/**
 * What the app tells Camunda, and how the two are compared. Pure: no database, no network.
 *
 * Only ids, amounts, dates and statuses go to Camunda: no account numbers, names or descriptions,
 * because everything in a process variable can be read in Operate and stays in its history.
 */

export const PROCESS = {
  transfer: 'pfm-transfer-request',
  cover: 'pfm-bill-cover',
  scheduled: 'pfm-scheduled-payment',
  consent: 'pfm-bank-consent',
} as const;

/** The job types the app's workers take (see ./workers). */
export const JOB_TYPE = { report: 'pfm.report', nudge: 'pfm.nudge' } as const;

/** How long Camunda keeps a message no process waits for yet; also the window in which a repeat is refused. */
export const MESSAGE_TTL_MS = 7 * 86_400_000;

/** The outbox events that become messages. Everything else is not a process (recalculations, nudges). */
export const PROCESS_EVENTS = [
  'transfer.requested',
  'transfer.status_changed',
  'bill_cover.checked',
  'scheduled_payment.created',
  'scheduled_payment.ended',
  'account.consent_period',
  'account.consent_stopped',
];

/** The variable that names what a process is about, and the table it lives in. */
export const SUBJECT: Record<string, { variable: string; table: string }> = {
  [PROCESS.transfer]: { variable: 'requestId', table: 'transfer_request' },
  [PROCESS.cover]: { variable: 'coverId', table: 'bill_cover' },
  [PROCESS.scheduled]: { variable: 'scheduledId', table: 'payment_commitment' },
  [PROCESS.consent]: { variable: 'accountId', table: 'account' },
};

export interface Message {
  name: string;
  correlationKey: string;
  variables: Record<string, unknown>;
  /**
   * Only for a process that waits for it at this moment: sent with correlate, not publish. Camunda
   * then keeps nothing, and answers with the instance it reached, or 404 when nothing waits.
   */
  onlyIfWaiting?: true;
}
/** Settings the processes get from the app's configuration. */
export interface MessageSettings {
  escalateAfter: string;
}

const STATUSES = new Set(['accepted', 'executed', 'rejected', 'failed', 'expired']);
/** The statuses that end a transfer: the bank, or time, has answered. */
const FINAL = new Set(['executed', 'rejected', 'failed', 'expired']);
/** An ISO 8601 duration such as PT4H or P1D: what a BPMN timer accepts. */
export const isDuration = (v: string) => /^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?$/.test(v);
const DEFAULTS: MessageSettings = { escalateAfter: 'PT4H' };

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** One consent period of one account: a renewal starts a new period with a new key. */
export const consentKey = (accountId: string, expiresAt: string) => `${accountId}/${expiresAt}`;

/** The messages one outbox event becomes. */
export function messagesFor(
  eventType: string,
  p: Record<string, unknown>,
  settings: MessageSettings = DEFAULTS,
): Message[] {
  if (!p || p.historical === true) return [];
  switch (eventType) {
    case 'transfer.requested': {
      const requestId = str(p.requestId);
      if (!requestId) return [];
      const escalateAfter = isDuration(settings.escalateAfter) ? settings.escalateAfter : DEFAULTS.escalateAfter;
      const out: Message[] = [
        {
          name: 'transfer.requested',
          correlationKey: requestId,
          variables: {
            requestId,
            purpose: str(p.purpose),
            amount: num(p.amount),
            currency: str(p.currency),
            expiresOn: str(p.expiresOn),
            scheduled: !!p.scheduledPaymentId,
            escalateAfter,
          },
        },
      ];
      // A date of a scheduled payment: its own process hears about it too, and follows this request.
      const scheduledId = str(p.scheduledPaymentId);
      if (scheduledId)
        out.push({
          name: 'scheduled_payment.date_requested',
          correlationKey: scheduledId,
          variables: { requestId, dueOn: str(p.dueOn) },
        });
      return out;
    }
    case 'transfer.status_changed': {
      const requestId = str(p.requestId),
        status = str(p.status);
      if (!requestId || !status || !STATUSES.has(status)) return [];
      const out: Message[] = [
        {
          name: `transfer.${status}`,
          correlationKey: requestId,
          variables: { status, confirmedBy: str(p.confirmedBy), reasonCode: str(p.reasonCode) },
        },
      ];
      // An open "check with the bank" task in Tasklist is no longer needed: this closes it, and the
      // process goes back to waiting, where it takes the status message above. Only for a task that is
      // open now: when none is, nothing waits for it, and a later task must not be closed by an old answer.
      if (FINAL.has(status))
        out.push({ name: 'transfer.answered', correlationKey: requestId, variables: {}, onlyIfWaiting: true });
      return out;
    }
    case 'bill_cover.checked': {
      const coverId = str(p.coverId);
      if (!coverId) return [];
      return [
        {
          name: 'bill_cover.checked',
          correlationKey: coverId,
          variables: {
            coverId,
            outcome: str(p.outcome),
            reason: str(p.reason),
            requestId: str(p.requestId),
            amount: num(p.amount),
            short: num(p.short),
            dueDate: str(p.dueDate),
          },
        },
      ];
    }
    case 'scheduled_payment.created': {
      const scheduledId = str(p.scheduledId);
      if (!scheduledId) return [];
      return [
        {
          name: 'scheduled_payment.created',
          correlationKey: scheduledId,
          variables: {
            scheduledId,
            amount: num(p.amount),
            currency: str(p.currency),
            firstDate: str(p.firstDate),
            cadence: str(p.cadence),
            endDate: str(p.endDate),
            toOwnAccount: p.toOwnAccount === true,
          },
        },
      ];
    }
    case 'scheduled_payment.ended': {
      const scheduledId = str(p.scheduledId);
      if (!scheduledId) return [];
      return [
        { name: 'scheduled_payment.ended', correlationKey: scheduledId, variables: { endStatus: str(p.status) } },
      ];
    }
    case 'account.consent_period': {
      // A new period of permission to read an account at another bank. A renewal ends the previous
      // period's process (its key) and starts one for the new period: two keys, so they never meet.
      const accountId = str(p.accountId),
        expiresAt = str(p.expiresAt);
      if (!accountId || !expiresAt) return [];
      const out: Message[] = [];
      const previous = str(p.previousExpiresAt);
      if (previous && previous !== expiresAt)
        out.push({
          name: 'account.consent_renewed',
          correlationKey: consentKey(accountId, previous),
          variables: { renewedUntil: expiresAt },
        });
      out.push({
        name: 'account.consent_period',
        correlationKey: consentKey(accountId, expiresAt),
        variables: { accountId, expiresAt, consentKey: consentKey(accountId, expiresAt) },
      });
      return out;
    }
    case 'account.consent_stopped': {
      const accountId = str(p.accountId),
        expiresAt = str(p.expiresAt);
      if (!accountId || !expiresAt) return [];
      return [{ name: 'account.consent_stopped', correlationKey: consentKey(accountId, expiresAt), variables: {} }];
    }
  }
  return [];
}

/**
 * Whether what Camunda concluded about a transfer matches the app. Null while the process has not
 * reported yet. The app's state machine and the process's are built from the same events, so a
 * difference points at a lost or wrongly ordered event on one side.
 */
export function processAgrees(status: string, outcome: string | null): boolean | null {
  if (!outcome) return null;
  if (outcome === 'executed' || outcome === 'executed_late') return status === 'executed';
  if (outcome === 'not_carried_out') return ['rejected', 'failed', 'expired'].includes(status);
  return null;
}
