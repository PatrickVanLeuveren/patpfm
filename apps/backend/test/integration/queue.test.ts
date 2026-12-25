/**
 * Keeping up at volume, through the API: transactions are stored at once and their user is brought
 * up to date from a queue, once for a burst; pattern detection after a feed looks only at the
 * counterparties that got transactions and finds what a look at everything finds; the once-a-day
 * work is queued per user and done at a user's first request of the day when the queue was not
 * there yet; a calculation that reads too much data is not published; and a tile's outcome is kept
 * while nothing changed.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000088';

describe('keeping up from a queue', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let d: TestApp['src']['dates'];
  let queue: typeof import('../../src/queue.js');
  let recompute: typeof import('../../src/recompute.js');
  let ownerId: string;
  let n = 0;
  const tx = (bookingDate: string, amount: number, name: string) => ({
    externalId: `q-${++n}`,
    accountRef: CURRENT,
    bookingDate,
    amount,
    description: `SEPA ${name}`,
    counterpartyName: name,
  });
  const one = async (sql: string, args: unknown[] = []) => (await t.pool.query(sql, args)).rows[0];
  const runs = async (userId: string, cause: string) =>
    (await one(`SELECT count(*)::int AS n FROM recompute_run WHERE user_id = $1 AND cause_type = $2`, [userId, cause]))
      .n as number;
  const fail = (e: unknown) => assert.fail(String(e));
  const drain = () => queue.drain(recompute.runJob, fail);
  const patterns = async (userId: string) =>
    (
      await t.pool.query(
        `SELECT label, direction, cadence, amount_expected::float8 AS amount, next_expected::text AS next, occurrences, status,
                (SELECT count(*)::int FROM transaction x WHERE x.user_id = s.user_id AND x.recurring_series_id = s.id) AS linked
         FROM recurring_series s WHERE user_id = $1 ORDER BY label, direction`,
        [userId],
      )
    ).rows;

  before(async () => {
    // The queue as the running app uses it; the other tests bring a user up to date in the request.
    process.env.RECOMPUTE_DELAY_MS = '60000';
    t = await startApp();
    owner = await signIn(t);
    d = t.src.dates;
    queue = await import('../../src/queue.js');
    recompute = await import('../../src/recompute.js');
    ownerId = (await one(`SELECT id FROM app_user WHERE external_ref = 'owner'`)).id;
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 500000 }, 201);
  });
  after(() => t?.close());

  test('a feed stores the transactions and queues the user: one row for a burst, nothing worked out yet', async () => {
    const m = d.addMonths(d.monthStart(d.today()), -3);
    const first = await owner.ok('POST', '/api/transactions/batch', {
      transactions: [tx(m, -90000, 'WOONSTAD'), tx(d.addDays(m, 22), 250000, 'EMPLOYER BV')],
    });
    assert.equal(first.inserted, 2);
    assert.equal(first.pending, true);
    assert.equal(first.freeToSpend, 500000, 'as it was before them: the balance of the new account');
    const second = await owner.ok('POST', '/api/transactions/batch', {
      transactions: [tx(d.addDays(m, 5), -4200, 'SUPERMARKT PLEIN')],
    });
    assert.equal(second.pending, true);
    assert.equal((await owner.get('/api/transactions?limit=10')).items.length, 3, 'stored and readable at once');
    const q = (
      await t.pool.query(`SELECT kind, transactions, version FROM recompute_queue WHERE user_id = $1`, [ownerId])
    ).rows;
    assert.deepEqual(q, [{ kind: 'transaction', transactions: 3, version: 2 }]);
    assert.equal(await runs(ownerId, 'transaction'), 0);
    // Not due yet: a worker leaves it.
    assert.equal(await queue.workOne(recompute.runJob, fail), false);
  });

  test('the same transactions again queue nobody', async () => {
    const before = await one(`SELECT version FROM recompute_queue WHERE user_id = $1`, [ownerId]);
    const again = await owner.ok('POST', '/api/transactions/batch', {
      transactions: [{ ...tx(d.today(), -1, 'X'), externalId: 'q-1' }],
    });
    assert.equal(again.duplicates, 1);
    assert.equal(again.pending, false);
    assert.deepEqual(await one(`SELECT version FROM recompute_queue WHERE user_id = $1`, [ownerId]), before);
  });

  test('a worker brings the user up to date once for the burst, and the row is gone', async () => {
    assert.equal(await drain(), 1);
    assert.equal(await runs(ownerId, 'transaction'), 1);
    assert.equal((await one(`SELECT count(*)::int AS n FROM recompute_queue`)).n, 0);
    const stored = await one(
      `SELECT r.value FROM calculation_result r JOIN calculation k ON k.id = r.calculation_id WHERE r.user_id = $1 AND k.ref = 'sys.free_to_spend'`,
      [ownerId],
    );
    assert.equal(typeof stored.value.amount, 'number', 'free to spend is worked out and kept');
    const next = await owner.ok('POST', '/api/transactions/batch', {
      transactions: [tx(d.addDays(d.today(), -1), -1500, 'BAKKER')],
    });
    assert.equal(next.freeToSpend, stored.value.amount, 'until the worker comes: as it was');
    await drain();
  });

  test('transactions that come in while a worker is busy are not lost: the user stays queued', async () => {
    await owner.ok('POST', '/api/transactions/batch', { transactions: [tx(d.addDays(d.today(), -2), -900, 'KIOSK')] });
    let during: Promise<unknown> | undefined;
    await queue.workOne(
      async (job) => {
        during = owner.ok('POST', '/api/transactions/batch', {
          transactions: [tx(d.addDays(d.today(), -2), -800, 'KIOSK')],
        });
        await during;
        await recompute.runJob(job);
      },
      fail,
      true,
    );
    const q = await one(`SELECT claimed_at, failed FROM recompute_queue WHERE user_id = $1`, [ownerId]);
    assert.deepEqual(q, { claimed_at: null, failed: false });
    assert.equal(await drain(), 1);
  });

  test('a job that keeps failing waits longer, is given up after five attempts, and a new transaction tries again', async () => {
    await owner.ok('POST', '/api/transactions/batch', { transactions: [tx(d.addDays(d.today(), -3), -700, 'KIOSK')] });
    const errors: unknown[] = [];
    const broken = async () => {
      throw new Error('the database said no');
    };
    for (let i = 0; i < queue.MAX_ATTEMPTS; i++)
      assert.equal(await queue.workOne(broken, (e) => errors.push(e), true), true);
    assert.equal(errors.length, queue.MAX_ATTEMPTS);
    const q = await one(`SELECT failed, attempts, last_error, due_at > now() AS later FROM recompute_queue`);
    assert.deepEqual(q, { failed: true, attempts: 5, last_error: 'the database said no', later: true });
    assert.equal(await queue.workOne(recompute.runJob, fail, true), false, 'given up: no worker takes it');
    assert.deepEqual(await queue.queueState(), { waiting: 0, failed: 1, overdueSeconds: 0 });
    await owner.ok('POST', '/api/transactions/batch', { transactions: [tx(d.addDays(d.today(), -3), -600, 'KIOSK')] });
    assert.equal(await drain(), 1);
    assert.equal((await one(`SELECT count(*)::int AS n FROM recompute_queue`)).n, 0);
  });

  test('after a feed only the counterparties with new transactions are looked at and only the outlook items that changed are written, with the outcome of a full look', async () => {
    const { id, client: ann } = await addUser(t, owner, 'ann');
    const ref = 'NL91TEST0000000089';
    await ann.ok('POST', '/api/accounts', { name: 'Current', ref, type: 'current', balance: 300000 }, 201);
    const start = d.addMonths(d.monthStart(d.today()), -7);
    const at = (accountRef: string) => (x: ReturnType<typeof tx>) => ({ ...x, accountRef });
    // Month by month, as a feed brings them: rent, salary, a subscription that changes price, a
    // yearly insurance once, and groceries on irregular days.
    // The eighth is this month, as far as its days have passed: a rent that stayed away for weeks would count as stopped.
    for (let i = 0; i < 8; i++) {
      const m = d.addMonths(start, i);
      const month = [
        tx(m, -95000, 'WOONSTAD HUUR'),
        tx(d.addDays(m, 23), 280000, 'EMPLOYER BV'),
        tx(d.addDays(m, 9), i < 4 ? -1299 : -1499, 'STREAMMAX'),
        tx(d.addDays(m, 3 + (i % 3) * 4), -5100 - i * 130, 'SUPERMARKT PLEIN'),
        tx(d.addDays(m, 16 + (i % 2) * 5), -3900 + i * 70, 'SUPERMARKT PLEIN'),
        ...(i === 2 ? [tx(d.addDays(m, 12), -42000, 'VERZEKERAAR JAARPREMIE')] : []),
      ]
        .filter((x) => x.bookingDate <= d.today())
        .map(at(ref));
      if (!month.length) continue;
      await ann.ok('POST', '/api/transactions/batch', { transactions: month });
      await drain();
    }
    const last = await one(
      `SELECT stats FROM recompute_run WHERE user_id = $1 AND cause_type = 'transaction' ORDER BY id DESC LIMIT 1`,
      [id],
    );
    assert.ok(last.stats.groupsExamined <= 5, `only this month's counterparties: ${JSON.stringify(last.stats)}`);
    const incremental = await patterns(id);
    const has = (direction: string, amount: number) =>
      incremental.some(
        (p) => p.direction === direction && p.amount === amount && p.cadence === 'monthly' && p.status === 'active',
      );
    assert.ok(has('out', 95000), 'the rent');
    assert.ok(has('in', 280000), 'the salary');
    assert.ok(has('out', 1499), 'the subscription at its new price');
    assert.ok(
      // Seven months, and this month's when its day has passed.
      incremental.every((p) => (p.occurrences === 7 || p.occurrences === 8) && p.linked === p.occurrences),
      JSON.stringify(incremental),
    );
    // A change of a setting looks at everything again: nothing moves.
    await t.src.db.tx((c) => recompute.recompute(c, id, d.today(), { type: 'settings' }));
    const full = await one(
      `SELECT stats FROM recompute_run WHERE user_id = $1 AND cause_type = 'settings' ORDER BY id DESC LIMIT 1`,
      [id],
    );
    assert.ok(
      full.stats.transactionsRead > last.stats.transactionsRead &&
        full.stats.groupsExamined > last.stats.groupsExamined,
      `the full look reads the whole ledger: ${JSON.stringify([last.stats, full.stats])}`,
    );
    assert.deepEqual(await patterns(id), incremental);

    // The outlook: only what changed is written. Groceries move no pattern, so its items stay as they are.
    const outlook = async (withIds: boolean) =>
      (
        await t.pool.query(
          `SELECT ${withIds ? 'id,' : ''} recurring_series_id, expected_date::text AS date, amount_expected::float8 AS amount, status, certainty
           FROM forecast_item WHERE user_id = $1 AND source = 'recurring' ORDER BY recurring_series_id, expected_date`,
          [id],
        )
      ).rows;
    const lastStats = async () =>
      (
        await one(
          `SELECT stats FROM recompute_run WHERE user_id = $1 AND cause_type = 'transaction' ORDER BY id DESC LIMIT 1`,
          [id],
        )
      ).stats as Record<string, number>;
    const held = await outlook(true);
    assert.ok(held.length >= 6, 'the patterns are in the outlook');
    await ann.ok('POST', '/api/transactions/batch', {
      transactions: [at(ref)(tx(d.today(), -2350, 'SUPERMARKT PLEIN'))],
    });
    await drain();
    assert.equal((await lastStats()).predictionsChanged, 0);
    assert.deepEqual(await outlook(true), held, 'the same rows, not written again');
    // A payment of a pattern moves that pattern on: its items change, the others stay.
    const rent = incremental.find((p) => p.direction === 'out' && p.amount === 95000)!;
    await ann.ok('POST', '/api/transactions/batch', {
      transactions: [at(ref)(tx(rent.next, -95000, 'WOONSTAD HUUR'))],
    });
    await drain();
    const stats = await lastStats();
    assert.ok(
      stats.predictionsChanged > 0 && stats.predictionsChanged < stats.predictionsWritten,
      JSON.stringify(stats),
    );
    const after = await outlook(true);
    const keptIds = new Set(held.map((h) => h.id));
    assert.ok(after.filter((a) => keptIds.has(a.id)).length >= held.length - 4, 'the other patterns keep their rows');
    // It is what building it from nothing gives.
    const incrementalOutlook = await outlook(false);
    await t.pool.query(`DELETE FROM forecast_item WHERE user_id = $1 AND source = 'recurring'`, [id]);
    await t.src.db.tx((c) => recompute.recompute(c, id, d.today(), { type: 'settings' }));
    assert.deepEqual(await outlook(false), incrementalOutlook);
  });

  test('the once-a-day work is queued per user, spread over a while, and done once', async () => {
    const day = d.today();
    await t.pool.query(`UPDATE app_user SET refreshed_on = current_date - 1`);
    const round = await queue.enqueueDaily('day_passed', day, 3_600_000, 2);
    const users = (await one(`SELECT count(*)::int AS n FROM app_user WHERE status = 'active'`)).n;
    assert.equal(round?.users, users);
    const spread = await one(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE due_at > now())::int AS later, max(due_at) <= now() + interval '1 hour' AS within
       FROM recompute_queue WHERE kind = 'daily'`,
    );
    assert.deepEqual(spread, { n: users, later: users, within: true });
    assert.equal(await queue.workOne(recompute.runJob, fail), false, 'nobody is due yet');
    assert.equal(await drain(), users);
    assert.deepEqual(
      (await t.pool.query(`SELECT DISTINCT refreshed_on::text AS on FROM app_user WHERE status = 'active'`)).rows,
      [{ on: day }],
    );
    const batch = await one(`SELECT users, failed, duration_ms IS NOT NULL AS done FROM refresh_batch WHERE id = $1`, [
      round!.batch,
    ]);
    assert.deepEqual(batch, { users, failed: 0, done: true });
    assert.equal((await one(`SELECT count(*)::int AS n FROM care_score WHERE day = $1`, [day])).n, users);
    // Everyone had their day: a second round queues nobody, and doing it again does nothing.
    assert.equal(await queue.enqueueDaily('day_passed', day, 0, 2), null);
    assert.equal(await recompute.bringUpToDate(ownerId), false);
  });

  test("a user's first request of a new day brings them up to date, before the queue gets to them", async () => {
    await t.pool.query(`UPDATE app_user SET refreshed_on = current_date - 1 WHERE id = $1`, [ownerId]);
    await queue.enqueueDaily('day_passed', d.today(), 3_600_000, 2);
    const before = await runs(ownerId, 'day_passed');
    // Several requests at once, as a screen sends them: the work is done once.
    await Promise.all([owner.get('/api/accounts'), owner.get('/api/accounts'), owner.get('/api/accounts')]);
    assert.equal(await runs(ownerId, 'day_passed'), before + 1);
    assert.equal((await one(`SELECT refreshed_on::text AS on FROM app_user WHERE id = $1`, [ownerId])).on, d.today());
    // The queue still has their turn; it finds nothing left to do.
    assert.equal(await drain(), 1);
    assert.equal(await runs(ownerId, 'day_passed'), before + 1);
  });

  test('a calculation that reads data in too many places is not published', async () => {
    const blocks = (count: number) => ({
      nodes: Array.from({ length: count }, (_, i) => ({ id: `b${i}`, type: 'day_to_day', x: i, y: 0, params: {} })),
      edges: [],
      output: 'b0',
    });
    const r = await owner.call('POST', '/api/calculations', { name: 'Too much', graph: blocks(41) });
    assert.equal(r.statusCode, 400, r.body);
    assert.match(r.json().error, /reads data in 41 places.*40 is the most/);
    const { id } = await owner.ok('POST', '/api/calculations', { name: 'Just enough', graph: blocks(20) }, 201);
    // Counting the calculations it uses: 20 of its own and 2 × 20 through the other.
    const nested = {
      nodes: [
        ...blocks(20).nodes,
        { id: 'c1', type: 'calculation', x: 0, y: 1, params: { calculation: id } },
        { id: 'c2', type: 'calculation', x: 1, y: 1, params: { calculation: id } },
      ],
      edges: [],
      output: 'c1',
    };
    const n2 = await owner.call('POST', '/api/calculations', { name: 'Through another', graph: nested });
    assert.equal(n2.statusCode, 400, n2.body);
    assert.match(n2.json().error, /reads data in 60 places/);
  });

  test("a tile's outcome is kept while nothing changed, and worked out again after a change", async () => {
    const { id } = await owner.ok(
      'POST',
      '/api/calculations',
      {
        name: 'Balance',
        graph: { nodes: [{ id: 'b', type: 'balance', x: 0, y: 0, params: {} }], edges: [], output: 'b' },
      },
      201,
    );
    await owner.ok(
      'POST',
      '/api/custom-widgets',
      { calculationId: id, screen: 'home', title: 'On my accounts', visual: 'number', fields: { value: 'result' } },
      201,
    );
    type Tile = { custom?: boolean; title: string; data: { value: { value: number } } };
    const tile = async () =>
      ((await owner.get('/api/widgets?screen=home')) as Tile[]).find((w) => w.custom && w.title === 'On my accounts')!;
    const kept = () =>
      one(`SELECT computed_at, data_version FROM calculation_result WHERE user_id = $1 AND calculation_id = $2`, [
        ownerId,
        id,
      ]);
    const first = await tile();
    const a = await kept();
    assert.equal((await tile()).data.value.value, first.data.value.value);
    assert.deepEqual(await kept(), a, 'the second time it is read back');
    await owner.ok('POST', '/api/transactions/batch', { transactions: [tx(d.today(), -2500, 'KIOSK')] });
    assert.equal((await tile()).data.value.value, first.data.value.value - 2500, 'the new balance at once');
    await drain();
    assert.equal((await tile()).data.value.value, first.data.value.value - 2500);
    assert.ok((await kept()).data_version > a.data_version);
  });
});
