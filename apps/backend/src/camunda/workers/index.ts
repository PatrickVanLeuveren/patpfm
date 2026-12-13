/**
 * The app's job workers. They call out to Camunda for work (long polling through the SDK), so
 * Camunda needs no access to the app. Each handler ends every job with exactly one complete or fail.
 */
import { camunda } from '../client.js';
import { JOB_TYPE } from '../messages.js';
import { handleNudge } from './nudge.js';
import { handleReport } from './report.js';

let started = false;

export function startWorkers() {
  if (started) return;
  started = true;
  const c8 = camunda();
  const common = { workerName: 'patpfm', maxParallelJobs: 5, jobTimeoutMs: 30_000, pollTimeoutMs: 20_000 };
  c8.createJobWorker({ ...common, jobType: JOB_TYPE.report, jobHandler: (job) => handleReport(job) });
  c8.createJobWorker({ ...common, jobType: JOB_TYPE.nudge, jobHandler: (job) => handleNudge(job) });
}
