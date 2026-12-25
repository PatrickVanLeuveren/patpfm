/**
 * From import to screen: transactions arrive through the batch endpoint, land in the ledger and the
 * totals per day and month, and the recalculation turns them into patterns, an outlook and free to
 * spend. Everything through the HTTP API, against PostgreSQL.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000001';
const SAVINGS = 'NL91TEST0000000002';

describe('import, totals and recalculation', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let today: string;
  let d: TestApp['src']['dates'];
  const items: Record<string, unknown>[] = [];
  /** Six whole months before this one: salary, rent, a subscription, groceries and a transfer to savings. */
  const months: string[] = [];

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    d = t.src.dates;
    today = d.today();
    for (let i = 6; i >= 1; i--) months.push(d.addMonths(d.monthStart(today), -i));
    let n = 0;
    const add = (
      accountRef: string,
      bookingDate: string,
      amount: number,
      description: string,
      counterpartyName: string | null,
      counterpartyAccount: string | null = null,
    ) =>
      items.push({
        externalId: `t-${++n}`,
        accountRef,
        bookingDate,
        amount,
        description,
        counterpartyName,
        counterpartyAccount,
      });
    for (const m of months) {
      add(CURRENT, d.addDays(m, 23), 300000, `SALARIS ${m.slice(0, 7)} EMPLOYER BV`, 'EMPLOYER BV');
      add(CURRENT, m, -100000, 'SEPA INCASSO WOONSTAD HUUR KLANT 44812', 'WOONSTAD');
      add(CURRENT, d.addDays(m, 11), -1199, 'SEPA INCASSO STREAMMAX ABO', 'STREAMMAX');
      add(CURRENT, d.addDays(m, 4), -4510, 'BEA NR:44812 SUPERMARKT PLEIN PAS012', 'SUPERMARKT PLEIN');
      add(CURRENT, d.addDays(m, 14), -6230, 'BEA NR:44813 SUPERMARKT PLEIN PAS012', 'SUPERMARKT PLEIN');
      add(CURRENT, d.addDays(m, 25), -20000, 'OVERBOEKING SPAARREKENING', 'EIGEN REKENING', SAVINGS);
      add(SAVINGS, d.addDays(m, 25), 20000, 'OVERBOEKING VAN BETAALREKENING', 'EIGEN REKENING', CURRENT);
    }
    // This month's rent, once its day has passed: a rent that stayed away for weeks would count as stopped.
    add(CURRENT, d.monthStart(today), -100000, 'SEPA INCASSO WOONSTAD HUUR KLANT 44812', 'WOONSTAD');
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current' }, 201);
    await owner.ok('POST', '/api/accounts', { name: 'Savings', ref: SAVINGS, type: 'savings' }, 201);
  });
  after(() => t?.close());

  const sum = (ref: string) => items.filter((i) => i.accountRef === ref).reduce((s, i) => s + (i.amount as number), 0);
  const balances = async () =>
    Object.fromEntries(
      ((await owner.get('/api/accounts')) as { ref: string; balance: number }[]).map((a) => [a.ref, a.balance]),
    );
  /** Spending of one whole month in Insights, per category name. */
  const spending = async (m: string, direction = 'out') => {
    const r = await owner.get(
      `/api/insights?from=${m}&to=${d.addDays(d.addMonths(m, 1), -1)}&direction=${direction}&parent=`,
    );
    return {
      total: r.total as number,
      byName: Object.fromEntries((r.categories as { name: string; amount: number }[]).map((c) => [c.name, c.amount])),
    };
  };
  /** The totals per day and per month must always be the sum of the booked transactions they stand for. */
  const totalsMatchLedger = async () => {
    const { rows } = await t.pool.query(
      `SELECT (SELECT coalesce(sum(abs(amount) - shared_out), 0)::bigint FROM transaction WHERE status = 'booked' AND NOT is_internal_transfer) AS ledger,
              (SELECT coalesce(sum(amount_sum), 0)::bigint FROM spend_daily) AS daily, (SELECT coalesce(sum(amount_sum), 0)::bigint FROM spend_monthly) AS monthly,
              (SELECT count(*)::int FROM transaction WHERE status = 'booked' AND NOT is_internal_transfer) AS n,
              (SELECT coalesce(sum(txn_count), 0)::int FROM spend_daily) AS "nDaily"`,
    );
    const r = rows[0];
    assert.equal(r.daily, r.ledger, 'spend_daily against the ledger');
    assert.equal(r.monthly, r.ledger, 'spend_monthly against the ledger');
    assert.equal(r.nDaily, r.n, 'number of transactions in spend_daily');
  };

  test('a batch is stored once: a repeat counts as duplicates and changes nothing', async () => {
    const first = await owner.ok('POST', '/api/transactions/batch', { source: 'test', transactions: items });
    assert.equal(first.received, items.length);
    assert.equal(first.inserted, items.length);
    assert.equal(first.duplicates, 0);
    assert.equal(first.unknownAccount, 0);
    assert.equal(typeof first.freeToSpend, 'number');
    assert.deepEqual(await balances(), { [CURRENT]: sum(CURRENT), [SAVINGS]: sum(SAVINGS) });
    const before = await spending(months[3]);

    const again = await owner.ok('POST', '/api/transactions/batch', { source: 'test', transactions: items });
    assert.equal(again.inserted, 0);
    assert.equal(again.duplicates, items.length);
    assert.deepEqual(await balances(), { [CURRENT]: sum(CURRENT), [SAVINGS]: sum(SAVINGS) });
    assert.deepEqual(await spending(months[3]), before);
    await totalsMatchLedger();
  });

  test('a record without the required fields is refused, with what it needs', async () => {
    const r = await owner.call('POST', '/api/transactions/batch', {
      transactions: [items[0], { ...items[1], amount: 12.5 }],
    });
    assert.equal(r.statusCode, 400);
    assert.equal(r.json().error, 'Every transaction needs an amount in whole cents');
    assert.equal(r.json().field, 'transactions');
  });

  test('Insights: spending and income of a month, without the transfers between own accounts', async () => {
    const out = await spending(months[2]);
    assert.equal(out.total, 100000 + 1199 + 4510 + 6230);
    assert.equal(out.byName.Living, 100000 + 4510 + 6230);
    assert.equal(out.byName.Leisure, 1199);
    assert.equal(out.byName.Transfers, undefined);
    const income = await spending(months[2], 'in');
    assert.equal(income.total, 300000);
  });

  test('a new category moves the amount in the totals, and the month total stays', async () => {
    const m = months[2];
    const list = await owner.get(`/api/transactions?from=${m}&to=${d.addDays(m, 6)}&q=SUPERMARKT`);
    assert.equal(list.total, 1);
    const groceries = list.items[0];
    const clothing = ((await owner.get('/api/categories')) as { id: string; path: string }[]).find(
      (c) => c.path === 'shopping.clothing',
    )!;
    const before = await spending(m);
    await owner.ok('PATCH', `/api/transactions/${groceries.id}`, { categoryId: clothing.id });
    const now = await spending(m);
    assert.equal(now.total, before.total);
    assert.equal(now.byName.Living, before.byName.Living - 4510);
    assert.equal(now.byName.Shopping, 4510);
    const detail = await owner.get(`/api/transactions/${groceries.id}`);
    assert.equal(detail.categorySource, 'user');
    await totalsMatchLedger();
  });

  test('the recalculation finds the monthly patterns and puts the next ones in the outlook', async () => {
    const patterns = (await owner.get('/api/recurring')) as {
      id: string;
      name: string;
      cadence: string;
      status: string;
      amount: number;
      direction: string;
    }[];
    const rent = patterns.find((p) => p.direction === 'out' && p.amount === 100000);
    assert.ok(rent, `rent among ${JSON.stringify(patterns.map((p) => [p.name, p.amount]))}`);
    assert.equal(rent.cadence, 'monthly');
    assert.equal(rent.status, 'active');
    const salary = patterns.find((p) => p.direction === 'in' && p.amount === 300000);
    assert.equal(salary?.cadence, 'monthly');
    const streaming = patterns.find((p) => p.name === 'StreamMax');
    assert.equal(streaming?.amount, 1199);

    const outlook = await owner.get('/api/outlook?days=60');
    const next = (outlook.items as { seriesId: string; amount: number; date: string }[]).filter(
      (i) => i.seriesId === rent.id,
    );
    assert.ok(next.length >= 1, 'the next rent is expected');
    assert.equal(next[0].amount, -100000);
    assert.ok(next[0].date >= today);
    assert.equal(outlook.balance, sum(CURRENT), 'the outlook starts from the balance of the accounts in free to spend');

    const prediction = await owner.get(`/api/recurring/${rent.id}/prediction`);
    // The six months and this month's.
    assert.equal(prediction.transactions.length, months.length + 1);
  });

  test('Home: free to spend is worked out and kept with its history', async () => {
    const home = await owner.get('/api/home');
    assert.equal(home.freeToSpend.type, 'money');
    assert.equal(home.freeToSpend.breakdown.balance, sum(CURRENT));
    assert.ok(home.history.length >= 1);
    const accounts = (home.accounts as { ref: string }[]).map((a) => a.ref).sort();
    assert.deepEqual(accounts, [CURRENT, SAVINGS]);
  });

  test('a reservation counts in the balance, and in the totals only once it is booked, with its final amount', async () => {
    const pending = {
      externalId: 'card-1',
      accountRef: CURRENT,
      bookingDate: today,
      amount: -2500,
      description: 'BEA NR:1 SUPERMARKT PLEIN PAS012',
      counterpartyName: 'SUPERMARKT PLEIN',
      status: 'pending',
    };
    const thisMonth = d.monthStart(today);
    const before = await spending(thisMonth);
    const r1 = await owner.ok('POST', '/api/transactions/batch', { source: 'test', transactions: [pending] });
    assert.equal(r1.inserted, 1);
    assert.equal((await balances())[CURRENT], sum(CURRENT) - 2500);
    assert.deepEqual(await spending(thisMonth), before);

    const r2 = await owner.ok('POST', '/api/transactions/batch', {
      source: 'test',
      transactions: [{ ...pending, amount: -2750, status: 'booked' }],
    });
    assert.equal(r2.booked, 1);
    assert.equal((await balances())[CURRENT], sum(CURRENT) - 2750);
    assert.equal((await spending(thisMonth)).total, before.total + 2750);

    const r3 = await owner.ok('POST', '/api/transactions/batch', {
      source: 'test',
      transactions: [{ ...pending, amount: -9999, status: 'booked' }],
    });
    assert.equal(r3.duplicates, 1, 'a booking is final');
    assert.equal((await balances())[CURRENT], sum(CURRENT) - 2750);
    await totalsMatchLedger();
  });
});
