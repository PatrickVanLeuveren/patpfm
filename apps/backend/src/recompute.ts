/**
 * Brings everything derived up to date after the ledger or the calendar moved: recurring patterns →
 * the outlook → free to spend (kept with its history when it changed) → nudge rules and the checks
 * that follow the fresh numbers.
 *
 * It is a list of steps, run in this order. Each says when it runs and which group of the run log it
 * is timed under (the groups Reporting shows). A step only uses what earlier steps left in the run.
 * Add a step here, in the place its inputs are ready; the modules it calls never import this file.
 */
import { inLanguage, isLanguage } from './language.js';
import { evaluateGraph } from './calc.js';
import { dataResolver } from './calcdata.js';
import { periodEnd, trackIncomePattern } from './finmonth.js';
import { storeCare } from './care.js';
import { applyCommitments, settleCommitments } from './commitments.js';
import { config } from './config.js';
import { trackConsents } from './connections.js';
import { checkBillCover } from './cover.js';
import { today, type Day } from './dates.js';
import { pool, tx, type Client } from './db.js';
import { refreshForecast } from './forecast.js';
import { checkGoals } from './goals.js';
import { warnInsurance } from './insurance.js';
import { warnInvestments } from './investments.js';
import { warnLoans } from './loans.js';
import { ensureMeasures } from './measures.js';
import { ensureDefaultRules, evaluateRules } from './nudges.js';
import { warnEndingPatterns } from './patterns.js';
import { askLoanFigures, warnMortgages } from './products.js';
import type { Cause, FreeToSpend } from './recompute-types.js';
import { enqueueDaily, startWorkers, type Job } from './queue.js';
import { refreshRecurring } from './recurring.js';
import { refreshIncoming } from './requestlinks.js';
import { batches, logged, noteValue, publish, step } from './runlog.js';
import { askBank, runScheduled, warnScheduled } from './scheduled.js';
import { ensureSetAsideExample, trackPayday } from './setaside.js';
import { refreshShares, remindShares } from './shares.js';
import { trackPrices, trackSubscriptions, trackWindfall } from './subscriptions.js';
import { detectLifeEvents } from './lifeevents.js';
import { nudgeRoomToInvest } from './investroom.js';
import { expireTransfers } from './transfers.js';
import { nudgeAllowances } from './allowances.js';
import { tagTrips } from './trips.js';
import { checkChallenges } from './challenges.js';

// ---- Refreshing all users ----
export type { Cause, FreeToSpend } from './recompute-types.js';

/** What the steps of one recompute share. */
export interface Run {
  c: Client;
  userId: string;
  today: Day;
  cause: Cause;
  /** A load of past transactions: no requests to the bank, no event nudges, no reminders. */
  historical: boolean;
  /** The day changed, or the app started: the once-a-day work runs. */
  daily: boolean;
  settings: { safety_buffer: number; missed_grace_days: number };
  changes: Awaited<ReturnType<typeof refreshRecurring>>;
  /** Scheduled payments to send to the bank once this run's transaction is committed. */
  toBank: string[];
  missed: Awaited<ReturnType<typeof refreshForecast>>;
  payday: Awaited<ReturnType<typeof trackPayday>> | null;
  graph: (Awaited<ReturnType<typeof evaluateGraph>> & { id: string }) | null;
  fts: FreeToSpend | null;
}

export interface Step {
  name: string;
  /** The run log group it is timed under; consecutive steps of one group are timed together. */
  report?: string;
  when?: (r: Run) => boolean;
  run: (r: Run) => Promise<unknown>;
}

const FIND = 'Find recurring patterns',
  ASK = 'Ask for scheduled payments',
  PREDICT = 'Predict payments and income';
const WORK_OUT = 'Work out free to spend',
  RULES = 'Check nudge rules';
const live = (r: Run) => !r.historical;
const dailyLive = (r: Run) => r.daily && !r.historical;

export const STEPS: Step[] = [
  {
    name: 'Recurring patterns',
    report: FIND,
    // Transactions from a feed only touch their own counterparties: those are looked at again. Anything
    // else that can change a pattern (the day, a setting, a correction, a load of history) looks at all.
    run: async (r) => {
      r.changes = await refreshRecurring(r.c, r.userId, r.today, {
        onlyNew: r.cause.type === 'transaction' && typeof r.cause.detail?.batch === 'number' && !r.historical,
      });
    },
  },
  // Scheduled payments due today are asked for once a day, before the outlook is built on them.
  {
    name: 'Scheduled payments due',
    report: ASK,
    when: dailyLive,
    run: async (r) => {
      r.toBank = await runScheduled(r.c, r.userId, r.today);
      await warnScheduled(r.c, r.userId, r.today);
    },
  },
  { name: 'Send them to the bank', when: dailyLive, run: async (r) => askBank(r.userId, r.toBank, recompute) },
  {
    name: 'Direct debits and orders that were paid',
    report: PREDICT,
    run: (r) => settleCommitments(r.c, r.userId, r.today),
  },
  {
    name: 'Outlook',
    report: PREDICT,
    run: async (r) => {
      r.missed = await refreshForecast(r.c, r.userId, r.today, r.settings.missed_grace_days);
    },
  },
  {
    name: 'Announced direct debits and orders',
    report: PREDICT,
    run: (r) => applyCommitments(r.c, r.userId, r.today, r.settings.missed_grace_days),
  },
  { name: 'Shares others pay back', report: PREDICT, run: (r) => refreshShares(r.c, r.userId, r.today, r.historical) },
  {
    name: 'Requests to you',
    report: PREDICT,
    run: (r) => refreshIncoming(r.c, r.userId, r.today, r.historical, recompute),
  },
  {
    name: 'Payday',
    when: live,
    run: async (r) => {
      r.payday = await trackPayday(r.c, r.userId, r.today);
    },
  },
  { name: 'Transfers without an answer', when: (r) => r.daily, run: (r) => expireTransfers(r.c, r.userId, r.today) },
  // Free to spend is the system calculation sys.free_to_spend: the same kind of graph the editor builds,
  // evaluated by the same engine. Its intermediate blocks are the build-up the app shows.
  { name: 'Free to spend', report: WORK_OUT, run: workOut },
  { name: 'Keep free to spend and say what changed', run: keep },
  // Before the rules: a rule can be about a tag, and a trip gives its payments one.
  { name: 'Trips', run: (r) => tagTrips(r.c, r.userId, r.today) },
  // Nudge rules run last, on the fresh numbers. A historical load never triggers event nudges.
  { name: 'Default rules', report: RULES, run: (r) => ensureDefaultRules(r.c, r.userId) },
  { name: 'Challenges', report: RULES, run: (r) => checkChallenges(r.c, r.userId, r.today, r.historical) },
  { name: 'Missed payments', report: RULES, when: (r) => r.missed.length > 0, run: missedRules },
  {
    name: 'Income received',
    report: RULES,
    when: (r) => !!r.payday,
    run: async (r) => {
      await ensureSetAsideExample(r.c, r.userId);
      await evaluateRules(r.c, r.userId, r.today, 'income_received', [r.payday!]);
    },
  },
  {
    name: 'Transaction received',
    report: RULES,
    when: (r) => r.cause.type === 'transaction' && !r.historical,
    run: (r) => evaluateRules(r.c, r.userId, r.today, 'transaction_received'),
  },
  { name: 'Income pattern', report: RULES, when: live, run: (r) => trackIncomePattern(r.c, r.userId, r.today) },
  { name: 'Price changes', report: RULES, when: live, run: (r) => trackPrices(r.c, r.userId, r.today) },
  {
    name: 'Trials and cancelled subscriptions',
    report: RULES,
    when: live,
    run: (r) => trackSubscriptions(r.c, r.userId, r.today),
  },
  { name: 'Windfalls', report: RULES, when: live, run: (r) => trackWindfall(r.c, r.userId, r.today) },
  { name: 'Life events', report: RULES, when: live, run: (r) => detectLifeEvents(r.c, r.userId, r.today) },
  { name: "Bills that don't fit", report: RULES, when: live, run: (r) => checkBillCover(r.c, r.userId, r.today) },
  { name: 'Measures', report: RULES, when: (r) => r.daily, run: (r) => ensureMeasures(r.c, r.userId) },
  {
    name: 'Scheduled rules',
    report: RULES,
    when: (r) => r.daily,
    run: (r) => evaluateRules(r.c, r.userId, r.today, 'schedule'),
  },
  { name: 'Goals', report: RULES, when: (r) => r.daily, run: (r) => checkGoals(r.c, r.userId, r.today) },
  {
    name: 'Permissions to read accounts',
    report: RULES,
    when: (r) => r.daily,
    run: (r) => trackConsents(r.c, r.userId, r.today),
  },
  { name: 'Mortgages', report: RULES, when: dailyLive, run: (r) => warnMortgages(r.c, r.userId, r.today) },
  { name: 'Room to invest', report: RULES, when: dailyLive, run: (r) => nudgeRoomToInvest(r.c, r.userId, r.today) },
  { name: 'Allowances', report: RULES, when: dailyLive, run: (r) => nudgeAllowances(r.c, r.userId, r.today) },
  { name: 'Shares not paid back', report: RULES, when: dailyLive, run: (r) => remindShares(r.c, r.userId, r.today) },
  {
    name: 'Patterns that end',
    report: RULES,
    when: (r) => r.cause.type === 'day_passed' && !r.historical,
    run: (r) => warnEndingPatterns(r.c, r.userId, r.today),
  },
  {
    name: 'Investments',
    report: RULES,
    when: (r) => r.cause.type === 'day_passed' && !r.historical,
    run: (r) => warnInvestments(r.c, r.userId, r.today),
  },
  {
    name: 'Insurance',
    report: RULES,
    when: (r) => r.cause.type === 'day_passed' && !r.historical,
    run: (r) => warnInsurance(r.c, r.userId, r.today),
  },
  {
    name: 'Loans',
    report: RULES,
    when: (r) => r.cause.type === 'day_passed' && !r.historical,
    run: async (r) => (await warnLoans(r.c, r.userId, r.today)) + (await askLoanFigures(r.c, r.userId, r.today)),
  },
];

export async function recompute(c: Client, userId: string, today: Day, cause: Cause): Promise<FreeToSpend> {
  // In the language of the user it is for, whoever started it: what the steps write (a nudge) is for that user.
  const lang = (await c.query(`SELECT language FROM app_user WHERE id = $1`, [userId])).rows[0]?.language;
  return inLanguage(isLanguage(lang) ? lang : 'en', () =>
    logged(c, userId, cause, () => runSteps(c, userId, today, cause)),
  );
}

/**
 * Brings every active user up to date, now and in this process. The running app queues the users
 * instead (see `startKeepingUp`), so a start or a new day never has to finish everyone first; this
 * is for the tests and for tools of a small installation. Users are independent,
 * so several are done at the same time, each in a transaction of its own. One user failing does
 * not stop the others; the round records how many failed.
 */
export async function refreshAll(cause: 'day_passed' | 'initial', onError: (e: unknown) => void) {
  const users = (await pool.query(`SELECT id FROM app_user WHERE status = 'active' ORDER BY created_at`)).rows;
  const concurrency = Math.max(1, Math.min(config.refreshConcurrency, users.length));
  const batch = (
    await pool.query(`INSERT INTO refresh_batch (cause, users, concurrency) VALUES ($1,$2,$3) RETURNING id`, [
      cause,
      users.length,
      concurrency,
    ])
  ).rows[0].id as number;
  const t = performance.now();
  let failed = 0;
  const queue = [...users];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (let u = queue.shift(); u; u = queue.shift()) {
        const id = u.id as string;
        try {
          await batches.run(batch, () => tx((c) => recompute(c, id, today(), { type: cause })));
        } catch (e) {
          failed++;
          onError(e);
        }
        // The score of the day, after the user is up to date; a failure here must not stop the round.
        try {
          await tx((c) => storeCare(c, id, today()));
        } catch (e) {
          onError(e);
        }
      }
    }),
  );
  await pool.query(`UPDATE refresh_batch SET duration_ms = $2, failed = $3 WHERE id = $1`, [
    batch,
    Math.round((performance.now() - t) * 10) / 10,
    failed,
  ]);
  await tidyUp();
}

/** The run log is for looking back a while, not for keeping. */
export async function tidyUp() {
  await pool.query(`DELETE FROM recompute_run WHERE started_at < now() - interval '30 days'`);
  await pool.query(`DELETE FROM refresh_batch WHERE started_at < now() - interval '30 days'`);
  await pool.query(`DELETE FROM care_score WHERE day < current_date - 400`);
}

/**
 * Keeps every user up to date while the app runs, without ever doing everyone at once:
 * - users behind on the once-a-day work are queued at start, and all of them when the day changes,
 *   each at a moment of their own within `dayRollSpreadMinutes`;
 * - workers do what is due in the queue: that work, and the users whose transactions came in.
 * Returns a function that stops the workers.
 */
export async function startKeepingUp(onError: (e: unknown) => void) {
  const concurrency = config.refreshConcurrency;
  await enqueueDaily('initial', today(), 0, concurrency);
  const stop = startWorkers(runJob, onError, { concurrency });
  let last = today();
  const timer = setInterval(() => {
    if (today() === last) return;
    last = today();
    enqueueDaily('day_passed', last, config.dayRollSpreadMinutes * 60_000, concurrency)
      .then(tidyUp)
      .catch(onError);
  }, 60_000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await stop();
  };
}

/** One user at a time: a recalculation from the queue never runs next to the once-a-day work of the same user. */
const lockUser = (c: Client, userId: string) =>
  c.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [userId]);

/**
 * Does the once-a-day work for a user who did not have it today, and keeps their score of the day.
 * Returns whether there was anything to do. It is asked for by the queue (each user at a moment of
 * their own after the day changed) and by a user's first request of the day, whichever comes first.
 */
export async function bringUpToDate(userId: string, batch: number | null = null): Promise<boolean> {
  const day = today();
  const work = () =>
    tx(async (c) => {
      await lockUser(c, userId);
      const u = (await c.query(`SELECT refreshed_on FROM app_user WHERE id = $1 AND status = 'active'`, [userId]))
        .rows[0];
      if (!u || u.refreshed_on === day) return false;
      await recompute(c, userId, day, { type: u.refreshed_on ? 'day_passed' : 'initial' });
      return true;
    });
  if (!(await (batch === null ? work() : batches.run(batch, work)))) return false;
  await tx((c) => storeCare(c, userId, day));
  return true;
}

/** What a worker does for a job from the queue. */
export async function runJob(job: Job) {
  if (job.kind === 'daily') {
    await bringUpToDate(job.userId, job.batch);
    return;
  }
  await tx(async (c) => {
    await lockUser(c, job.userId);
    await recompute(c, job.userId, today(), { type: 'transaction', detail: { batch: job.transactions, queued: true } });
  });
}

async function runSteps(c: Client, userId: string, today: Day, cause: Cause): Promise<FreeToSpend> {
  await c.query(`INSERT INTO budget_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [userId]);
  const settings = (
    await c.query(`SELECT safety_buffer, missed_grace_days FROM budget_settings WHERE user_id = $1`, [userId])
  ).rows[0];
  const r: Run = {
    c,
    userId,
    today,
    cause,
    settings,
    historical: !!cause.detail?.historical,
    daily: cause.type === 'day_passed' || cause.type === 'initial',
    changes: { detected: 0, ended: 0 } as Run['changes'],
    toBank: [],
    missed: [],
    payday: null,
    graph: null,
    fts: null,
  };
  for (let i = 0; i < STEPS.length;) {
    const report = STEPS[i].report;
    const group: Step[] = [];
    while (i < STEPS.length && STEPS[i].report === report) group.push(STEPS[i++]);
    const due = group.filter((s) => !s.when || s.when(r));
    if (!due.length) continue;
    const go = async () => {
      for (const s of due) await s.run(r);
    };
    if (report) await step(report, go);
    else await go();
  }
  // With the once-a-day work done for this day, the user is not queued or brought up to date for it again.
  // What was kept of calculations for the screens is from before this run: the data version says so.
  await c.query(
    `UPDATE app_user SET data_version = data_version + 1, refreshed_on = CASE WHEN $3 THEN $2::date ELSE refreshed_on END WHERE id = $1`,
    [userId, today, r.daily],
  );
  return r.fts!;
}

async function workOut(r: Run) {
  const row = (
    await r.c.query(
      `SELECT k.id, v.graph FROM calculation k JOIN calculation_version v ON v.calculation_id = k.id AND v.version = k.active_version WHERE k.ref = 'sys.free_to_spend'`,
    )
  ).rows[0];
  r.graph = { id: row.id, ...(await evaluateGraph(row.graph, dataResolver(r.c, r.userId, r.today))) };
}

/** Free to spend from the evaluated graph, stored as the latest result and, when it changed, in its history. */
async function keep(r: Run) {
  const { c, userId, today, historical, changes, missed } = r;
  const run = r.graph!;
  const n = (id: string) => (run.nodes[id]?.value?.value as number | null) ?? 0;
  if (!run.result.value) throw new Error(`sys.free_to_spend cannot be evaluated: ${run.result.error}`);
  const daysLeft = n('daysLeft');
  const fts: FreeToSpend = (r.fts = {
    amount: n('result'),
    perDay: Math.round(n('result') / daysLeft),
    periodEnd: await periodEnd(c, userId, today),
    daysLeft,
    breakdown: {
      balance: n('balance'),
      expectedIncome: n('expectedIncome'),
      expectedPayments: n('expectedPayments'),
      dayToDay: n('dayToDay'),
      dayToDayPerDay: n('dayToDayPerDay'),
      goals: n('goals'),
      bills: n('bills'),
      buffer: n('buffer'),
    },
  });

  // Free to spend is the system calculation sys.free_to_spend: its latest value sits in the generic
  // result table and its timeline in calculation_history, like any other calculation.
  const calc = run.id;
  const prevRow = (
    await c.query(`SELECT value FROM calculation_result WHERE user_id = $1 AND calculation_id = $2 AND version = 1`, [
      userId,
      calc,
    ])
  ).rows[0];
  const prev = prevRow ? { amount: prevRow.value.amount as number } : undefined;
  await c.query(
    `INSERT INTO calculation_result (user_id, calculation_id, version, value, data_version, valid_until)
     SELECT $1, $2, 1, $3, data_version, ($4::date + 1)::timestamptz FROM app_user WHERE id = $1
     ON CONFLICT (user_id, calculation_id, version, params_hash) DO UPDATE
       SET value = EXCLUDED.value, data_version = EXCLUDED.data_version, valid_until = EXCLUDED.valid_until, is_stale = false, computed_at = now()`,
    [userId, calc, JSON.stringify({ type: 'money', currency: 'EUR', ...fts }), today],
  );
  noteValue(prev?.amount ?? null, fts.amount);
  if (changes.detected) await publish(c, userId, 'recurring.series_detected', { count: changes.detected }, historical);
  if (changes.ended) await publish(c, userId, 'recurring.series_ended', { count: changes.ended }, historical);
  for (const m of missed)
    await publish(
      c,
      userId,
      'recurring.series_missed',
      { seriesId: m.seriesId, expectedDate: m.date, amount: m.amount },
      historical,
    );
  if (!prev || prev.amount !== fts.amount) {
    // The most specific cause wins: a missed payment or a new pattern explains more than "a day passed".
    const why: Cause = missed.length
      ? { type: 'forecast_missed', detail: { missed } }
      : changes.detected && r.cause.type !== 'initial'
        ? { type: 'recurring_detected', detail: changes }
        : r.cause;
    await c.query(
      `INSERT INTO calculation_history (user_id, calculation_id, previous_value, value, cause_type, cause_detail)
       SELECT $1, id, $2, $3, $4, $5 FROM calculation WHERE ref = 'sys.free_to_spend'`,
      [
        userId,
        prev ? JSON.stringify(prev.amount) : null,
        JSON.stringify(fts.amount),
        why.type,
        JSON.stringify(why.detail ?? {}),
      ],
    );
    await publish(
      c,
      userId,
      'free_to_spend.updated',
      {
        previous: prev?.amount ?? null,
        amount: fts.amount,
        perDay: fts.perDay,
        periodEnd: fts.periodEnd,
        currency: 'EUR',
        cause: why.type,
      },
      historical,
    );
  }
}

async function missedRules(r: Run) {
  const names = new Map(
    (
      await r.c.query(
        `SELECT s.id, coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'A payment') AS name FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id WHERE s.user_id = $1`,
        [r.userId],
      )
    ).rows.map((x) => [x.id, x.name]),
  );
  await evaluateRules(
    r.c,
    r.userId,
    r.today,
    'payment_missed',
    r.missed.map((m) => ({
      id: m.seriesId,
      name: names.get(m.seriesId) ?? 'A payment',
      amount: m.amount,
      date: m.date,
    })),
  );
}

/** Free to spend as it was last worked out and stored, with when; null before the first time. */
export async function storedFreeToSpend(
  c: Pick<Client, 'query'>,
  userId: string,
): Promise<(FreeToSpend & { computedAt: Date }) | null> {
  const r = await c.query(
    `SELECT r.value, r.computed_at FROM calculation_result r JOIN calculation c ON c.id = r.calculation_id
     WHERE r.user_id = $1 AND c.ref = 'sys.free_to_spend'`,
    [userId],
  );
  return r.rows[0] ? { ...r.rows[0].value, computedAt: r.rows[0].computed_at } : null;
}
