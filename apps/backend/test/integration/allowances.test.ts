/**
 * The allowances check through the API: someone who pays rent and a health insurance on a low
 * income and gets no allowance is told so on Home and with one nudge per allowance per year; an
 * allowance that comes in shows as received; an answer is kept for the year and stops the nudge.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { AllowanceCheck } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000077';
const THEIRS = 'NL91TEST0000000078';

interface Nudge {
  title: string;
  body: string;
  actions: { label: string; screen: string; item?: string }[];
}

describe('allowances check', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let d: TestApp['src']['dates'];
  const day = async () => {
    const { refreshAll } = await import('../../src/recompute.js');
    await refreshAll('day_passed', (e) => {
      throw e;
    });
  };
  const check = async (who: Client) => (await who.get('/api/allowances')) as AllowanceCheck;
  const of = (c: AllowanceCheck, kind: string) => c.items.find((i) => i.kind === kind)!;
  const nudged = async (who: Client) =>
    ((await who.get('/api/nudges')).items as Nudge[]).filter((n) => /^You may be missing out on/.test(n.title));
  /** Six full months of a salary, rent and a health insurance, and what else is passed in. */
  const history = (ref: string, salary: number, extra: [string, number, number, string, string][] = []) => {
    const thisMonth = d.monthStart(d.today());
    return Array.from({ length: 6 }, (_, i) => i + 1).flatMap((k) => {
      const m = d.addMonths(thisMonth, -k);
      const tx = (id: string, n: number, amount: number, description: string, counterpartyName: string) => ({
        externalId: `${ref}-${id}-${k}`,
        accountRef: ref,
        bookingDate: d.addDays(m, n),
        amount,
        description,
        counterpartyName,
      });
      return [
        tx('salary', 24, salary, 'SALARIS TECHNIEK NOORD', 'Techniek Noord BV'),
        tx('rent', 0, -75000, 'WOONSTAD HUUR', 'Woonstad Housing'),
        tx('care', 1, -15500, 'ZORGZEKER PREMIE', 'Zorgzeker'),
        ...extra.map((e) => tx(...e)),
      ];
    });
  };

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    d = t.src.dates;
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 120000 }, 201);
    await other.ok('POST', '/api/accounts', { name: 'Current', ref: THEIRS, type: 'current', balance: 150000 }, 201);
    await owner.ok('POST', '/api/transactions/batch', { transactions: history(CURRENT, 190000) });
    // The other user earns the same and gets care allowance; rent allowance does not come in.
    await other.ok('POST', '/api/transactions/batch', {
      transactions: history(THEIRS, 190000, [
        ['zt', 19, 12300, 'BELASTINGDIENST TOESLAGEN ZORGTOESLAG', 'Belastingdienst Toeslagen'],
      ]),
    });
  });
  after(() => t?.close());

  test('rent and a health insurance on a low income without allowances: both are possible', async () => {
    const c = await check(owner);
    assert.equal(c.incomePerYear, 190000 * 12);
    // What was on the account, and six months of salary minus rent and premium.
    assert.equal(c.assets, 120000 + 6 * (190000 - 75000 - 15500));
    assert.equal(c.partner, false);
    assert.equal(of(c, 'care').status, 'possible');
    assert.equal(of(c, 'rent').status, 'possible');
    assert.match(of(c, 'rent').why, /€750 rent/);
    assert.equal(of(c, 'childcare').status, 'not_applicable');
    assert.equal(c.open, 2);
  });

  test('an allowance that comes in is received, and is not counted as income', async () => {
    const c = await check(other);
    assert.equal(of(c, 'care').status, 'received');
    assert.equal(of(c, 'care').receivedPerMonth, 12300);
    assert.equal(c.incomePerYear, 190000 * 12);
    assert.equal(of(c, 'rent').status, 'possible');
    assert.equal(c.open, 1);
  });

  test('one nudge per allowance per year, opening Home', async () => {
    await day();
    await day();
    const mine = await nudged(owner);
    assert.deepEqual(mine.map((n) => n.title).sort(), [
      'You may be missing out on care allowance 💶',
      'You may be missing out on rent allowance 💶',
    ]);
    assert.match(mine[0].body, /test calculation of the Tax Office/);
    assert.deepEqual(mine[0].actions[0], { label: 'See the check', screen: 'home' });
    assert.deepEqual(
      (await nudged(other)).map((n) => n.title),
      ['You may be missing out on rent allowance 💶'],
    );
  });

  test('an answer is kept for the year, per user, and can be taken back', async () => {
    await owner.ok('POST', '/api/allowances/answer', { kind: 'rent', answer: 'not_for_me' });
    await owner.ok('POST', '/api/allowances/answer', { kind: 'care', answer: 'applied' });
    let c = await check(owner);
    assert.equal(of(c, 'rent').answer, 'not_for_me');
    assert.equal(of(c, 'rent').status, 'possible');
    assert.equal(c.open, 0);
    assert.equal(of(await check(other), 'rent').answer, null);
    await owner.ok('POST', '/api/allowances/answer', { kind: 'care', answer: null });
    c = await check(owner);
    assert.equal(of(c, 'care').answer, null);
    assert.equal(c.open, 1);
    await owner.ok('POST', '/api/allowances/answer', { kind: 'holiday', answer: 'applied' }, 400);
  });

  test('rent that says it is a room is worth checking, not possible', async () => {
    const room = (await addUser(t, owner, 'kim')).client;
    const ref = 'NL91TEST0000000079';
    await room.ok('POST', '/api/accounts', { name: 'Current', ref, type: 'current', balance: 50000 }, 201);
    await room.ok('POST', '/api/transactions/batch', {
      transactions: history(ref, 120000).map((x) =>
        x.amount === -75000 ? { ...x, amount: -56500, description: 'STUDENTSTAD KAMERS HUUR KAMER 14B' } : x,
      ),
    });
    const c = await check(room);
    assert.equal(of(c, 'rent').status, 'check');
    assert.match(of(c, 'rent').why, /room/);
    assert.equal(of(c, 'care').status, 'possible');
  });

  test('student finance that stopped: stop the travel product, with one nudge', async () => {
    const student = (await addUser(t, owner, 'sam')).client;
    const ref = 'NL91TEST0000000080';
    await student.ok('POST', '/api/accounts', { name: 'Current', ref, type: 'current', balance: 40000 }, 201);
    // Student finance on the 24th of the months five to two months back, then nothing; public transport all along.
    const thisMonth = d.monthStart(d.today());
    const tx = (id: string, bookingDate: string, amount: number, description: string, counterpartyName: string) => ({
      externalId: `sam-${id}`,
      accountRef: ref,
      bookingDate,
      amount,
      description,
      counterpartyName,
    });
    await student.ok('POST', '/api/transactions/batch', {
      transactions: [5, 4, 3, 2].map((k) =>
        tx(`duo-${k}`, d.addDays(d.addMonths(thisMonth, -k), 23), 47500, 'DUO STUDIEFINANCIERING', 'DUO Hoofdrekening'),
      ),
    });
    let c = await check(student);
    const travel = of(c, 'student_travel');
    assert.equal(travel.status, 'possible');
    assert.equal(travel.label, 'Stop it in time');
    assert.equal(travel.doneLabel, 'I stopped it');
    assert.match(travel.why, /does not stop by itself/);
    await day();
    await day();
    const stop = ((await student.get('/api/nudges')).items as Nudge[]).filter((n) => /^Stopped studying/.test(n.title));
    assert.equal(stop.length, 1);
    assert.deepEqual(stop[0].actions[0], { label: 'See what to do', screen: 'home' });
    // The owner has no student finance: the line is not for them, and no nudge.
    assert.equal(of(await check(owner), 'student_travel').status, 'not_applicable');
    await student.ok('POST', '/api/allowances/answer', { kind: 'student_travel', answer: 'applied' });
    c = await check(student);
    assert.equal(of(c, 'student_travel').answer, 'applied');
  });

  test('the tax return shows from 1 March until 1 May, for someone with salary last year', async () => {
    const today = d.today();
    const year = today.slice(0, 4);
    const tax = of(await check(owner), 'tax_return');
    assert.equal(tax.name, `Tax return ${Number(year) - 1}`);
    const open = today >= `${year}-03-01` && today <= `${year}-04-30`;
    // The owner's salary only runs over the last six months: whether that reaches last year depends on the day.
    if (!open) assert.equal(tax.status, 'not_applicable');
    else assert.ok(['possible', 'check', 'not_applicable'].includes(tax.status));
  });

  test('the tax return on a day in March and in late April: one nudge when it opens, one before it closes', async () => {
    // The daily step with a day of its own: salary booked in the year before, then the step in March and April.
    const { nudgeAllowances } = await import('../../src/allowances.js');
    const { id, client: worker } = await addUser(t, owner, 'bobbie');
    const ref = 'NL91TEST0000000081';
    await worker.ok('POST', '/api/accounts', { name: 'Current', ref, type: 'current', balance: 40000 }, 201);
    const last = Number(d.today().slice(0, 4)) - 1;
    await worker.ok('POST', '/api/transactions/batch', {
      transactions: [3, 4, 5].map((m) => ({
        externalId: `bo-${m}`,
        accountRef: ref,
        bookingDate: `${last}-0${m}-24`,
        amount: 90000,
        description: 'SALARIS GRAND CAFE DE BRUG',
        counterpartyName: 'Grand Cafe De Brug',
      })),
    });
    const year = last + 1;
    const run = (day: string) => t.src.db.tx((c) => nudgeAllowances(c, id, day));
    await run(`${year}-02-27`);
    await run(`${year}-03-02`);
    await run(`${year}-03-20`);
    const titles = async () =>
      ((await worker.get('/api/nudges')).items as Nudge[])
        .filter((n) => /^Tax return/.test(n.title))
        .map((n) => n.title);
    assert.deepEqual(await titles(), [`Tax return ${last}: you can file it now, until 1 May`]);
    await run(`${year}-04-18`);
    await run(`${year}-04-25`);
    assert.deepEqual((await titles()).sort(), [
      `Tax return ${last}: two weeks left, until 1 May`,
      `Tax return ${last}: you can file it now, until 1 May`,
    ]);
  });

  test('living together: the limits for two', async () => {
    await owner.ok('POST', '/api/life-events', { kind: 'living_together', on: d.addDays(d.today(), -30) }, 201);
    const c = await check(owner);
    assert.equal(c.partner, true);
    assert.equal(of(c, 'care').maxPerMonth, 24600);
  });
});
