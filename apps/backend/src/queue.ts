/**
 * The users waiting to be brought up to date.
 *
 * Storing a transaction is cheap; working out what follows from it (patterns, the outlook, free to
 * spend, nudges) is not. So a request that brings transactions only notes that its user has to be
 * brought up to date, and workers do that a moment later: once for everything that came in
 * meanwhile. The once-a-day work goes through the same queue, each user at a moment of their own.
 *
 * A user has at most one row per kind. More coming in while a row waits or runs raises its version;
 * a worker only removes the row it finished when the version is still the one it started with, so
 * nothing that came in during a run is lost.
 *
 * This module knows nothing of the recalculation itself: the caller passes in what a job does.
 */
import type { Day } from './dates.js';
import { pool, type Client } from './db.js';
import type { Recompute } from './recompute-types.js';

export type JobKind = 'transaction' | 'daily';
export interface Job {
  userId: string;
  kind: JobKind;
  /** Transactions that came in since the user was queued. */
  transactions: number;
  /** The round over all users this job belongs to, if any. */
  batch: number | null;
  version: number;
}
type Query = Pick<Client, 'query'>;

/** After this many failed attempts a job stays in the queue as failed, for someone to look at. */
export const MAX_ATTEMPTS = 5;
/** A job a worker claimed and never finished (the process stopped) is taken again after this long. */
const ABANDONED = `interval '10 minutes'`;

/**
 * Notes, in the transaction that stored them, that `n` transactions came in for a user. The user is
 * brought up to date `delayMs` after the first of a burst; later ones join that run.
 */
export async function enqueueTransactions(c: Query, userId: string, n: number, delayMs: number) {
  await c.query(
    `INSERT INTO recompute_queue AS q (user_id, kind, transactions, due_at)
     VALUES ($1, 'transaction', $2, now() + make_interval(secs => $3::numeric / 1000))
     ON CONFLICT (user_id, kind) DO UPDATE
       SET transactions = q.transactions + EXCLUDED.transactions, version = q.version + 1,
           -- A row a worker is on, or one that failed, starts a new wait; a waiting one keeps its moment.
           due_at = CASE WHEN q.claimed_at IS NOT NULL OR q.failed THEN EXCLUDED.due_at ELSE q.due_at END,
           attempts = 0, failed = false, last_error = NULL`,
    [userId, n, delayMs],
  );
}

/**
 * Queues the once-a-day work for every active user it has not run for on `today`, spread evenly
 * over `spreadMs`. Returns the round it recorded, or null when nobody was waiting for it.
 */
export async function enqueueDaily(cause: string, today: string, spreadMs: number, concurrency: number) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const batch = (
      await c.query(`INSERT INTO refresh_batch (cause, users, concurrency) VALUES ($1, 0, $2) RETURNING id`, [
        cause,
        concurrency,
      ])
    ).rows[0].id as number;
    const queued = await c.query(
      `INSERT INTO recompute_queue AS q (user_id, kind, batch_id, due_at)
       SELECT id, 'daily', $1, now() + make_interval(secs => random() * $2::numeric / 1000)
       FROM app_user WHERE status = 'active' AND refreshed_on IS DISTINCT FROM $3::date
       ON CONFLICT (user_id, kind) DO UPDATE SET batch_id = EXCLUDED.batch_id, version = q.version + 1,
         due_at = least(q.due_at, EXCLUDED.due_at), attempts = 0, failed = false, last_error = NULL`,
      [batch, spreadMs, today],
    );
    if (!queued.rowCount) {
      await c.query('ROLLBACK');
      return null;
    }
    await c.query(`UPDATE refresh_batch SET users = $2 WHERE id = $1`, [batch, queued.rowCount]);
    await c.query('COMMIT');
    return { batch, users: queued.rowCount };
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Takes the job that is due longest, or any waiting job with `all` (the tests, a shutdown). */
async function claim(all: boolean): Promise<Job | null> {
  const r = await pool.query(
    `UPDATE recompute_queue q SET claimed_at = now(), attempts = attempts + 1
     FROM (SELECT user_id, kind FROM recompute_queue
           WHERE NOT failed AND (due_at <= now() OR $1) AND (claimed_at IS NULL OR claimed_at < now() - ${ABANDONED})
           ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED) x
     WHERE q.user_id = x.user_id AND q.kind = x.kind
     RETURNING q.user_id AS "userId", q.kind, q.transactions, q.batch_id AS batch, q.version`,
    [all],
  );
  return (r.rows[0] as Job | undefined) ?? null;
}

/** A round over all users is done when none of its users waits any more: its duration and failures are kept. */
async function closeRound(batch: number) {
  await pool.query(
    `UPDATE refresh_batch b SET duration_ms = round(extract(epoch FROM now() - b.started_at) * 1000),
            failed = (SELECT count(*) FROM recompute_queue q WHERE q.batch_id = b.id AND q.failed)
     WHERE b.id = $1 AND NOT EXISTS (SELECT 1 FROM recompute_queue q WHERE q.batch_id = b.id AND NOT q.failed)`,
    [batch],
  );
}

/**
 * Does one job, if one is due. Returns whether there was one. A job that fails waits a little
 * longer each time and is given up after `MAX_ATTEMPTS`; its user is queued again by their next
 * transaction or the next day.
 */
export async function workOne(
  run: (job: Job) => Promise<void>,
  onError: (e: unknown) => void,
  all = false,
): Promise<boolean> {
  const job = await claim(all);
  if (!job) return false;
  try {
    await run(job);
    // More came in while it ran: the row stays and is done again.
    const done = await pool.query(`DELETE FROM recompute_queue WHERE user_id = $1 AND kind = $2 AND version = $3`, [
      job.userId,
      job.kind,
      job.version,
    ]);
    if (!done.rowCount)
      await pool.query(
        `UPDATE recompute_queue SET claimed_at = NULL, attempts = 0, transactions = greatest(transactions - $3, 0) WHERE user_id = $1 AND kind = $2`,
        [job.userId, job.kind, job.transactions],
      );
  } catch (e) {
    onError(e);
    await pool.query(
      `UPDATE recompute_queue SET claimed_at = NULL, failed = attempts >= $3, last_error = $4,
              due_at = now() + attempts * interval '30 seconds'
       WHERE user_id = $1 AND kind = $2`,
      [job.userId, job.kind, MAX_ATTEMPTS, String(e instanceof Error ? e.message : e).slice(0, 500)],
    );
  }
  if (job.batch !== null) await closeRound(job.batch);
  return true;
}

/** Does every waiting job now, whether it is due or not. For the tests and for a start that must not leave anyone behind. */
export async function drain(run: (job: Job) => Promise<void>, onError: (e: unknown) => void, concurrency = 1) {
  let n = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, async () => {
      while (await workOne(run, onError, true)) n++;
    }),
  );
  return n;
}

/**
 * Starts workers that keep doing the jobs that are due. A worker that finds nothing looks again
 * after `idleMs`. Returns a function that stops them once the jobs they are on are finished.
 */
export function startWorkers(
  run: (job: Job) => Promise<void>,
  onError: (e: unknown) => void,
  opts: { concurrency: number; idleMs?: number },
) {
  let stopped = false;
  const idle = opts.idleMs ?? 500;
  const loops = Array.from({ length: Math.max(1, opts.concurrency) }, async () => {
    while (!stopped) {
      let worked = false;
      try {
        worked = await workOne(run, onError);
      } catch (e) {
        onError(e);
      }
      if (!worked && !stopped) await new Promise((r) => setTimeout(r, idle).unref());
    }
  });
  return async () => {
    stopped = true;
    await Promise.all(loops);
  };
}

/** How many users wait, how long the longest-waiting one is overdue, and how many jobs were given up. */
export async function queueState(c: Query = pool) {
  const r = await c.query(
    `SELECT count(*) FILTER (WHERE NOT failed)::int AS waiting,
            count(*) FILTER (WHERE failed)::int AS failed,
            coalesce(round(extract(epoch FROM now() - min(due_at) FILTER (WHERE NOT failed AND due_at <= now())))::int, 0) AS "overdueSeconds"
     FROM recompute_queue`,
  );
  return r.rows[0] as { waiting: number; failed: number; overdueSeconds: number };
}

/**
 * What a route does after it stored transactions from a feed, in the same database transaction:
 * queue the user to be brought up to date, or do it at once. At once when the installation says so
 * (`delayMs` 0) and for a load of history, which is rare, large and looked at as a whole. Returns
 * free to spend when it was worked out here; `pending` says that it follows in a moment.
 */
export async function afterTransactions(
  c: Client,
  userId: string,
  today: Day,
  changed: number,
  opts: { historical: boolean; delayMs: number; detail?: Record<string, unknown> },
  recompute: Recompute,
): Promise<{ freeToSpend: number | null; pending: boolean }> {
  if (opts.delayMs > 0 && !opts.historical) {
    if (changed > 0) await enqueueTransactions(c, userId, changed, opts.delayMs);
    const stored = await c.query(
      `SELECT r.value FROM calculation_result r JOIN calculation k ON k.id = r.calculation_id WHERE r.user_id = $1 AND k.ref = 'sys.free_to_spend'`,
      [userId],
    );
    return { freeToSpend: (stored.rows[0]?.value.amount as number | undefined) ?? null, pending: changed > 0 };
  }
  const fts = await recompute(c, userId, today, {
    type: 'transaction',
    detail: { batch: changed, historical: opts.historical, ...opts.detail },
  });
  return { freeToSpend: fts.amount, pending: false };
}
