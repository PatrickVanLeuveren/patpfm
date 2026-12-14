/**
 * Room to invest, through the API: savings minus the goals minus three months of spending. When
 * that leaves at least €1,000, more comes in than goes out and there is no investment plan, the day's
 * refresh sends one nudge, and not again in the same half year.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000031';
const SAVINGS = 'NL91TEST0000000032';

interface Room {
  savings: number;
  buffer: number;
  room: number;
  monthlySpending: number;
  months: number;
  reasons: string[];
  ready: boolean;
}
interface Nudge {
  title: string;
  body: string;
  actions: { label: string; screen: string }[];
}

describe('room to invest', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  const day = async () => {
    const { refreshAll } = await import('../../src/recompute.js');
    await refreshAll('day_passed', (e) => {
      throw e;
    });
  };
  const invest = async (who: Client) =>
    ((await who.get('/api/nudges')).items as Nudge[]).filter((n) => /start investing/.test(n.title));

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    const d = t.src.dates;
    const thisMonth = d.monthStart(d.today());
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 150000 }, 201);
    await owner.ok('POST', '/api/accounts', { name: 'Savings', ref: SAVINGS, type: 'savings', balance: 2500000 }, 201);
    // Four full months: €3,000 salary in, €2,000 spent.
    const transactions = [1, 2, 3, 4].flatMap((k) => {
      const m = d.addMonths(thisMonth, -k);
      return [
        {
          externalId: `salary-${k}`,
          accountRef: CURRENT,
          bookingDate: d.addDays(m, 1),
          amount: 300000,
          description: 'SALARIS',
          counterpartyName: 'Werkgever BV',
        },
        {
          externalId: `rent-${k}`,
          accountRef: CURRENT,
          bookingDate: d.addDays(m, 2),
          amount: -150000,
          description: 'HUUR',
          counterpartyName: 'Woonstichting',
        },
        {
          externalId: `shop-${k}`,
          accountRef: CURRENT,
          bookingDate: d.addDays(m, 9),
          amount: -50000,
          description: 'SUPERMARKT',
          counterpartyName: 'Supermarkt',
        },
      ];
    });
    await owner.ok('POST', '/api/transactions/batch', { transactions });
    await day();
  });
  after(() => t?.close());

  test('the sums: savings minus a buffer of three months of spending', async () => {
    const r = (await owner.get('/api/investments/room')) as Room;
    assert.equal(r.savings, 2500000);
    assert.equal(r.months, 4);
    assert.equal(r.monthlySpending, 200000);
    assert.equal(r.buffer, 600000);
    assert.equal(r.room, 1900000);
    assert.deepEqual(r.reasons, []);
    assert.equal(r.ready, true);
  });

  test('there is room: one nudge that opens Investments, not again the next day', async () => {
    const [n, ...more] = await invest(owner);
    assert.ok(n, 'a nudge about investing');
    assert.equal(more.length, 0);
    assert.match(n.body, /€19,000 is left/);
    assert.deepEqual(n.actions, [{ label: 'See what it takes', screen: 'investments' }]);
    await day();
    assert.equal((await invest(owner)).length, 1);
  });

  test('without bank data it is not time yet, and no nudge comes', async () => {
    const r = (await other.get('/api/investments/room')) as Room;
    assert.equal(r.ready, false);
    assert.ok(r.reasons.includes('history'));
    assert.equal((await invest(other)).length, 0);
  });
});
