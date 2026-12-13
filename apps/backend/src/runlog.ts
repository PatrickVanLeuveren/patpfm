/**
 * The run log: what the app worked out, when, why and how long it took.
 *
 * Every recalculation for a user is one run. While it is busy, the steps it goes through, the
 * numbers it handled and the rules it checked are collected here (through AsyncLocalStorage, so
 * the code that does the work only has to say `step(...)`, `stat(...)` or `noteRule(...)`), and
 * the run is written as one row in the same transaction as the work itself.
 *
 * Events the app would publish go to the outbox (`publish`), where the reporting screen shows them.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Client } from './db.js';

export const EVENTS_TOPIC = 'pfm.events.v1';

export interface RuleNote {
  rule: string;
  event: string;
  subject: string | null;
  outcome: boolean | null;
  sent: boolean;
  why: string;
}
interface Run {
  steps: { name: string; ms: number }[];
  stats: Record<string, number>;
  rules: RuleNote[];
  before: number | null;
  after: number | null;
}

const runs = new AsyncLocalStorage<Run>();
/** Set while the app refreshes all users, so each run knows which round it belongs to. */
export const batches = new AsyncLocalStorage<number>();

const ms = (since: number) => Math.round((performance.now() - since) * 10) / 10;

/** Times one step of the run in progress. Outside a run it just does the work. */
export async function step<T>(name: string, work: () => Promise<T>): Promise<T> {
  const run = runs.getStore();
  if (!run) return work();
  const t = performance.now();
  try {
    return await work();
  } finally {
    run.steps.push({ name, ms: ms(t) });
  }
}

/** Adds to a counter of the run in progress, such as the number of transactions read. */
export function stat(name: string, n: number) {
  const run = runs.getStore();
  if (run) run.stats[name] = (run.stats[name] ?? 0) + n;
}

export function noteRule(note: RuleNote) {
  runs.getStore()?.rules.push(note);
}
export function noteValue(before: number | null, after: number) {
  const run = runs.getStore();
  if (run) {
    run.before = before;
    run.after = after;
  }
}

/**
 * Runs `work` as one logged run. Inside a run that is already going it simply joins that one.
 * A run in which nothing happened (no step, no rule) leaves no row.
 */
export async function logged<T>(
  c: Client,
  userId: string,
  cause: { type: string; detail?: Record<string, unknown> },
  work: () => Promise<T>,
): Promise<T> {
  if (runs.getStore()) return work();
  const run: Run = { steps: [], stats: {}, rules: [], before: null, after: null };
  const t = performance.now();
  const result = await runs.run(run, work);
  if (run.steps.length || run.rules.length) {
    await c.query(
      `INSERT INTO recompute_run (user_id, batch_id, cause_type, cause_detail, started_at, duration_ms, steps, stats, rules, value_before, value_after)
       VALUES ($1,$2,$3,$4, clock_timestamp() - make_interval(secs => $5::numeric / 1000), $5,$6,$7,$8,$9,$10)`,
      [
        userId,
        batches.getStore() ?? null,
        cause.type,
        JSON.stringify(cause.detail ?? {}),
        ms(t),
        JSON.stringify(run.steps),
        JSON.stringify(run.stats),
        JSON.stringify(run.rules),
        run.before,
        run.after,
      ],
    );
  }
  return result;
}

/** Writes a domain event to the outbox, in the transaction of the change it describes. */
export async function publish(
  c: Client,
  userId: string,
  eventType: string,
  payload: Record<string, unknown>,
  historical = false,
) {
  await c.query(`INSERT INTO outbox (user_id, topic, event_type, payload, historical) VALUES ($1,$2,$3,$4,$5)`, [
    userId,
    EVENTS_TOPIC,
    eventType,
    JSON.stringify({ ...payload, historical }),
    historical,
  ]);
}
