/**
 * Worker for job type `pfm.report`: a process reports how something ended.
 *
 * Every "Tell the app: …" task in the BPMN models is this job type; its `outcome` header says what
 * happened. The report is stored in `process_trace`, once per job (a job handed out twice is stored
 * once), and links a transfer request to its process instance for the admin screen.
 */
import { tx, type Client } from '../../db.js';
import { at, state } from '../client.js';
import { SUBJECT } from '../messages.js';
import { isUuid } from '../../values.js';

export interface ReportJob {
  jobKey: string;
  processInstanceKey: string;
  processDefinitionId: string;
  elementId: string;
  customHeaders?: Record<string, unknown>;
  variables?: Record<string, unknown>;
}

/** Stores one report. Returns the outcome. */
export async function storeReport(c: Client, job: ReportJob): Promise<string> {
  const outcome = String(job.customHeaders?.outcome ?? 'reported');
  const subject = SUBJECT[job.processDefinitionId];
  const id = subject ? job.variables?.[subject.variable] : undefined;
  const subjectId = isUuid(id) ? id : null;
  const userId =
    subjectId && subject
      ? ((await c.query(`SELECT user_id FROM ${subject.table} WHERE id = $1`, [subjectId])).rows[0]?.user_id ?? null)
      : null;
  await c.query(
    `INSERT INTO process_trace (job_key, process_instance_key, process_id, element_id, outcome, subject_id, user_id, variables)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (job_key) DO NOTHING`,
    [
      String(job.jobKey),
      String(job.processInstanceKey),
      job.processDefinitionId,
      job.elementId,
      outcome,
      subjectId,
      userId,
      JSON.stringify(job.variables ?? {}),
    ],
  );
  if (subject?.table === 'transfer_request' && subjectId)
    await c.query(`UPDATE transfer_request SET process_instance_key = $2 WHERE id = $1`, [
      subjectId,
      String(job.processInstanceKey),
    ]);
  return outcome;
}

/** The handler the SDK's job worker calls. */
export async function handleReport<R>(
  job: ReportJob & { retries: number; complete: () => Promise<R>; fail: (body: unknown) => Promise<R> },
): Promise<R> {
  try {
    await tx((c) => storeReport(c, job));
    state.worker.reported++;
    state.worker.at = at();
    state.worker.error = null;
    return await job.complete();
  } catch (e) {
    // Camunda tries again after the back-off; when the retries run out it raises an incident in Operate.
    state.worker.error = String((e as Error).message ?? e).slice(0, 500);
    return job.fail({ errorMessage: state.worker.error, retries: Math.max(0, job.retries - 1), retryBackOff: 10_000 });
  }
}
