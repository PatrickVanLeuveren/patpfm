import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { moneyDays, projectBalance } from '../src/projection.js';
import { byYear, extraEffect, HomeError, loanToValue, readHome, schedule } from '../src/mortgagebook.js';
import { breakRate, comparePeriod, exampleRate } from '../src/ratebreak.js';
import { FundsError, holdingsOn, moneyWeighted, priceOn, readFunds, shares, valueHistory } from '../src/portfolio.js';
import {
  FREE_TO_SPEND_GRAPH,
  evaluateGraph,
  referencedCalculations,
  validateGraph,
  type Graph,
  type SourceResolver,
  type Value,
} from '../src/calc.js';
import { CATALOG } from '../src/calc.js';
import { addDays, addMonths, dayIn, diffDays, today } from '../src/dates.js';
import { cleanDescriptor } from '../src/enrich.js';
import { dayToDayFromMonths, projectSeries, untilEnd } from '../src/forecast.js';
import { readDetails } from '../src/patterns.js';
import { fullMonths, periodGap, periodRange } from '../src/calcdata.js';
import { cleanTags } from '../src/plans.js';
import {
  EVENTS,
  EVENT_ACTIONS,
  FILLED_EVENTS,
  OFFER_SCREENS,
  WIDGET_ACTIONS,
  actionsFor,
  cleanActions,
  conditionGraph,
  normaliseCondition,
  offerProblem,
  offered,
  readOffer,
  storeOffer,
  render,
  scheduleDue,
  shouldFire,
  validateRule,
} from '../src/nudges.js';
import { dayPattern, detectSeries } from '../src/recurring.js';
import { logged, noteRule, noteValue, stat, step } from '../src/runlog.js';
import { isAdminPath } from '../src/reporting.js';
import { roundUp } from '../src/calc.js';
import { shortfallFixes } from '../src/measures.js';
import { budgetState } from '../src/budgets.js';
import { together } from '../src/sharedview.js';
import { howToCancel, isWindfall, paidAfter, priceChange } from '../src/subscriptions.js';
import { generateDemoTransactions } from '../src/seed.js';
import { nextStatus } from '../src/transfers.js';
import { MEASURES } from '../src/measures.js';
import { checkAgainst, cleanWidget } from '../src/customwidgets.js';
import { evaluateGraph as evalG, validateGraph as validG } from '../src/calc.js';
import {
  bankHolidays,
  buildMonths,
  easter,
  incomePattern,
  isBankingDay,
  nextBankingDay,
  periodStarts,
  previousBankingDay,
} from '../src/finmonth.js';
import { chosenCategories, financialRange } from '../src/calcdata.js';
import { PREFERENCES, checkPreference, preferenceByKey, showPreference } from '../src/preferences.js';
import { pickMoments } from '../src/moments.js';

const monthly = (n: number, amount: (i: number) => number, start = '2026-01-05') =>
  Array.from({ length: n }, (_, i) => ({ id: String(i), date: addMonths(start, i), amount: amount(i) }));

test('descriptor cleaning removes terminal noise', () => {
  assert.equal(cleanDescriptor('BEA NR:44812 09.12 Supermarkt Plein PAS012'), 'SUPERMARKT PLEIN');
});

test('addMonths clamps to month end', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
});

test('monthly payments are detected with next date and amount', () => {
  const s = detectSeries(
    monthly(6, () => -2995),
    '2026-06-10',
  )!;
  assert.equal(s.cadence, 'monthly');
  assert.equal(s.status, 'active');
  assert.equal(s.nextExpected, '2026-07-05');
  assert.equal(s.amountExpected, 2995);
});

test('a price increase moves the expected amount', () => {
  const s = detectSeries(
    monthly(8, (i) => (i < 5 ? -1199 : -1399)),
    '2026-08-10',
  )!;
  assert.equal(s.amountExpected, 1399);
});

test('irregular shopping is not a series', () => {
  const dates = ['2026-01-03', '2026-01-07', '2026-01-20', '2026-02-02', '2026-02-04', '2026-03-15'];
  assert.equal(
    detectSeries(
      dates.map((date, i) => ({ id: String(i), date, amount: -4000 - i * 500 })),
      '2026-03-20',
    ),
    null,
  );
});

test('a series without payments for one and a half cycle has ended', () => {
  assert.equal(
    detectSeries(
      monthly(6, () => -299),
      '2026-09-01',
    )!.status,
    'ended',
  );
});

test('two varying yearly payments stay a candidate', () => {
  const s = detectSeries(
    [
      { id: 'a', date: '2025-07-08', amount: -95000 },
      { id: 'b', date: '2026-07-08', amount: -125000 },
    ],
    '2026-12-01',
  )!;
  assert.equal(s.status, 'candidate');
});

test('two monthly payments of a fixed cost or a salary are a pattern, seen twice', () => {
  const two = [
    { id: 'a', date: '2026-10-01', amount: -95000 },
    { id: 'b', date: '2026-11-01', amount: -95000 },
  ];
  // Not a fixed cost: two payments are not enough.
  assert.equal(detectSeries(two, '2026-11-20'), null);
  const s = detectSeries(two, '2026-11-20', { twoAreEnough: true })!;
  assert.equal(s.cadence, 'monthly');
  assert.equal(s.status, 'active');
  assert.equal(s.seenTwice, true);
  assert.equal(s.nextExpected, '2026-12-01');
  // Amounts more than a tenth apart: no pattern.
  assert.equal(detectSeries([two[0], { ...two[1], amount: -110000 }], '2026-11-20', { twoAreEnough: true }), null);
  // A salary paid twice: a pattern of income.
  const salary = detectSeries(
    two.map((o) => ({ ...o, amount: 280000 })),
    '2026-11-20',
    { twoAreEnough: true },
  )!;
  assert.equal(salary.direction, 'in');
  assert.equal(salary.seenTwice, true);
  // Three payments: an ordinary pattern.
  assert.equal(
    detectSeries([...two, { id: 'c', date: '2026-12-01', amount: -95000 }], '2026-12-10', { twoAreEnough: true })!
      .seenTwice,
    false,
  );
});

test('two payments a February apart are monthly, not four-weekly', () => {
  const s = detectSeries(
    [
      { id: 'a', date: '2027-02-01', amount: -4500 },
      { id: 'b', date: '2027-03-01', amount: -4500 },
    ],
    '2027-03-10',
    { twoAreEnough: true },
  )!;
  assert.equal(s.cadence, 'monthly');
  assert.equal(s.nextExpected, '2027-04-01');
});

test('seen twice: it stops as soon as the third is more than five days late, unless confirmed', () => {
  const two = [
    { id: 'a', date: '2026-10-01', amount: -95000 },
    { id: 'b', date: '2026-11-01', amount: -95000 },
  ];
  assert.equal(detectSeries(two, '2026-12-06', { twoAreEnough: true })!.status, 'active');
  assert.equal(detectSeries(two, '2026-12-07', { twoAreEnough: true })!.status, 'ended');
  assert.equal(detectSeries(two, '2026-12-07', { twoAreEnough: true, confirmed: true })!.status, 'active');
});

test('an overdue payment is expected during the grace period and missed after it', () => {
  const s = {
    id: 's',
    accountId: 'a',
    cadence: 'monthly' as const,
    direction: 'out' as const,
    amountExpected: 2995,
    amountMin: 2995,
    amountMax: 2995,
    nextExpected: '2026-12-05',
    confidence: 1,
  };
  assert.equal(projectSeries(s, '2026-12-07', 3)[0].status, 'expected');
  const late = projectSeries(s, '2026-12-09', 3);
  assert.equal(late[0].status, 'missed');
  assert.deepEqual([late[1].date, late[1].status, late[1].amount], ['2027-01-05', 'expected', -2995]);
});

const fake =
  (values: Record<string, Value>): SourceResolver =>
  async (n) =>
    values[n.type];
const eur = (v: number): Value => ({ type: 'money', value: v });

test('free to spend graph follows the formula', async () => {
  const r = await evaluateGraph(
    FREE_TO_SPEND_GRAPH,
    fake({
      balance: eur(184250),
      expected_income: eur(29150),
      expected_payments: eur(1399),
      day_to_day: eur(5000),
      days_left: { type: 'number', value: 15 },
      goal_reservations: eur(0),
      bill_reserve: eur(321),
      safety_buffer: eur(10000),
    }),
  );
  assert.deepEqual(r.result.value, eur(184250 + 29150 - 1399 - 15 * 5000 - 10000 - 321));
  assert.equal(r.nodes.dayToDay.value!.value, 75000);
});

const g = (nodes: Graph['nodes'], edges: [string, string, string][], output: string): Graph => ({
  nodes,
  edges: edges.map(([from, to, port]) => ({ from, to, port })),
  output,
});

test('percent change of spending and a comparison give true/false', async () => {
  const graph = g(
    [
      { id: 'now', type: 'spending', params: { period: 'this_month' } },
      { id: 'before', type: 'income' },
      { id: 'pct', type: 'percent_change' },
      { id: 'limit', type: 'constant', params: { value: 20, unit: 'percentage' } },
      { id: 'out', type: 'compare', params: { op: 'gt' } },
    ],
    [
      ['now', 'pct', 'a'],
      ['before', 'pct', 'b'],
      ['pct', 'out', 'a'],
      ['limit', 'out', 'b'],
    ],
    'out',
  );
  const r = await evaluateGraph(graph, fake({ spending: eur(15000), income: eur(10000) }));
  assert.deepEqual(r.nodes.pct.value, { type: 'percentage', value: 50 });
  assert.deepEqual(r.result.value, { type: 'boolean', value: true });
});

test('type mistakes, missing connections and circles are reported on the block', async () => {
  const mixed = g(
    [
      { id: 'a', type: 'spending' },
      { id: 'b', type: 'days_left' },
      { id: 'sum', type: 'add' },
    ],
    [
      ['a', 'sum', 'a'],
      ['b', 'sum', 'b'],
    ],
    'sum',
  );
  assert.match(
    (await evaluateGraph(mixed, fake({ spending: eur(1), days_left: { type: 'number', value: 2 } }))).result.error!,
    /Cannot combine money with number/,
  );
  const open = g(
    [
      { id: 'a', type: 'spending' },
      { id: 'sum', type: 'add' },
    ],
    [['a', 'sum', 'a']],
    'sum',
  );
  assert.equal((await evaluateGraph(open, fake({ spending: eur(1) }))).nodes.sum.error, 'Connect "B"');
  const loop = g(
    [
      { id: 'x', type: 'round' },
      { id: 'y', type: 'round' },
    ],
    [
      ['x', 'y', 'a'],
      ['y', 'x', 'a'],
    ],
    'x',
  );
  assert.match((await evaluateGraph(loop, fake({}))).result.error!, /circle/);
});

test('dividing by zero gives no value instead of an error', async () => {
  const graph = g(
    [
      { id: 'a', type: 'spending' },
      { id: 'z', type: 'constant', params: { value: 0, unit: 'number' } },
      { id: 'd', type: 'divide' },
    ],
    [
      ['a', 'd', 'a'],
      ['z', 'd', 'b'],
    ],
    'd',
  );
  assert.deepEqual((await evaluateGraph(graph, fake({ spending: eur(100) }))).result.value, {
    type: 'money',
    value: null,
    why: 'Divided by zero',
  });
});

test('a block without a value says why, and the reason travels with it', async () => {
  const graph = g(
    [
      { id: 'per', type: 'day_to_day' },
      { id: 'days', type: 'days_left' },
      { id: 'all', type: 'multiply' },
      { id: 'zero', type: 'constant', params: { value: 0, unit: 'money' } },
      { id: 'safe', type: 'fallback' },
    ],
    [
      ['per', 'all', 'a'],
      ['days', 'all', 'b'],
      ['all', 'safe', 'a'],
      ['zero', 'safe', 'b'],
    ],
    'all',
  );
  const why = 'Needs a full month of bank data; it starts on 3 Dec 2026';
  const r = await evaluateGraph(
    graph,
    fake({ day_to_day: { type: 'money', value: null, why }, days_left: { type: 'number', value: 10 } }),
  );
  assert.deepEqual(r.result.value, { type: 'money', value: null, why }, 'through the multiplication');
  assert.deepEqual(r.nodes.safe.value, { type: 'money', value: 0 }, 'a fallback has a value, so no reason');
});

test('free to spend counts usual spending as €0 until there is a month of bank data, and shows why', async () => {
  const why = 'Needs a full month of bank data; it starts on 3 Dec 2026';
  const r = await evaluateGraph(
    FREE_TO_SPEND_GRAPH,
    fake({
      balance: eur(100000),
      expected_income: eur(0),
      expected_payments: eur(0),
      day_to_day: { type: 'money', value: null, why },
      days_left: { type: 'number', value: 15 },
      goal_reservations: eur(0),
      bill_reserve: eur(0),
      safety_buffer: eur(0),
    }),
  );
  assert.deepEqual(r.result.value, eur(100000));
  assert.equal(r.nodes.usualPerDay.value!.why, why);
  assert.equal(r.nodes.dayToDayPerDay.value!.value, 0);
});

describe('a guard: what a calculation needs before its outcome counts', () => {
  const base = (guard: Graph['guard']): Graph => ({
    ...g(
      [
        { id: 'spent', type: 'spending', params: { period: 'avg_3_months' } },
        { id: 'half', type: 'constant', params: { value: 2, unit: 'number' } },
        { id: 'out', type: 'divide' },
      ],
      [
        ['spent', 'out', 'a'],
        ['half', 'out', 'b'],
      ],
      'out',
    ),
    outputs: [{ name: 'spent', node: 'spent' }],
    guard,
  });
  const notMet = 'Only 2 of 3 full months of bank data so far';
  const resolver =
    (met: boolean): SourceResolver =>
    async (n) => {
      if (n.type === 'guard')
        return met ? { type: 'boolean', value: true } : { type: 'boolean', value: null, why: notMet };
      if (n.type === 'calculation')
        return n.params?.field === 'spent'
          ? eur(111)
          : eur(n.params?.calculation === 'c0ffee00-0000-4000-8000-000000000000' ? 999 : 0);
      return eur(1000);
    };

  test('met: the outcome as usual', async () => {
    const r = await evaluateGraph(base({ months: 3, otherwise: 'nothing' }), resolver(true));
    assert.deepEqual(r.result.value, eur(500));
    assert.deepEqual(r.guard, { met: true, why: null, otherwise: 'nothing' });
  });
  test('not met, show nothing: no value, with the reason; the blocks keep their values', async () => {
    const r = await evaluateGraph(base({ months: 3, otherwise: 'nothing' }), resolver(false));
    assert.deepEqual(r.result.value, { type: 'money', value: null, why: notMet });
    assert.deepEqual(r.fields.spent.value, { type: 'money', value: null, why: notMet });
    assert.deepEqual(r.nodes.out.value, eur(500));
    assert.deepEqual(r.guard, { met: false, why: notMet, otherwise: 'nothing' });
  });
  test('not met, show a sentence: the sentence is the reason', async () => {
    const r = await evaluateGraph(
      base({ months: 3, otherwise: 'sentence', sentence: 'Back once you have three months of data' }),
      resolver(false),
    );
    assert.equal(r.result.value!.why, 'Back once you have three months of data');
    assert.equal(r.guard!.why, notMet);
  });
  test('not met, use another calculation: its result and outputs', async () => {
    const r = await evaluateGraph(
      base({ months: 3, otherwise: 'calculation', calculation: 'c0ffee00-0000-4000-8000-000000000000' }),
      resolver(false),
    );
    assert.deepEqual(r.result.value, eur(999));
    assert.deepEqual(r.fields.spent.value, eur(111));
  });
  test('a guard that asks for nothing, or for too much, is refused', () => {
    assert.match(validateGraph(base({ otherwise: 'nothing' }))['']!, /months of bank data or a regular income/);
    assert.match(validateGraph(base({ months: 30, otherwise: 'nothing' }))['']!, /1 to 24 months/);
    assert.match(validateGraph(base({ income: true, otherwise: 'calculation' }))['']!, /calculation to use instead/);
    assert.deepEqual(validateGraph(base({ income: true, otherwise: 'sentence', sentence: 'Soon' })), {});
  });
  test('the calculation it falls back on counts as one it uses', () => {
    const id = 'c0ffee00-0000-4000-8000-000000000000';
    assert.deepEqual(referencedCalculations(base({ months: 1, otherwise: 'calculation', calculation: id })), [id]);
  });
});

test('a period counts when the bank data covers nine tenths of it', () => {
  const today = '2026-12-14';
  assert.equal(periodGap('2026-12-01', today, '2026-11-02', today), null, 'all of it');
  assert.equal(periodGap('2026-09-15', today, '2026-09-20', today), null, 'five days of ninety-one missing');
  assert.equal(
    periodGap('2026-12-01', today, '2026-12-05', today),
    'Your bank data starts on 5 Dec 2026, after this period starts (1 Dec 2026)',
  );
  assert.equal(periodGap('2026-06-01', '2026-11-30', '2026-09-15', today, 6), 'Only 2 of 6 months of bank data');
  assert.equal(periodGap('2026-06-01', '2026-11-30', null, today), 'There is no bank data yet');
  assert.equal(fullMonths('2026-09-15', today), 2, 'October and November');
  assert.equal(fullMonths('2026-09-01', today), 3);
  assert.equal(fullMonths(null, today), 0);
});

test('amount times percentage is an amount', async () => {
  const graph = g(
    [
      { id: 'a', type: 'income' },
      { id: 'p', type: 'constant', params: { value: 10, unit: 'percentage' } },
      { id: 'm', type: 'multiply' },
    ],
    [
      ['a', 'm', 'a'],
      ['p', 'm', 'b'],
    ],
    'm',
  );
  assert.deepEqual((await evaluateGraph(graph, fake({ income: eur(300000) }))).result.value, eur(30000));
});

test('day-to-day level is the median month, so one expensive month does not move it', () => {
  assert.equal(
    dayToDayFromMonths([
      { total: 150000, days: 30 },
      { total: 155000, days: 31 },
      { total: 400000, days: 31 },
    ]),
    5000,
  );
});

test('usual spending per day can also be the average over all the days', () => {
  const months = [
    { total: 150000, days: 30 },
    { total: 155000, days: 31 },
    { total: 400000, days: 31 },
  ];
  assert.equal(dayToDayFromMonths(months, 'average'), Math.round(705000 / 92));
  assert.equal(dayToDayFromMonths([], 'average'), 0);
});

test('balance projection applies items on their day', () => {
  const p = projectBalance('2026-12-09', 1000, [{ date: '2026-12-10', amount: -300, status: 'expected' }], 100, 2);
  assert.deepEqual(
    p.map((x) => x.balance),
    [1000, 600, 500],
  );
});

test('demo data is deterministic and two years deep', () => {
  const a = generateDemoTransactions('2026-12-09');
  assert.deepEqual(a, generateDemoTransactions('2026-12-09'));
  assert.ok(a.length > 1000 && a[0].bookingDate <= '2024-12-31');
});

test('a rule fires when its condition becomes true, not while it stays true', () => {
  const base = { hasCondition: true, firingMode: 'edge', lastFiredDaysAgo: null, cooldownDays: 0 };
  assert.equal(shouldFire({ ...base, outcome: true, lastOutcome: null }), true);
  assert.equal(shouldFire({ ...base, outcome: true, lastOutcome: true }), false);
  assert.equal(shouldFire({ ...base, outcome: true, lastOutcome: false }), true);
  assert.equal(shouldFire({ ...base, outcome: false, lastOutcome: true }), false);
  assert.equal(shouldFire({ ...base, firingMode: 'level', outcome: true, lastOutcome: true }), true);
});

test('the quiet period holds a rule back', () => {
  const base = { hasCondition: true, firingMode: 'level', outcome: true, lastOutcome: true, cooldownDays: 7 };
  assert.equal(shouldFire({ ...base, lastFiredDaysAgo: 2 }), false);
  assert.equal(shouldFire({ ...base, lastFiredDaysAgo: 8 }), true);
});

test('schedules: daily, a weekday, a day of the month', () => {
  assert.equal(scheduleDue({ every: 'day' }, '2026-12-09'), true);
  assert.equal(scheduleDue({ every: 'week', weekday: 3 }, '2026-12-09'), true); // a Wednesday
  assert.equal(scheduleDue({ every: 'week', weekday: 1 }, '2026-12-09'), false);
  assert.equal(scheduleDue({ every: 'month', dayOfMonth: 9 }, '2026-12-09'), true);
});

test('rule conditions: value, another calculation, all and any', async () => {
  const A = '11111111-1111-1111-1111-111111111111',
    B = '22222222-2222-2222-2222-222222222222';
  const data = async (n: { params?: Record<string, unknown> }) => ({
    type: 'money' as const,
    value: n.params?.calculation === A ? 8000 : 5000,
  });
  const run = async (match: 'all' | 'any', checks: any[]) =>
    (
      await evaluateGraph(
        conditionGraph(
          { match, checks },
          checks.map(() => 'money'),
        ),
        data,
      )
    ).result.value?.value;
  assert.equal(await run('all', [{ calculation: A, op: 'lt', value: 100 }]), true); // €80 < €100
  assert.equal(await run('all', [{ calculation: A, op: 'gt', compareTo: B }]), true); // €80 > €50
  assert.equal(
    await run('all', [
      { calculation: A, op: 'lt', value: 100 },
      { calculation: B, op: 'gt', value: 60 },
    ]),
    false,
  );
  assert.equal(
    await run('any', [
      { calculation: A, op: 'lt', value: 100 },
      { calculation: B, op: 'gt', value: 60 },
    ]),
    true,
  );
  assert.equal(conditionGraph(null, []).nodes.length, 0);
  assert.deepEqual(normaliseCondition({ calculation: A, op: 'lt', value: 1 }), {
    match: 'all',
    checks: [{ calculation: A, op: 'lt', value: 1 }],
  });
  assert.equal(
    validateRule({
      name: 'x',
      trigger: { type: 'schedule', every: 'day' },
      condition: { match: 'all', checks: [{ calculation: A, op: 'lt', value: 1, compareTo: B }] },
      message: { title: 't', body: '' },
      firingMode: 'edge',
      cooldownDays: 0,
    }),
    'Complete every condition: a comparison with a value or with another calculation',
  );
});

test('periods look back in weeks, months and a year', () => {
  assert.deepEqual(periodRange('this_week', '2026-12-09'), { from: '2026-12-07', to: '2026-12-09', divide: 1 }); // a Wednesday
  assert.deepEqual(periodRange('last_week', '2026-12-09'), { from: '2026-11-30', to: '2026-12-06', divide: 1 });
  assert.deepEqual(periodRange('same_month_last_year', '2026-12-09'), {
    from: '2025-12-01',
    to: '2025-12-31',
    divide: 1,
  });
  assert.deepEqual(periodRange('avg_6_months', '2026-12-09'), { from: '2026-06-01', to: '2026-11-30', divide: 6 });
});

test('placeholders are filled and unknown ones dropped', () => {
  assert.equal(
    render('{{name}} of {{ amount }}{{nope}}', { name: 'FitPoint', amount: '€29.95' }),
    'FitPoint of €29.95',
  );
  assert.equal(
    validateRule({
      name: 'x',
      trigger: { type: 'schedule', every: 'week' },
      condition: null,
      message: { title: 't', body: '' },
      firingMode: 'edge',
      cooldownDays: 0,
    }),
    'Choose a day of the week',
  );
});

test('tags are tidied: lower case, no duplicates, sensible characters', () => {
  assert.deepEqual(cleanTags([' Holiday ', '#work', 'holiday']), ['holiday', 'work']);
  assert.equal(cleanTags(['ok', 'no<script>']), null);
  assert.equal(cleanTags(Array(11).fill('a')), null);
  assert.deepEqual(cleanTags([]), []);
});

test('seasonal forecast follows the calendar and narrows with a regular history', async () => {
  const { seasonalForecast } = await import('../src/seasonal.js');
  const winter = (i: number) => [10, 11, 0, 1, 2].includes(i % 12);
  const regular = Array.from({ length: 36 }, (_, i) => (winter(i) ? 20000 : 10000) + (i % 3) * 200);
  const m = seasonalForecast(regular, '2024-01-01', 12);
  assert.equal(m.shape, 'seasonal');
  assert.equal(m.forecast[0].month, '2027-01-01');
  assert.ok(Math.abs(m.forecast[0].expected - 20000) < 2500, `January ${m.forecast[0].expected}`);
  assert.ok(Math.abs(m.forecast[5].expected - 10000) < 1500, `June ${m.forecast[5].expected}`);
  assert.ok(m.certainty > 0.7);

  // Same average, no pattern: wider band, lower certainty.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const erratic = Array.from({ length: 36 }, () => Math.round(2000 + rnd() * 26000));
  const e = seasonalForecast(erratic, '2024-01-01', 3);
  const width = (f: { low: number; high: number }) => f.high - f.low;
  assert.ok(width(e.forecast[0]) > 3 * width(m.forecast[0]));
  assert.ok(e.certainty < m.certainty - 0.3);
  assert.ok(width(m.forecast[11]) > width(m.forecast[5]) * 0.99, 'further ahead is never narrower for the same season');

  const short = seasonalForecast([10000, 12000, 9000], '2026-09-01', 2);
  assert.equal(short.shape, 'too_short');
  assert.ok(short.certainty < 0.2);
  assert.deepEqual(seasonalForecast([], '2026-12-01', 1).forecast[0], {
    month: '2026-12-01',
    expected: 0,
    low: 0,
    high: 0,
  });
});

test('merchant records are checked before they reach the directory', async () => {
  const { cleanMerchant } = await import('../src/merchants.js');
  const ok = cleanMerchant({
    name: ' Bakkerij Zon ',
    logoUrl: 'https://example.com/l.png',
    latitude: 52.37,
    longitude: 4.89,
    descriptors: ['BEA NR:123 Bakkerij Zon PAS012'],
  });
  assert.ok(typeof ok !== 'string');
  assert.deepEqual([ok.name, ok.latitude, ok.descriptors], ['Bakkerij Zon', 52.37, ['BAKKERIJ ZON']]);
  assert.match(cleanMerchant({ name: 'X', logoUrl: 'javascript:alert(1)' }) as string, /https/);
  assert.match(cleanMerchant({ name: 'X', latitude: 52 }) as string, /go together/);
  assert.match(cleanMerchant({ name: 'X', descriptors: ['AB'] }) as string, /4 to 80/);
  assert.match(cleanMerchant({}) as string, /name is required/);
});

test('rhythm finds the heavy weekday, the heavy day of the month and the pace', async () => {
  const { rhythm } = await import('../src/seasonal.js');
  // 2026-01-01 is a Thursday. Rent on the 1st, groceries every Saturday, a little every day.
  const first = '2026-01-01',
    days = 200;
  const date = (i: number) => new Date(Date.UTC(2026, 0, 1 + i));
  const daily = Array.from(
    { length: days },
    (_, i) => (date(i).getUTCDate() === 1 ? 100000 : 0) + (date(i).getUTCDay() === 6 ? 9000 : 0) + 500,
  );
  const r = rhythm(daily, first);
  assert.equal(r.monthDays[0].average, Math.round(mean6(daily, date)));
  const busiest = [...r.weekdays].sort((a, b) => b.low - a.low)[0];
  assert.equal(busiest.weekday, 5); // Saturday
  assert.equal(r.spikiness.label, 'spiky');
  assert.ok(r.monthDays[0].usualShare > 0.6 && r.monthDays[30].usualShare === 1);
  assert.ok(r.pace && Math.abs(r.pace.projected - 150000) < 25000, `projected ${r.pace?.projected}`);
  assert.equal(r.weekForecast.length, 4);
  assert.ok(r.weekForecast.every((w) => w.low <= w.expected && w.expected <= w.high));
  const even = rhythm(
    Array.from({ length: 200 }, (_, i) => 1000 + (i % 5) * 50),
    first,
  );
  assert.equal(even.spikiness.label, 'even');
  assert.ok(even.weekForecast[0].high - even.weekForecast[0].low < r.weekForecast[0].high - r.weekForecast[0].low);
});
function mean6(daily: number[], date: (i: number) => Date) {
  // Average of day 1 over the complete months after the first (February to June for 200 days from 1 January).
  const xs = daily.filter(
    (_, i) => date(i).getUTCDate() === 1 && date(i).getUTCMonth() >= 1 && date(i).getUTCMonth() <= 5,
  );
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

test('a scheduled order lists its dates inside the horizon and stops at its end date', async () => {
  const { dueDates, counterpartyKey } = await import('../src/commitments.js');
  assert.deepEqual(dueDates('2026-12-15', null, null, '2027-03-01'), ['2026-12-15']);
  assert.deepEqual(dueDates('2026-12-31', 'monthly', null, '2027-03-01'), ['2026-12-31', '2027-01-31', '2027-02-28']);
  assert.deepEqual(dueDates('2026-12-20', 'weekly', '2027-01-03', '2027-03-01'), [
    '2026-12-20',
    '2026-12-27',
    '2027-01-03',
  ]);
  assert.deepEqual(dueDates('2027-06-01', 'monthly', null, '2027-03-01'), []);
  assert.equal(counterpartyKey('Woonstad huur 44812'), 'WOONSTAD HUUR');
});

test('a savings goal knows its progress, pace and what is needed per month', async () => {
  const { goalStatus, goalSubject } = await import('../src/goals.js');
  const g = { target: 120_000, balance: 30_000, startDate: '2026-01-01', targetDate: '2026-07-20' };
  // Half-way through the period with a quarter saved: half of where a steady saver would be.
  const half = goalStatus(g, '2026-04-11');
  assert.equal(half.expectedByNow, 60_000);
  assert.equal(Math.round(half.pace!), 50);
  assert.equal(half.progress, 25);
  assert.equal(half.milestone, 25);
  assert.equal(half.state, 'behind');
  assert.equal(half.remaining, 90_000);
  assert.ok(half.neededPerMonth > 27_300 && half.neededPerMonth < 27_500, String(half.neededPerMonth));
  assert.equal(goalStatus({ ...g, balance: 57_000 }, '2026-04-11').state, 'on_track');
  assert.equal(goalStatus({ ...g, balance: 70_000 }, '2026-04-11').state, 'ahead');
  assert.equal(goalStatus({ ...g, balance: 125_000 }, '2026-04-11').state, 'reached');
  assert.equal(goalStatus({ ...g, balance: 125_000 }, '2026-04-11').milestone, 100);
  // Before the start there is no pace yet; after the target date everything left is needed at once.
  // A goal that began with money in it is measured from that amount, not from zero.
  const head = goalStatus({ ...g, startBalance: 60_000, balance: 60_000 }, '2026-04-11');
  assert.deepEqual([head.expectedByNow, head.state], [90_000, 'behind']);
  assert.equal(goalStatus({ ...g, startBalance: 60_000, balance: 60_000 }, '2026-01-01').state, 'on_track');
  assert.deepEqual([goalStatus(g, '2025-12-01').pace, goalStatus(g, '2025-12-01').state], [null, 'not_started']);
  const late = goalStatus(g, '2026-08-20');
  assert.deepEqual([late.state, late.neededPerMonth, late.expectedByNow], ['overdue', 90_000, 120_000]);
  const s = goalSubject(
    { id: 'x', name: 'Trip', categoryId: null, monthlyReservation: 0, lastMilestone: 0, ...g, balance: 60_000 },
    '2026-04-11',
    50,
  );
  assert.deepEqual([s.key, s.vars!.milestone, s.vars!.goal, s.vars!.pace], ['m50', '50%', 'Trip', '100%']);
});

test('the newer periods and the math and logic blocks behave', async () => {
  assert.deepEqual(periodRange('yesterday', '2026-03-01'), { from: '2026-02-28', to: '2026-02-28', divide: 1 });
  assert.deepEqual(periodRange('previous_7_days', '2026-03-20'), { from: '2026-03-07', to: '2026-03-13', divide: 1 });
  assert.deepEqual(periodRange('this_quarter', '2026-05-20'), { from: '2026-04-01', to: '2026-05-20', divide: 1 });
  assert.deepEqual(periodRange('last_quarter', '2026-02-10'), { from: '2025-10-01', to: '2025-12-31', divide: 1 });
  assert.deepEqual(periodRange('same_days_last_year', '2026-05-20'), {
    from: '2025-01-01',
    to: '2025-05-20',
    divide: 1,
  });
  assert.deepEqual(periodRange('last_year', '2026-05-20'), { from: '2025-01-01', to: '2025-12-31', divide: 1 });
  assert.deepEqual(periodRange('last_12_months', '2026-05-20'), { from: '2025-05-21', to: '2026-05-20', divide: 1 });
  const k = (id: string, value: number, unit = 'money') => ({ id, type: 'constant', params: { value, unit } });
  const run = async (nodes: Graph['nodes'], edges: Graph['edges'], output: string) =>
    (
      await evaluateGraph({ nodes, edges, output }, async () => {
        throw new Error('no data');
      })
    ).result;
  assert.deepEqual(
    (await run([k('a', -12.5), { id: 'r', type: 'abs' }], [{ from: 'a', to: 'r', port: 'a' }], 'r')).value,
    { type: 'money', value: 1250 },
  );
  // 5 ÷ 0 has no value: the fallback takes over, and "has a value" says no.
  const div = [k('a', 5, 'number'), k('z', 0, 'number'), k('f', 7, 'number'), { id: 'd', type: 'divide' }];
  const divEdges = [
    { from: 'a', to: 'd', port: 'a' },
    { from: 'z', to: 'd', port: 'b' },
  ];
  assert.deepEqual(
    (
      await run(
        [...div, { id: 'r', type: 'fallback' }],
        [...divEdges, { from: 'd', to: 'r', port: 'a' }, { from: 'f', to: 'r', port: 'b' }],
        'r',
      )
    ).value,
    { type: 'number', value: 7 },
  );
  assert.deepEqual(
    (await run([...div, { id: 'r', type: 'has_value' }], [...divEdges, { from: 'd', to: 'r', port: 'a' }], 'r')).value,
    { type: 'boolean', value: false },
  );
  const between = (v: number) =>
    run(
      [k('v', v), k('lo', 10), k('hi', 20), { id: 'r', type: 'between' }],
      [
        { from: 'v', to: 'r', port: 'a' },
        { from: 'lo', to: 'r', port: 'b' },
        { from: 'hi', to: 'r', port: 'cond' },
      ],
      'r',
    );
  assert.deepEqual([(await between(10)).value?.value, (await between(20.01)).value?.value], [true, false]);
  assert.equal(
    (
      await run(
        [k('a', 1), k('b', 2), { id: 'r', type: 'compare', params: { op: 'neq' } }],
        [
          { from: 'a', to: 'r', port: 'a' },
          { from: 'b', to: 'r', port: 'b' },
        ],
        'r',
      )
    ).value?.value,
    true,
  );
});

test('bill smoothing puts by a share of each long-cycle bill, and nothing extra for a bill that is due', async () => {
  const { smoothBills } = await import('../src/setaside.js');
  const bills = [
    { id: 'a', name: 'Road tax', amount: 12_000, cadence: 'quarterly', next: '2026-06-15' }, // 45 days to go of 91
    { id: 'b', name: 'Insurance', amount: 73_000, cadence: 'yearly', next: '2026-05-10' }, // due before the next income
    { id: 'c', name: 'Council tax', amount: 36_500, cadence: 'yearly', next: '2027-05-01' }, // a full year away
    { id: 'd', name: 'Unknown date', amount: 10_000, cadence: 'half_yearly', next: null },
  ];
  const [a, b, c, d] = smoothBills(bills, '2026-05-01', '2026-05-25');
  assert.deepEqual([a.monthly, b.monthly, c.monthly, d.monthly], [4000, 6083, 3042, 1667]);
  assert.equal(a.reserve, Math.round(12_000 * (1 - 45 / 91)));
  assert.deepEqual([a.dueThisPeriod, b.dueThisPeriod, c.dueThisPeriod, d.dueThisPeriod], [false, true, false, true]);
  assert.equal(c.reserve, 0);
  assert.equal(d.reserve, 10_000);
  // The day before it is due, nearly the whole bill is there.
  assert.ok(smoothBills([bills[1]], '2026-05-09', '2026-05-01')[0].reserve > 72_700);
});

test('transfer outcomes: forward only, executed always wins, repeats change nothing', () => {
  assert.equal(nextStatus('requested', 'accepted'), 'accepted');
  assert.equal(nextStatus('accepted', 'executed'), 'executed');
  assert.equal(nextStatus('requested', 'executed'), 'executed'); // accepted never arrived
  assert.equal(nextStatus('executed', 'executed'), null); // the same outcome again
  assert.equal(nextStatus('executed', 'accepted'), null); // late
  assert.equal(nextStatus('executed', 'failed'), null); // money that moved stays moved
  assert.equal(nextStatus('rejected', 'accepted'), null);
  assert.equal(nextStatus('rejected', 'failed'), null);
  assert.equal(nextStatus('accepted', 'expired'), 'expired');
  assert.equal(nextStatus('expired', 'executed'), 'executed'); // it happened after all
  assert.equal(nextStatus('accepted', 'requested'), null);
});

test('measures: every example calculation evaluates to the type it promises', async () => {
  const data: Record<string, Value> = {
    safety_buffer: { type: 'money', value: 50_000 },
    lowest_balance: { type: 'money', value: 20_000 },
    projected_spending: { type: 'money', value: 300_000 },
    seasonal_high: { type: 'money', value: 250_000 },
    savings_rate: { type: 'percentage', value: 6 },
    goal_needed_per_month: { type: 'money', value: 40_000 },
    net_cashflow: { type: 'money', value: 30_000 },
    days_left: { type: 'number', value: 3 },
    round_ups: { type: 'money', value: 2_037 },
    budgets_fast: { type: 'number', value: 1 },
  };
  const results: Record<string, Value | undefined> = {};
  for (const m of MEASURES) {
    const run = await evaluateGraph(m.calculation.graph, async (n) => data[n.type]);
    assert.equal(run.result.value?.type, m.calculation.outputType, m.key);
    results[m.key] = run.result.value;
  }
  assert.equal(results.low_balance_ahead?.value, 30_000); // 500 buffer, lowest point 200
  assert.equal(results.spending_pace?.value, 50_000);
  assert.equal(results.goals_underfunded?.value, 30_000); // needs 400, 100 a month left over
  assert.equal(results.sweep_spare?.value, -30_000); // 3 days before income: lowest point minus buffer
  assert.equal(results.short_ahead?.value, -20_000); // stays 200 above zero
  const early = await evaluateGraph(MEASURES.find((m) => m.key === 'sweep_spare')!.calculation.graph, async (n) =>
    n.type === 'days_left'
      ? { type: 'number', value: 12 }
      : { type: 'money', value: n.type === 'lowest_balance' ? 90_000 : 10_000 },
  );
  assert.equal(early.result.value?.value, 0); // earlier in the month nothing is offered
  // Without goals nothing is short, however little is left over.
  const none = await evaluateGraph(MEASURES[3].calculation.graph, async (n) =>
    n.type === 'goal_needed_per_month' ? { type: 'money', value: 0 } : { type: 'money', value: -90_000 },
  );
  assert.equal(none.result.value?.value, 0);
});

test('preferences: values are checked against their kind and limits', () => {
  const buffer = preferenceByKey('safetyBuffer')!,
    grace = preferenceByKey('missedGraceDays')!,
    smooth = preferenceByKey('smoothBills')!;
  assert.deepEqual(checkPreference(buffer, 25_000), { value: 25_000 });
  assert.ok('error' in checkPreference(buffer, -1));
  assert.ok('error' in checkPreference(buffer, 12.5));
  assert.ok('error' in checkPreference(grace, 15));
  assert.ok('error' in checkPreference(smooth, 'yes'));
  assert.deepEqual(checkPreference(smooth, false), { value: false });
  assert.equal(showPreference(buffer, 25_000), '€250.00');
  assert.equal(showPreference(smooth, true), 'on');
  assert.equal(new Set(PREFERENCES.map((p) => p.key)).size, PREFERENCES.length);
});

test('banking days: weekends and TARGET holidays, with the day before and after', () => {
  assert.equal(easter(2026), '2026-04-05');
  assert.equal(easter(2027), '2027-03-28');
  assert.ok(bankHolidays(2026).has('2026-04-03') && bankHolidays(2026).has('2026-04-06')); // Good Friday, Easter Monday
  assert.equal(isBankingDay('2026-12-25'), false);
  assert.equal(isBankingDay('2026-12-24'), true);
  assert.equal(previousBankingDay('2026-12-26'), '2026-12-24'); // Saturday and second Christmas day: paid on Thursday
  assert.equal(previousBankingDay('2026-10-25'), '2026-10-23'); // a Sunday
  assert.equal(nextBankingDay('2026-12-25'), '2026-12-28'); // a collection waits until Monday
  assert.equal(nextBankingDay('2026-12-23'), '2026-12-23');
});

test('income pattern: the month follows the income only with one clear monthly income', () => {
  const salary = { id: 'a', name: 'Employer', cadence: 'monthly', amount: 280_000, dayOfMonth: 24 };
  assert.equal(incomePattern([salary]).determinable, true);
  assert.equal(
    incomePattern([salary, { id: 'b', name: 'Allowance', cadence: 'monthly', amount: 30_000, dayOfMonth: 20 }])
      .determinable,
    true,
  ); // a small second income changes nothing
  assert.equal(
    incomePattern([salary, { id: 'b', name: 'Partner', cadence: 'monthly', amount: 250_000, dayOfMonth: 10 }]).reason,
    'several',
  );
  assert.equal(incomePattern([{ ...salary, cadence: 'four_weekly' }]).reason, 'not_monthly');
  assert.equal(incomePattern([]).reason, 'none');
  assert.equal(
    incomePattern([{ id: 'c', name: 'Tax refund', cadence: 'yearly', amount: 90_000, dayOfMonth: 3 }]).reason,
    'none',
  );
});

test('financial months: fixed day, banking-day shift, and by income', () => {
  // The 25th, following banking days: October 25 2026 is a Sunday, December 25 a holiday.
  const fixed = buildMonths(
    periodStarts({ mode: 'fixed_day', day: 25, shift: true }, '2026-09-28', '2026-12-28'),
    '2026-12-28',
  );
  assert.deepEqual(
    fixed.map((m) => m.start),
    ['2026-09-25', '2026-10-23', '2026-11-25', '2026-12-24'],
  );
  assert.equal(fixed[1].end, '2026-11-24');
  assert.equal(fixed[3].current, true);
  assert.equal(fixed[1].label, 'November'); // named after the month most of it falls in
  // Without the shift the start stays on the 25th, whatever day that is.
  assert.equal(periodStarts({ mode: 'fixed_day', day: 25, shift: false }, '2026-10-26', '2026-10-27')[0], '2026-10-25');
  // A salary due on the 25th that is paid on Friday the 23rd starts the month it is meant for: no double income in one month.
  const paid = ['2026-09-25', '2026-10-23', '2026-11-25'];
  const byIncome = buildMonths(
    periodStarts(
      { mode: 'income', day: 1, shift: true, incomeDates: paid, nextIncome: '2026-12-24' },
      '2026-09-25',
      '2026-12-01',
    ),
    '2026-12-01',
  );
  assert.deepEqual(
    byIncome.map((m) => [m.start, m.end]),
    [
      ['2026-09-25', '2026-10-22'],
      ['2026-10-23', '2026-11-24'],
      ['2026-11-25', '2026-12-23'],
    ],
  );
  for (const m of fixed.slice(0, 3)) assert.equal(paid.filter((d) => d >= m.start && d <= m.end).length, 1);
  // Calendar months.
  assert.deepEqual(periodStarts({ mode: 'calendar', day: 9, shift: true }, '2026-11-15', '2026-12-10'), [
    '2026-11-01',
    '2026-12-01',
    '2027-01-01',
  ]);
  // Periods for calculations.
  const f = {
    current: { start: '2026-11-25', end: '2026-12-23', label: 'December', current: true },
    previous: { start: '2026-10-23', end: '2026-11-24', label: 'November', current: false },
  };
  assert.deepEqual(financialRange('this_financial_month', f, '2026-12-01'), {
    from: '2026-11-25',
    to: '2026-12-01',
    divide: 1,
  });
  assert.deepEqual(financialRange('same_days_last_financial_month', f, '2026-12-01'), {
    from: '2026-10-23',
    to: '2026-10-29',
    divide: 1,
  });
});

test('predictions follow banking days: salary earlier, collections later', () => {
  // Salary meant for the 25th, paid on the banking day before.
  const salary = ['2026-06-25', '2026-07-24', '2026-08-25', '2026-09-25', '2026-10-23', '2026-11-25'];
  assert.deepEqual(dayPattern(salary, 'in'), { day: 25, rule: 'before', fit: 1 });
  const s = detectSeries(
    salary.map((date, i) => ({ id: String(i), date, amount: 280_000 })),
    '2026-12-01',
  )!;
  assert.deepEqual(
    [s.dayOfMonth, s.dayRule, s.nextNominal, s.nextExpected],
    [25, 'before', '2026-12-25', '2026-12-24'],
  ); // Christmas: a day early
  // Mortgage collected on the 1st, or the next banking day.
  const mortgage = ['2026-07-01', '2026-08-03', '2026-09-01', '2026-10-01', '2026-11-02', '2026-12-01'];
  const m = detectSeries(
    mortgage.map((date, i) => ({ id: String(i), date, amount: -95_000 })),
    '2026-12-10',
  )!;
  assert.deepEqual([m.dayOfMonth, m.dayRule, m.nextNominal, m.nextExpected], [1, 'after', '2027-01-01', '2027-01-04']); // New Year, then a weekend
  // The forecast steps through the days it is meant for, not from the moved date.
  const items = projectSeries(
    {
      id: 's',
      accountId: 'a',
      cadence: 'monthly',
      direction: 'out',
      amountExpected: 95_000,
      amountMin: 95_000,
      amountMax: 95_000,
      nextExpected: m.nextExpected,
      confidence: 1,
      dayRule: m.dayRule,
      nextNominal: m.nextNominal,
    },
    '2026-12-10',
    3,
  );
  assert.deepEqual(
    items.map((i) => [i.date, i.nominal]),
    [
      ['2027-01-04', '2027-01-01'],
      ['2027-02-01', null],
      ['2027-03-01', null],
    ],
  );
  // A card subscription that is also booked in the weekend does not move.
  const card = ['2026-07-12', '2026-08-12', '2026-09-12', '2026-10-12', '2026-11-12'];
  assert.equal(dayPattern(card, 'out')!.rule, 'none');
  assert.equal(
    detectSeries(
      card.map((date, i) => ({ id: String(i), date, amount: -1399 })),
      '2026-11-20',
    )!.nextExpected,
    '2026-12-12',
  ); // a Saturday
  // Dates that wander have no fixed day.
  assert.equal(dayPattern(['2026-07-03', '2026-08-09', '2026-09-14', '2026-10-21'], 'out'), null);
});

test('category parameters take one id or a list; the palette offers income pattern blocks', () => {
  assert.deepEqual(chosenCategories({ id: 'a', type: 'spending', params: {} }), []);
  assert.deepEqual(chosenCategories({ id: 'a', type: 'spending', params: { category: [] } }), []);
  assert.throws(
    () => chosenCategories({ id: 'a', type: 'spending', params: { category: ['nope'] } }),
    /Unknown category/,
  );
  assert.throws(
    () => chosenCategories({ id: 'a', type: 'spending', params: { category: 'nope' } }),
    /Unknown category/,
  );
  const spending = CATALOG.find((b) => b.type === 'spending')!;
  assert.equal(spending.params.find((p) => p.kind === 'category')!.multiple, true);
  assert.ok(CATALOG.some((b) => b.type === 'income_pattern'));
});

test('every block that is not plain arithmetic or logic explains how it is worked out', () => {
  const plain = new Set(['constant', 'preference', 'goal_target', 'calculation']);
  const missing = CATALOG.filter((b) => !['Math', 'Logic'].includes(b.group) && !plain.has(b.type) && !b.how?.trim());
  assert.deepEqual(
    missing.map((b) => b.type),
    [],
  );
});

test('named outputs: validated, evaluated next to the result, and usable in a widget', async () => {
  const c = (id: string, value: number, unit = 'money') => ({ id, type: 'constant', params: { value, unit } });
  const graph = {
    nodes: [
      c('spent', 120),
      c('budget', 400),
      { id: 'left', type: 'subtract' },
      { id: 'over', type: 'compare', params: { op: 'gt' } },
    ],
    edges: [
      { from: 'budget', to: 'left', port: 'a' },
      { from: 'spent', to: 'left', port: 'b' },
      { from: 'spent', to: 'over', port: 'a' },
      { from: 'budget', to: 'over', port: 'b' },
    ],
    output: 'left',
    outputs: [
      { name: 'spent', node: 'spent' },
      { name: 'budget', node: 'budget' },
      { name: 'over_budget', node: 'over' },
    ],
  };
  assert.deepEqual(validG(graph), {});
  assert.match(validG({ ...graph, outputs: [{ name: 'Spent!', node: 'spent' }] })[''], /lower-case/);
  assert.match(validG({ ...graph, outputs: [{ name: 'result', node: 'spent' }] })[''], /result/);
  assert.match(
    validG({
      ...graph,
      outputs: [
        { name: 'a', node: 'spent' },
        { name: 'a', node: 'budget' },
      ],
    })[''],
    /Two outputs/,
  );
  assert.match(validG({ ...graph, outputs: [{ name: 'a', node: 'gone' }] })[''], /missing block/);
  const run = await evalG(graph, async () => {
    throw new Error('no data needed');
  });
  assert.deepEqual(run.result.value, { type: 'money', value: 28000 });
  assert.deepEqual(run.fields.spent.value, { type: 'money', value: 12000 });
  assert.deepEqual(run.fields.over_budget.value, { type: 'boolean', value: false });

  const id = '11111111-1111-4111-8111-111111111111';
  const w = cleanWidget({
    calculationId: id,
    screen: 'home',
    title: 'Budget',
    body: '{{spent}} of {{budget}}',
    visual: 'progress',
    fields: { value: 'spent', target: 'budget' },
    showWhen: 'over_budget',
  });
  assert.ok(typeof w !== 'string');
  const outputs = { ...run.fields, result: run.result };
  assert.equal(checkAgainst(w as never, outputs), null);
  assert.match(
    cleanWidget({
      calculationId: id,
      screen: 'home',
      title: 'x',
      visual: 'progress',
      fields: { value: 'spent' },
    }) as string,
    /Target/,
  );
  assert.match(
    cleanWidget({
      calculationId: id,
      screen: 'moon',
      title: 'x',
      visual: 'number',
      fields: { value: 'result' },
    }) as string,
    /screen/,
  );
  assert.match(
    checkAgainst({ ...(w as object), fields: { value: 'spent', target: 'nope' } } as never, outputs)!,
    /no output "nope"/,
  );
  assert.match(
    checkAgainst({ ...(w as object), fields: { value: 'spent', target: 'over_budget' } } as never, outputs)!,
    /yes \/ no/,
  );
  assert.match(checkAgainst({ ...(w as object), showWhen: 'spent' } as never, outputs)!, /yes \/ no output/);
});

test('run log: one row per run with its steps, counters and rules; nothing for an empty run', async () => {
  const rows: unknown[][] = [];
  const c = {
    query: async (_sql: string, params: unknown[]) => {
      rows.push(params);
      return { rows: [], rowCount: 1 };
    },
  } as never;
  const out = await logged(c, 'u1', { type: 'transaction', detail: { n: 1 } }, async () => {
    await step('Find recurring patterns', async () => {
      stat('transactionsRead', 40);
      stat('transactionsRead', 2);
    });
    // a run inside a run joins it instead of writing a second row
    await logged(c, 'u1', { type: 'event' }, async () =>
      noteRule({
        rule: 'Low',
        event: 'schedule',
        subject: null,
        outcome: false,
        sent: false,
        why: 'condition not met',
      }),
    );
    noteValue(100, 250);
    return 'done';
  });
  assert.equal(out, 'done');
  assert.equal(rows.length, 1);
  const [user, batch, cause, detail, took, steps, stats, rules, before, after] = rows[0] as [
    string,
    null,
    string,
    string,
    number,
    string,
    string,
    string,
    number,
    number,
  ];
  assert.deepEqual(
    [user, batch, cause, JSON.parse(detail), before, after],
    ['u1', null, 'transaction', { n: 1 }, 100, 250],
  );
  assert.ok(took >= 0);
  assert.equal(JSON.parse(steps)[0].name, 'Find recurring patterns');
  assert.deepEqual(JSON.parse(stats), { transactionsRead: 42 });
  assert.equal(JSON.parse(rules)[0].why, 'condition not met');
  await logged(c, 'u1', { type: 'event' }, async () => undefined);
  assert.equal(rows.length, 1);
  // outside a run the helpers do the work and record nothing
  assert.equal(await step('x', async () => 7), 7);
});

test('admin paths: the building and reporting side of the API, not what a customer screen needs', () => {
  for (const u of [
    '/api/reporting',
    '/api/calculations/catalog',
    '/api/calculations?x=1',
    '/api/nudge-rules/abc',
    '/api/custom-widgets',
  ])
    assert.ok(isAdminPath(u), u);
  for (const u of [
    '/api/nudges',
    '/api/widgets?screen=home',
    '/api/placements?slot=home',
    '/api/me',
    '/api/free-to-spend/explain',
    '/api/calculationsx',
  ])
    assert.ok(!isAdminPath(u), u);
});

test('round-ups: the difference to the next whole step, nothing when already round', () => {
  assert.equal(roundUp(-1234, 100), 66);
  assert.equal(roundUp(-1200, 100), 0);
  assert.equal(roundUp(-1234, 500), 266);
  assert.equal(roundUp(-1, 200), 199);
});

test('shortfall fixes: cheapest first, and whether each one is enough on its own', () => {
  const pays = [
    { name: 'Gym', date: '2026-12-12', amount: -3000 },
    { name: 'Rent', date: '2026-12-14', amount: -90000 },
    { name: 'Energy', date: '2026-12-15', amount: -30000 },
  ];
  const f = shortfallFixes({
    short: 25000,
    days: 9,
    usualPerDay: 4000,
    savings: 100000,
    savingsName: 'Savings',
    payments: pays,
  });
  assert.deepEqual(
    f.map((x) => x.kind),
    ['spend_less', 'savings', 'move_payment'],
  );
  assert.deepEqual([f[0].perDay, f[0].covers], [2778, true]);
  assert.deepEqual([f[1].amount, f[1].covers], [25000, true]);
  // the smallest payment that covers it alone, not the largest
  assert.deepEqual([f[2].name, f[2].covers], ['Energy', true]);
  // cutting more than you usually spend is capped and marked as not enough; savings that fall short too
  const g = shortfallFixes({ short: 90000, days: 3, usualPerDay: 4000, savings: 20000, payments: [pays[0]] });
  assert.deepEqual([g[0].perDay, g[0].amount, g[0].covers], [4000, 12000, false]);
  assert.deepEqual([g[1].amount, g[1].covers], [20000, false]);
  assert.deepEqual([g[2].name, g[2].covers], ['Gym', false]);
  assert.deepEqual(shortfallFixes({ short: 0, days: 3, usualPerDay: 4000, savings: 1, payments: pays }), []);
  assert.deepEqual(shortfallFixes({ short: 100, days: 3, usualPerDay: 0, savings: 0, payments: [] }), []);
});

test('measures: every graph only uses known blocks and every key is unique', () => {
  const types = new Set(CATALOG.map((b) => b.type));
  for (const m of MEASURES)
    for (const n of m.calculation.graph.nodes) assert.ok(types.has(n.type), `${m.key}: ${n.type}`);
  assert.equal(new Set(MEASURES.map((m) => m.key)).size, MEASURES.length);
});

test('budgets: what is left per week, and when a budget goes fast or is used up', () => {
  // day 10 of 30, 100 of 300 spent: exactly an even pace
  assert.deepEqual(budgetState(30_000, 10_000, 30, 10), {
    left: 20_000,
    expected: 10_000,
    projected: 30_000,
    weekly: 6_667,
    status: 'on_track',
  });
  // clearly ahead: more than 10% and more than 5 euro over the even pace
  assert.equal(budgetState(30_000, 16_000, 30, 10).status, 'fast');
  // a little ahead on a small budget is not worth a warning
  assert.equal(budgetState(3_000, 1_400, 30, 10).status, 'on_track');
  const over = budgetState(30_000, 31_000, 30, 10);
  assert.deepEqual([over.status, over.left, over.weekly], ['over', -1_000, 0]);
  // on the last days the weekly amount is never more than what is left
  assert.equal(budgetState(30_000, 20_000, 30, 29).weekly, 10_000);
  assert.equal(budgetState(30_000, 0, 30, 45).expected, 30_000);
});

test('subscriptions: a price rise needs a steady price before it', () => {
  const pay = (...a: number[]) =>
    a.map((amount, i) => ({ date: `2026-${String(i + 1).padStart(2, '0')}-12`, amount: -amount }));
  assert.deepEqual(priceChange(pay(1399, 1399, 1599)), { from: 1399, to: 1599, pct: 14.3, date: '2026-03-12' });
  // a second rise after an earlier one is still a rise
  assert.equal(priceChange(pay(1199, 1199, 1399, 1399, 1599))?.from, 1399);
  // a bill that varies anyway is not reported, and neither is a small or downward change
  assert.equal(priceChange(pay(8200, 9100, 9900)), null);
  assert.equal(priceChange(pay(1399, 1399, 1420)), null);
  assert.equal(priceChange(pay(1399, 1399, 1199)), null);
  assert.equal(priceChange(pay(1399, 1599)), null);
});

test('subscriptions: a payment more than five weeks after cancelling is one too many', () => {
  const payments = ['2026-01-12', '2026-02-12', '2026-03-12'].map((date) => ({ date, amount: -1399 }));
  assert.equal(paidAfter(payments, null), null);
  // the payment within the month of notice still belongs to the contract
  assert.equal(paidAfter(payments, '2026-02-20'), null);
  assert.deepEqual(paidAfter(payments, '2026-01-20'), { date: '2026-03-12', amount: 1399 });
});

test('subscriptions: how to cancel follows the kind of subscription', () => {
  assert.match(howToCancel('leisure.subscriptions')[0], /^Cancel in your account/);
  assert.match(howToCancel('living.phone')[0], /^Look up the end date of your contract/);
  assert.match(howToCancel('living.housing.internet_tv')[1], /keep your number/);
  assert.match(howToCancel('leisure.hobbies')[0], /^Check the term you signed up for/);
  // every kind ends with: cancel with the company, then mark it here
  for (const path of ['leisure.subscriptions', 'living.phone', 'leisure.hobbies'])
    assert.match(howToCancel(path).at(-1)!, /^Then mark it as cancelled here/);
});

test('windfall: at least 200 euro and at least a fifth of the main income', () => {
  assert.equal(isWindfall(90_000, 280_000), true);
  assert.equal(isWindfall(40_000, 280_000), false);
  assert.equal(isWindfall(19_900, 0), false);
  assert.equal(isWindfall(20_000, 50_000), true);
});

test('prototypes: seven example households, repeatable, and the current account never goes below its lowest point', async () => {
  const { PROTOTYPES, generate, openingBalance } = await import('../src/prototypes.js');
  assert.equal(PROTOTYPES.length, 7);
  assert.deepEqual(
    PROTOTYPES.map((p) => p.age),
    [...PROTOTYPES.map((p) => p.age)].sort((a, b) => a - b),
  );
  for (const p of PROTOTYPES) {
    const items = generate(p, '2026-12-10', 'CUR', 'SAV', 'x');
    assert.deepEqual(items, generate(p, '2026-12-10', 'CUR', 'SAV', 'x'), p.key);
    assert.ok(
      items.length > 500 && items.every((i) => i.bookingDate >= '2024-12-01' && i.bookingDate <= '2026-12-10'),
      p.key,
    );
    assert.equal(new Set(items.map((i) => i.externalId)).size, items.length);
    let balance = openingBalance(p, items, 'CUR'),
      lowest = balance,
      saved = 0;
    for (const i of items) {
      if (i.accountRef === 'CUR') lowest = Math.min(lowest, (balance += i.amount));
      else saved += i.amount;
    }
    assert.equal(lowest, p.low, p.key);
    assert.ok(p.savings - saved >= 0, `${p.key}: savings start below zero`);
    assert.ok(p.goals.reduce((s, g) => s + g[3], 0) <= p.savings, `${p.key}: goals hold more than the savings account`);
    // Both legs of every move between the two accounts are there.
    assert.equal(
      items
        .filter((i) => i.counterpartyAccount && /^(CUR|SAV)$/.test(i.counterpartyAccount))
        .reduce((s, i) => s + i.amount, 0),
      0,
      p.key,
    );
  }
});

test('connections: consent state by days left, and made-up bank transactions that repeat exactly', async () => {
  const { consentState, madeUpTransactions, isMadeUp, withConnection } = await import('../src/connections.js');
  const now = new Date('2026-12-10T12:00:00Z');
  assert.deepEqual(consentState('2027-03-16T12:00:00Z', now), { daysLeft: 96, state: 'ok' });
  assert.deepEqual(consentState('2026-12-24T12:00:00Z', now), { daysLeft: 14, state: 'expiring' });
  assert.deepEqual(consentState('2026-12-10T18:00:00Z', now), { daysLeft: 1, state: 'expiring' });
  assert.equal(consentState('2026-12-10T11:59:00Z', now).state, 'expired');
  assert.equal(consentState(null, now).state, 'unknown');
  assert.ok(isMadeUp('NL00DEMO0000000005') && isMadeUp('NL97SYNT4393371578') && !isMadeUp('NL91ABNA0417164300'));
  const a = madeUpTransactions('NL00DEMO0000000005', 'credit_card', '2026-11-20', '2026-12-10');
  assert.deepEqual(a, madeUpTransactions('NL00DEMO0000000005', 'credit_card', '2026-11-20', '2026-12-10'));
  assert.ok(
    a.length > 3 &&
      a.length < 20 &&
      a.every((t) => t.amount < 0 && t.bookingDate > '2026-11-20' && t.bookingDate <= '2026-12-10'),
  );
  // A later refresh only adds the days since, with the same ids for the same days.
  const later = madeUpTransactions('NL00DEMO0000000005', 'credit_card', '2026-12-01', '2026-12-10');
  assert.ok(later.every((t) => a.some((x) => x.externalId === t.externalId && x.amount === t.amount)));
  assert.ok(
    madeUpTransactions('NL00DEMO0000000005', 'credit_card', '2026-01-01', '2026-12-10').every(
      (t) => t.bookingDate >= '2026-11-11',
    ),
  );
  assert.deepEqual(madeUpTransactions('NL00DEMO0000000004', 'savings', '2026-11-20', '2026-12-10'), []);
  assert.equal(
    withConnection({ source: 'internal', ref: 'X', refreshedAt: null, consentExpiresAt: null }).connection,
    null,
  );
});

test('picture: observations state numbers and compare with the same months a year earlier, without a verdict', async () => {
  const { observations } = await import('../src/picture.js');
  const months = Array.from(
    { length: 25 },
    (_, i) => `${2024 + Math.floor((11 + i) / 12)}-${String(((11 + i) % 12) + 1).padStart(2, '0')}-01`,
  ) as never[];
  const flat = (v: number) => months.map(() => v);
  const income = flat(300_000),
    spending = flat(250_000);
  income[5] = 550_000;
  income[17] = 550_000; // holiday pay in the same month of both years
  const savings = months.map((_, i) => 500_000 + i * 20_000);
  const childcare = months.map((_, i) => (i >= 20 ? 100_000 : 0));
  const p = {
    today: '2026-12-10' as never,
    months,
    worth: {
      payment: flat(100_000),
      savings,
      other: flat(0),
      invested: flat(0),
      total: savings.map((v) => v + 100_000),
    },
    investments: [],
    income,
    spending,
    fixed: flat(150_000),
    saved: flat(20_000),
    categories: [],
    goals: [
      {
        id: 'g',
        name: 'Car',
        target: 900_000,
        balance: 180_000,
        startDate: '2026-07-01' as never,
        targetDate: '2028-08-01' as never,
        progress: 20,
        expectedByNow: 190_000,
        neededPerMonth: 36_000,
        daysLeft: 600,
      },
    ],
    goalTotals: { target: 900_000, balance: 180_000, neededPerMonth: 36_000 },
  };
  const facts = observations(p, [
    { name: 'Childcare', spending: childcare },
    { name: 'Groceries', spending: flat(60_000) },
  ]);
  const text = facts.join('\n');
  assert.match(facts[0], /hold €10,800 today\. A year ago that was €8,400: €2,400 more now/);
  assert.match(
    text,
    /Income has been steady: about €3,000 a month came in over the last 6 months, as in the same months a year earlier/,
  );
  assert.match(text, /Childcare first appears in August 2026 and is now about €667 a month/);
  assert.match(text, /Your goal adds up to €9,000, of which €1,800 is there \(20%\)/);
  assert.ok(!/Groceries/.test(text), 'a category that did not move is not mentioned');
  assert.ok(!/most went out/.test(text), 'no heaviest month when every month is alike');
  assert.ok(!/\b(too|good|bad|should|well done|careful|worry)\b/i.test(text), 'no verdicts');
  assert.deepEqual(observations({ ...p, months: months.slice(0, 2) }, []), [
    'There is less than two months of history: trends appear once more months are in.',
  ]);
});

test('balance trend: the month average takes the payday spike out and gives the change per month', async () => {
  const { buildTrend, movingAverage } = await import('../src/trend.js');
  assert.deepEqual(movingAverage([3, 6, 9, 12], 3), [null, null, 6, 9]);
  // A salary of 3000 every 30 days, 100 a day spent, and 10 a day lost on top of that: the level sinks 300 a month.
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10) as never;
  const bal = (i: number) => 500_000 + (30 - (i % 30)) * 10_000 - i * 1_000;
  const history = Array.from({ length: 151 }, (_, i) => ({ date: day(i), balance: bal(i) }));
  const projection = Array.from({ length: 91 }, (_, i) => ({ date: day(150 + i), balance: bal(150 + i) }));
  const t = buildTrend(history, projection);
  assert.equal(t.monthsBack, 3);
  assert.equal(t.perMonth, -30_000);
  assert.equal(t.aheadPerMonth, -30_000);
  assert.equal(t.days.filter((d) => d.ahead).length, 90);
  assert.equal(t.days.find((d) => d.ahead)!.date, day(151));
  // The daily balance swings by 3000; the average moves by 10 a day.
  const avgs = t.days.map((d) => d.average).filter((v): v is number => v != null);
  assert.ok(Math.max(...avgs.slice(1).map((v, i) => Math.abs(v - avgs[i]))) <= 1_000);
  // With less than a month of history there is no trend yet.
  assert.equal(buildTrend(history.slice(0, 20), []).averageNow, null);
});

test('care: a score per question with two sides, from facts, characteristics, and groups against the average', async () => {
  const { scoreFacts, buckets, QUESTIONS } = await import('../src/care.js');
  const good = {
    historyDays: 700,
    incomeReason: 'one_monthly' as const,
    incomePerMonth: 300_000,
    spendingPerMonth: 250_000,
    fixedPerMonth: 150_000,
    freeToSpend: 40_000,
    buffer: 20_000,
    lowPoint: 60_000,
    daysBelowZero: 0,
    spent90: 700_000,
    uncategorised90: 0,
    unknownMerchant90: 0,
    patterns: 12,
    certainty: 1,
    missed: 0,
    trendPerMonth: 5_000,
    savingsTarget: 10,
    goals: 2,
    goalsOnPace: 2,
    budgets: 1,
    budgetsWithin: 1,
    nudges30: 4,
    expiredConsents: 0,
    payments90: 200,
    corrected90: 0,
    recurringSeen: 40,
    recurringAsExpected: 40,
    spentThisMonth: 100_000,
    usualThisMonth: 110_000,
    nudgesFollowed90: 3,
    nudgesDismissed90: 0,
    nudgesHelpful90: 0,
    nudgesUnhelpful90: 0,
    incomeMonths: 6,
    rulesMuted: 0,
    loans: 0,
    loansOwnFigures: 0,
    loanPaymentsPerMonth: 0,
    sharesOpen: 0,
    sharesOverdue: 0,
    sharesPaid: 0,
    sharesRecognised: 0,
    requestsOverdue: 0,
    plans: 1,
    rent: 300_000,
    mortgage: 0,
    children: 0,
    savings: 500_000,
    otherBanks: 0,
  };
  const a = scoreFacts(good);
  assert.equal(a.total, 100);
  assert.equal(a.label, 'Well arranged');
  assert.deepEqual([a.answer, a.outcome], [100, 100]);
  assert.equal(
    QUESTIONS.reduce((s, q) => s + q.weight, 0),
    100,
  );
  // No loan and nothing shared: those questions are left out, not counted as zero or as full marks.
  const whole = (c: typeof a, k: string) => c.parts.find((p) => p.key === k)!;
  assert.deepEqual([whole(a, 'owe').score, whole(a, 'square').score], [null, null]);
  assert.deepEqual(a.traits, {
    income: 'One monthly income',
    level: 'Over €2,500',
    housing: 'Pays rent',
    children: 'No costs for children',
    savings: 'Has savings',
    fixed: '40 to 60% of income',
    history: '6 months or more',
    banks: 'All accounts here',
  });
  // Running short, half of the spending unrecognised, no goal or budget, a flood of nudges.
  const b = scoreFacts({
    ...good,
    incomeReason: 'none',
    incomeMonths: 0,
    freeToSpend: -5_000,
    buffer: 0,
    lowPoint: -30_000,
    daysBelowZero: 12,
    uncategorised90: 350_000,
    unknownMerchant90: 350_000,
    trendPerMonth: -40_000,
    spendingPerMonth: 320_000,
    goals: 0,
    goalsOnPace: 0,
    budgets: 0,
    budgetsWithin: 0,
    nudges30: 40,
    missed: 2,
    savings: 0,
    rent: 0,
  });
  const part = (c: typeof b, k: string) => c.parts.find((p) => p.key === k)!.score;
  assert.equal(part(b, 'spend'), 43); // no income pattern (0), worked out (100), negative (30)
  assert.deepEqual([whole(b, 'spend').answer, whole(b, 'spend').outcome], [50, 30]);
  assert.equal(part(b, 'short'), 25); // the prediction is there (100); no buffer, a dip and days below zero (0)
  assert.deepEqual([whole(b, 'short').answer, whole(b, 'short').outcome], [50, 0]);
  assert.equal(part(b, 'where'), 33); // half unrecognised (0, 0); nothing had to be corrected (100)
  assert.equal(part(b, 'goals'), 0);
  assert.equal(part(b, 'calm'), 55); // a flood (20), all followed (100), nothing silenced (100), two left open (0)
  // The two sides apart: a falling balance is the user's outcome, the app still showed it.
  const sliding = scoreFacts({ ...good, trendPerMonth: -40_000, spendingPerMonth: 320_000 });
  assert.equal(whole(sliding, 'ahead').answer, 100);
  assert.ok(whole(sliding, 'ahead').outcome! < 50);
  assert.equal(sliding.answer, 100);
  assert.ok(sliding.outcome! < 100 && sliding.total < 100);
  // Spending in hand works without a budget: a proposal is ready, and this month is held against a usual one.
  const noBudget = scoreFacts({ ...good, budgets: 0, budgetsWithin: 0, spentThisMonth: 137_500 });
  assert.deepEqual(
    whole(noBudget, 'grip').indicators.map((i) => i.points),
    [60, 50, null],
  );
  // What reached the user: corrected categories, predictions that did not hold, nudges put away, silenced rules.
  const unheard = scoreFacts({
    ...good,
    corrected90: 10,
    recurringAsExpected: 34,
    nudgesFollowed90: 1,
    nudgesDismissed90: 3,
    rulesMuted: 3,
  });
  assert.equal(whole(unheard, 'where').indicators[2].points, 50);
  assert.equal(whole(unheard, 'coming').indicators[2].points, 50);
  assert.deepEqual(
    whole(unheard, 'calm')
      .indicators.slice(1, 3)
      .map((i) => i.points),
    [25, 40],
  );
  // The three questions of young adults: a loan, shared costs, a step that is planned.
  const young = scoreFacts({
    ...good,
    loans: 2,
    loansOwnFigures: 1,
    loanPaymentsPerMonth: 45_000,
    sharesOpen: 2,
    sharesOverdue: 1,
    sharesPaid: 2,
    sharesRecognised: 2,
    requestsOverdue: 1,
    plans: 0,
  });
  assert.deepEqual([whole(young, 'owe').answer, whole(young, 'owe').outcome], [50, 70]); // 15% of income
  assert.deepEqual([whole(young, 'square').answer, whole(young, 'square').outcome], [100, 63]); // 3 of 4 in time; 1 overdue request
  assert.deepEqual([whole(young, 'afford').answer, whole(young, 'afford').outcome], [50, null]);
  assert.ok(whole(young, 'afford').indicators.every((i) => i.side === 'answer' || i.side === 'outcome'));
  assert.equal(b.label, 'Needs attention');
  assert.equal(b.traits.housing, 'No housing costs');
  // Nothing to judge yet is left out of the score instead of counting as zero or as full marks.
  const empty = scoreFacts({
    ...good,
    historyDays: 0,
    spent90: 0,
    patterns: 0,
    trendPerMonth: null,
    incomePerMonth: 0,
    spendingPerMonth: 0,
    fixedPerMonth: 0,
    incomeReason: 'none',
    incomeMonths: 0,
    payments90: 0,
    recurringSeen: 0,
    recurringAsExpected: 0,
    usualThisMonth: null,
  });
  assert.equal(part(empty, 'where'), null);
  assert.equal(part(empty, 'coming'), null);
  assert.equal(part(empty, 'ahead'), null);
  assert.equal(empty.traits.level, 'No income seen');
  // Groups: share of users, score against the average, and the question where the group trails everyone.
  const g = buckets([a, a, a, b]);
  assert.equal(g.average, Math.round((300 + b.total) / 4));
  const none = g.improve.find((x) => x.trait === 'savings')!;
  assert.deepEqual([none.value, none.users, none.share, none.score], ['No savings', 1, 25, b.total]);
  assert.ok(none.weakest && QUESTIONS.some((q) => q.question === none.weakest));
  assert.ok(g.well.some((x) => x.value === 'Has savings' && x.share === 75 && x.difference > 0));
  assert.ok(
    !g.well.concat(g.improve).some((x) => x.trait === 'children'),
    'a characteristic everyone shares is not listed',
  );
});

test('bill cover: finds the payments that do not fit and what can be done about each', async () => {
  const { assessBills } = await import('../src/cover.js');
  const items = [
    { key: 'rent', accountId: 'main', date: '2026-12-12', amount: -120_000, name: 'Rent' },
    { key: 'salary', accountId: 'main', date: '2026-12-14', amount: 300_000, name: 'Salary' },
    { key: 'gym', accountId: 'main', date: '2026-12-13', amount: -3_000, name: 'Gym' },
    { key: 'other', accountId: 'elsewhere', date: '2026-12-12', amount: -999_999, name: 'Not a spending account' },
  ];
  const accounts = [{ id: 'main', balance: 100_000 }];
  // Covered: only what is missing is moved, and the payments after it count on it.
  const on = assessBills({ accounts, items, enabled: true, source: { id: 'save', balance: 22_000 } });
  assert.deepEqual(
    on.map((s) => [s.key, s.amount, s.short, s.action, s.why]),
    [
      ['rent', 120_000, 20_000, 'cover', undefined],
      ['gym', 3_000, 3_000, 'none', 'insufficient'],
    ],
  );
  // The source is used up in date order: the second bill finds too little left.
  assert.equal(
    assessBills({ accounts, items, enabled: true, source: { id: 'save', balance: 23_000 } }).every(
      (s) => s.action === 'cover',
    ),
    true,
  );
  // Not possible, each with its reason.
  assert.deepEqual(
    assessBills({ accounts, items, enabled: false, source: { id: 'save', balance: 1e9 } }).map((s) => s.why),
    ['off', 'off'],
  );
  assert.deepEqual(
    assessBills({ accounts, items, enabled: true, source: null }).map((s) => s.why),
    ['no_account', 'no_account'],
  );
  assert.deepEqual(
    assessBills({ accounts, items, enabled: true, source: { id: 'main', balance: 100_000 } }).map((s) => s.why),
    ['same_account', 'same_account'],
  );
  // A bill that is not covered leaves the account below zero; the next bill is short by its own amount, no more.
  assert.deepEqual(
    assessBills({ accounts, items, enabled: false, source: null }).map((s) => s.short),
    [20_000, 3_000],
  );
  // Money that fits is nothing to report; income that arrives first counts.
  assert.deepEqual(
    assessBills({ accounts: [{ id: 'main', balance: 130_000 }], items, enabled: true, source: null }),
    [],
  );
  assert.deepEqual(
    assessBills({
      accounts: [{ id: 'main', balance: 0 }],
      items: [items[1], { ...items[0], date: '2026-12-15' }],
      enabled: true,
      source: null,
    }),
    [],
  );
});

test('openapi: every route of the backend is described in docs/openapi.yaml, and nothing else', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const src = new URL('../src/', import.meta.url);
  const inCode = new Set<string>();
  // Routes may live in a folder of src, such as src/camunda.
  for (const f of (readdirSync(src, { recursive: true }) as string[]).filter((n) => n.endsWith('.ts'))) {
    const text = readFileSync(new URL(f, src), 'utf8');
    // `web` is the app with the contract's types (api.ts).
    for (const m of text.matchAll(/\b(?:api|app|web)\.(get|post|put|patch|delete)\(\s*'([^']+)'/g))
      inCode.add(`${m[1]} ${m[2].replace(/:(\w+)/g, '{$1}')}`);
  }
  // The two feeds for announced payments share one handler with the path filled in.
  for (const p of ['direct-debits', 'payment-orders']) inCode.add(`post /api/feeds/${p}`);
  const described = new Set<string>();
  let path = '',
    inPaths = false;
  for (const line of readFileSync(new URL('../../../docs/openapi.yaml', import.meta.url), 'utf8').split('\n')) {
    if (/^\S/.test(line)) inPaths = line.startsWith('paths:');
    if (!inPaths) continue;
    const p = /^ {2}(\/\S*):$/.exec(line),
      m = /^ {4}(get|post|put|patch|delete):$/.exec(line);
    if (p) path = p[1];
    else if (m) described.add(`${m[1]} ${path}`);
  }
  assert.deepEqual([...inCode].filter((r) => !described.has(r)).sort(), [], 'routes missing from docs/openapi.yaml');
  assert.deepEqual(
    [...described].filter((r) => !inCode.has(r)).sort(),
    [],
    'described in docs/openapi.yaml but not in the code',
  );
});

test('payments: an IBAN is checked on its form, its length per country and its check digits', async () => {
  const { checkIban, formatIban } = await import('../src/payments.js');
  assert.deepEqual(checkIban('nl91 abna 0417 1643 00'), { ok: true, iban: 'NL91ABNA0417164300' });
  assert.equal(checkIban('NL18DEMO0123456781').ok, true);
  assert.equal(checkIban('NL91ABNA0417164301').ok, false, 'one digit off');
  assert.equal(checkIban('NL91ABNA041716430').ok, false, 'too short for NL');
  assert.equal(
    checkIban('NL00DEMO0000000001').ok,
    false,
    'the made-up account numbers of the example data have no valid check digits',
  );
  assert.equal(checkIban('1234').ok, false);
  assert.equal(checkIban('').ok, false);
  assert.equal(checkIban('BE68539007547034').ok, true);
  assert.equal(formatIban('NL91ABNA0417164300'), 'NL91 ABNA 0417 1643 00');
});

test('payments: names are compared as the name check of a bank does', async () => {
  const { compareNames } = await import('../src/payments.js');
  assert.equal(compareNames('Sportclub de Kade', 'Sportclub De Kade'), 'match');
  assert.equal(
    compareNames('Huisartsenpraktijk Oost', 'Huisartsenpraktijk Oost B.V.'),
    'match',
    'legal forms do not count',
  );
  assert.equal(compareNames('José Pérez', 'Jose Perez'), 'match', 'nor do accents');
  assert.equal(compareNames('Jan de Vries', 'J. de Vries'), 'close_match', 'an initial for a first name');
  assert.equal(compareNames('J de Vires', 'J. de Vries'), 'close_match', 'a small typing error');
  assert.equal(compareNames('Huisarts Oost', 'Huisartsenpraktijk Oost B.V.'), 'close_match');
  assert.equal(compareNames('Piet Bakker', 'J. de Vries'), 'no_match');
  assert.equal(compareNames('', 'J. de Vries'), 'no_match');
});

test('scheduled payments: a schedule is read with every refusal as a sentence', async () => {
  const { readSchedule } = await import('../src/scheduled.js');
  const today = '2026-12-13';
  assert.equal(readSchedule(undefined, today), null, 'no schedule: now');
  assert.equal(readSchedule({ start: today }, today), null, 'today, once: now');
  assert.deepEqual(readSchedule({ start: '2026-12-20' }, today), { start: '2026-12-20', cadence: null, end: null });
  assert.deepEqual(
    readSchedule({ start: today, cadence: 'monthly', end: '2027-06-13' }, today),
    { start: today, cadence: 'monthly', end: '2027-06-13' },
    'today, repeating: scheduled',
  );
  assert.deepEqual(
    readSchedule({ start: '2026-12-20', cadence: 'once', end: '2027-01-01' }, today),
    { start: '2026-12-20', cadence: null, end: null },
    'once has no last date',
  );
  for (const [v, field] of [
    [{ start: '2026-12-12' }, 'when'],
    [{ start: '2028-01-01' }, 'when'],
    [{ start: 'soon' }, 'when'],
    [{ start: '2026-12-20', cadence: 'daily' }, 'when'],
    [{ start: '2026-12-20', cadence: 'weekly', end: '2026-12-19' }, 'when'],
  ] as const) {
    const r = readSchedule(v, today) as { error: string; field: string };
    assert.equal(r.field, field);
    assert.match(r.error, /^[A-Z].+[a-z,]/);
  }
});

test('mortgages: the facts give what is left, the split of a payment and the payment after the fixed rate', async () => {
  const { annuity, monthsToRepay, mortgageView, exampleMortgage, readMortgageFacts } =
    await import('../src/mortgage.js');
  const { mortgageChanges, looksLikeMortgage } = await import('../src/products.js');
  const { applyChange } = await import('../src/forecast.js');
  // €430,000 over 30 years at 1.90% costs €1,567.95 a month.
  assert.equal(Math.round(annuity(43_000_000, 1.9, 360)), 156_795);
  assert.equal(monthsToRepay(43_000_000, 1.9, 156_795), 360);
  assert.equal(monthsToRepay(43_000_000, 5, 150_000), null, 'a payment below the interest never repays');
  const f = { balance: 37_615_500, ratePct: 1.9, fixedUntil: '2027-03-01', homeValue: 46_500_000 };
  const v = mortgageView(f, 156_795, '2027-01-01', '2026-12-13');
  assert.equal(v.interest, 59_558);
  assert.equal(v.repayment, 156_795 - 59_558);
  assert.equal(v.ltv, 81);
  assert.equal(v.equity, 46_500_000 - 37_615_500);
  assert.ok(v.monthsLeft! > 300 && v.monthsLeft! < 310, String(v.monthsLeft));
  assert.equal(v.newRateIsExample, true);
  assert.ok(v.change! > 30_000 && v.change! < 40_000, `about €350 more: ${v.change}`);
  // Two payments (January and February) are still at the old rate.
  assert.ok(v.balanceAtRateEnd < f.balance && v.balanceAtRateEnd > f.balance - 2 * 100_000);
  const ch = mortgageChanges(f, 156_795, '2027-01-01', '2026-12-13');
  assert.deepEqual(
    ch.map((c) => c.kind),
    ['rate', 'payoff'],
  );
  assert.equal(ch[0].from, '2027-03-01');
  assert.equal(ch[1].amount, 0, 'nothing to pay once it is paid off');
  const items = applyChange(
    [
      {
        seriesId: 's',
        accountId: 'a',
        date: '2027-02-01',
        amount: -156_795,
        min: 156_795,
        max: 156_795,
        certainty: 0.9,
        status: 'expected',
      },
      {
        seriesId: 's',
        accountId: 'a',
        date: '2027-03-01',
        amount: -156_795,
        min: 156_795,
        max: 156_795,
        certainty: 0.9,
        status: 'expected',
      },
    ],
    ch,
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].amount, -156_795);
  assert.equal(items[1].amount, -v.newPayment!);
  assert.equal(items[1].certainty, 0.5);
  assert.match(items[1].note!, /estimate/);
  // A fixed rate that has ended changes nothing until the user enters the new rate.
  assert.equal(mortgageView({ ...f, fixedUntil: '2026-12-01' }, 156_795, '2027-01-01', '2026-12-13').newPayment, null);
  // Example figures fit the payment: 1.9% with 306 months to go.
  const ex = exampleMortgage(156_795, '2026-12-13');
  assert.equal(ex.fixedUntil, '2027-03-01');
  assert.equal(monthsToRepay(ex.balance, ex.ratePct, 156_795), 306);
  assert.throws(
    () => readMortgageFacts({ balance: 0, ratePct: 2, fixedUntil: '2027-01-01' }, '2026-12-13'),
    /Still to repay/,
  );
  assert.throws(
    () => readMortgageFacts({ balance: 100, ratePct: 22, fixedUntil: '2027-01-01' }, '2026-12-13'),
    /between 0 and 15/,
  );
  assert.throws(
    () => readMortgageFacts({ balance: 100, ratePct: 2, fixedUntil: '2027-02-30' }, '2026-12-13'),
    /fixed until/,
  );
  assert.deepEqual(readMortgageFacts({ balance: 100, ratePct: 2.345, fixedUntil: '2027-01-01' }, '2026-12-13'), {
    type: 'annuity',
    balance: 100,
    ratePct: 2.35,
    fixedUntil: '2027-01-01',
    homeValue: null,
    newRatePct: null,
  });
  assert.equal(looksLikeMortgage({ direction: 'out', name: 'Hypotheekbank Nederland' }), true);
  assert.equal(looksLikeMortgage({ direction: 'in', name: 'Hypotheekbank Nederland' }), false);
  assert.equal(looksLikeMortgage({ direction: 'out', name: 'Woonstad Housing' }), false);
});

test('savings mortgage: interest only on the loan, the rest grows in the blocked savings that pay it off at the target date', async () => {
  const { savingsMortgageView, exampleSavingsMortgage, readMortgageFacts, grow, viewOf } =
    await import('../src/mortgage.js');
  const { mortgageChanges } = await import('../src/products.js');
  const { applyChange } = await import('../src/forecast.js');
  const t = '2026-12-13';
  // €200,000 loan at 4% (€666.67 interest) and a payment of €1,000: €333.33 a month into savings at 4%.
  const f = {
    type: 'savings' as const,
    balance: 20_000_000,
    ratePct: 4,
    fixedUntil: '2029-01-01',
    homeValue: 40_000_000,
    savings: { balance: 8_000_000, ratePct: 4, target: 20_000_000, targetDate: '2036-12-01' },
  };
  const v = savingsMortgageView(f, 100_000, '2027-01-01', t);
  const sv = v.savings!;
  assert.equal(v.interest, 66_667);
  assert.equal(sv.deposit, 33_333);
  assert.equal(sv.monthsToTarget, 120, 'January 2027 up to December 2036');
  assert.equal(sv.projected, Math.round(grow(8_000_000, 33_333, 4, 120)));
  assert.equal(sv.earned, 26_667);
  assert.equal(sv.netCost, 66_667 - 26_667);
  assert.equal(v.ltv, 30, 'loan minus savings, against the home');
  // €80,000 at 4% for ten years is about €119,000; €333 a month adds about €49,000: about €32,000 short.
  assert.ok(sv.shortfall > 3_000_000 && sv.shortfall < 3_400_000, String(sv.shortfall));
  assert.equal(sv.loanLeft, 20_000_000 - sv.projected);
  assert.equal(v.payoffDate, null, 'not paid off when the savings fall short');
  assert.equal(
    Math.round(grow(8_000_000, sv.depositNeeded, 4, 120) / 10_000),
    2_000,
    'the deposit needed reaches the target',
  );
  // The rate ends before the target: only the interest changes, the deposit stays.
  assert.equal(v.newPayment, Math.round((20_000_000 * 3.8) / 1200) + 33_333);
  const ch = mortgageChanges(f, 100_000, '2027-01-01', t);
  assert.deepEqual(
    ch.map((c) => c.kind),
    ['rate', 'payoff'],
  );
  assert.equal(ch[1].from, '2037-01-01');
  assert.equal(ch[1].amount, Math.round((sv.loanLeft * 3.8) / 1200), 'interest on what is left, at the new rate');
  // At the payout the deposit stops, and the interest on what the savings paid off.
  assert.equal(sv.payoutFrom, '2037-01-01');
  assert.equal(sv.interestBefore, Math.round((20_000_000 * 3.8) / 1200));
  assert.equal(sv.paymentBefore, sv.interestBefore + 33_333);
  assert.equal(sv.depositStops, 33_333);
  assert.equal(sv.interestStops, sv.interestBefore - sv.paymentAfter);
  assert.match(ch[1].note, /deposit stops and the interest drops by/);
  // On track: the payment stops after the target date.
  const ok = savingsMortgageView({ ...f, savings: { ...f.savings, balance: 13_000_000 } }, 100_000, '2027-01-01', t);
  assert.ok(ok.savings!.shortfall <= 0);
  assert.equal(ok.payoffDate, '2036-12-01');
  const items = applyChange(
    [
      {
        seriesId: 's',
        accountId: 'a',
        date: '2036-12-01',
        amount: -100_000,
        min: 100_000,
        max: 100_000,
        certainty: 0.9,
        status: 'expected',
      },
      {
        seriesId: 's',
        accountId: 'a',
        date: '2037-01-01',
        amount: -100_000,
        min: 100_000,
        max: 100_000,
        certainty: 0.9,
        status: 'expected',
      },
    ],
    mortgageChanges(
      { ...f, fixedUntil: '2040-01-01', savings: { ...f.savings, balance: 13_000_000 } },
      100_000,
      '2027-01-01',
      t,
    ),
  );
  assert.equal(items.length, 1, 'no payment after the savings paid off the loan');
  assert.match(
    mortgageChanges({ ...f, savings: { ...f.savings, balance: 13_000_000 } }, 100_000, '2027-01-01', t)[1].note,
    /deposit and €\d[\d,]* interest stop/,
  );
  // A payment moved to the 3rd by a weekend still counts as the month after the payout.
  assert.equal(
    applyChange(
      [
        {
          seriesId: 's',
          accountId: 'a',
          date: '2037-01-02',
          amount: -100_000,
          min: 100_000,
          max: 100_000,
          certainty: 0.9,
          status: 'expected',
        },
      ],
      mortgageChanges({ ...f, savings: { ...f.savings, balance: 13_000_000 } }, 100_000, '2027-01-04', t),
    ).length,
    0,
  );
  // Example figures fit the payment and are on track.
  const ex = exampleSavingsMortgage(100_000, t);
  const exv = viewOf(ex, 100_000, '2027-01-01', t).savings!;
  assert.ok(Math.abs(exv.shortfall) < ex.balance * 0.01, `on track: ${exv.shortfall}`);
  // Reading: every wrong fact names its field.
  const base = { type: 'savings', balance: 100_000, ratePct: 3, fixedUntil: '2028-01-01' };
  const bad = (savings: object) => {
    try {
      readMortgageFacts({ ...base, savings }, t);
      return null;
    } catch (e) {
      return (e as { field: string }).field;
    }
  };
  assert.equal(bad({ balance: -1, ratePct: 3, target: 100_000, targetDate: '2030-01-01' }), 'savings.balance');
  assert.equal(bad({ balance: 0, ratePct: 16, target: 100_000, targetDate: '2030-01-01' }), 'savings.ratePct');
  assert.equal(bad({ balance: 0, ratePct: 3, target: 0, targetDate: '2030-01-01' }), 'savings.target');
  assert.equal(bad({ balance: 200_000, ratePct: 3, target: 100_000, targetDate: '2030-01-01' }), 'savings.balance');
  assert.equal(bad({ balance: 0, ratePct: 3, target: 100_000, targetDate: '2026-12-13' }), 'savings.targetDate');
  assert.equal(
    readMortgageFacts({ ...base, savings: { balance: 0, ratePct: 3, target: 100_000, targetDate: '2030-01-01' } }, t)
      .savings!.target,
    100_000,
  );
  assert.throws(() => readMortgageFacts({ ...base, type: 'balloon' }, t), /annuity, linear, interest_only or savings/);
});

test('linear and interest-only mortgages: a payment that falls every month, and a loan due at once', async () => {
  const { linearMortgageView, interestOnlyView, examplesFor, readMortgageFacts, viewOf } =
    await import('../src/mortgage.js');
  const { mortgageChanges } = await import('../src/products.js');
  const { applyChange } = await import('../src/forecast.js');
  const t = '2026-12-13';
  // Linear: €240,000 at 3%, €1,000 repayment a month plus €600 interest makes €1,600 now.
  const lf = {
    type: 'linear' as const,
    balance: 24_000_000,
    ratePct: 3,
    fixedUntil: '2027-06-01',
    homeValue: 30_000_000,
  };
  const lv = linearMortgageView(lf, 160_000, '2027-01-01', t);
  assert.equal(lv.interest, 60_000);
  assert.equal(lv.repayment, 100_000);
  assert.equal(lv.monthsLeft, 240);
  assert.equal(lv.payoffDate, '2046-12-01');
  assert.equal(lv.monthlyDrop, 250, 'each month €2.50 less interest');
  // Five payments (January to May) before the rate ends: €235,000 left, at 3.8% €744.17 interest.
  assert.equal(lv.balanceAtRateEnd, 23_500_000);
  assert.equal(lv.newPayment, Math.round(100_000 + (23_500_000 * 3.8) / 1200));
  const lch = mortgageChanges(lf, 160_000, '2027-01-01', t);
  assert.equal(lch[0].from, '2027-02-01');
  assert.equal(lch[0].amount, 159_750);
  assert.equal(lch.filter((c) => c.kind === 'rate').length, 1);
  assert.equal(lch.find((c) => c.kind === 'rate')!.from, '2027-06-01');
  const litems = applyChange(
    [1, 2, 3].map((m) => ({
      seriesId: 's',
      accountId: 'a',
      date: `2027-0${m}-01`,
      amount: -160_000,
      min: 160_000,
      max: 160_000,
      certainty: 0.9,
      status: 'expected' as const,
    })),
    lch,
  );
  assert.deepEqual(
    litems.map((i) => i.amount),
    [-160_000, -159_750, -159_500],
  );
  // Interest only: €300,000 at 3.2% is €800 a month; due at once on 1 Jan 2047.
  const io = {
    type: 'interest_only' as const,
    balance: 30_000_000,
    ratePct: 3.2,
    fixedUntil: '2031-12-01',
    endDate: '2046-12-01',
  };
  const iv = interestOnlyView(io, 80_000, '2027-01-01', t);
  assert.equal(iv.interest, 80_000);
  assert.equal(iv.repayment, 0);
  assert.equal(iv.interestOnly!.monthsToEnd, 240);
  assert.equal(iv.interestOnly!.saveMonthly, 125_000);
  assert.equal(iv.newPayment, Math.round((30_000_000 * 3.8) / 1200));
  const ich = mortgageChanges(io, 80_000, '2027-01-01', t);
  assert.deepEqual(
    ich.map((c) => c.kind),
    ['rate', 'balloon', 'payoff'],
  );
  assert.equal(ich[1].from, '2046-12-01');
  assert.equal(ich[1].amount, 30_000_000 + Math.round((30_000_000 * 3.8) / 1200), "the loan and that month's interest");
  const items = applyChange(
    ['2046-11-01', '2046-12-03', '2047-01-02'].map((date) => ({
      seriesId: 's',
      accountId: 'a',
      date,
      amount: -80_000,
      min: 80_000,
      max: 80_000,
      certainty: 0.9,
      status: 'expected' as const,
    })),
    ich,
  );
  assert.equal(items.length, 2, 'nothing after the loan is repaid');
  assert.equal(items[1].amount, -ich[1].amount);
  // Without an end date: interest for as long as the loan runs.
  const forever = interestOnlyView({ ...io, endDate: null }, 80_000, '2027-01-01', t);
  assert.equal(forever.payoffDate, null);
  assert.equal(mortgageChanges({ ...io, endDate: null }, 80_000, '2027-01-01', t).length, 1);
  // Reading.
  assert.equal(
    readMortgageFacts(
      { type: 'interest_only', balance: 100, ratePct: 3, fixedUntil: '2028-01-01', endDate: '2040-01-01' },
      t,
    ).endDate,
    '2040-01-01',
  );
  assert.equal(
    readMortgageFacts({ type: 'interest_only', balance: 100, ratePct: 3, fixedUntil: '2028-01-01' }, t).endDate,
    null,
  );
  assert.throws(
    () =>
      readMortgageFacts(
        { type: 'interest_only', balance: 100, ratePct: 3, fixedUntil: '2028-01-01', endDate: '2026-01-01' },
        t,
      ),
    /Repaid at once/,
  );
  assert.equal(
    readMortgageFacts({ type: 'linear', balance: 100, ratePct: 3, fixedUntil: '2028-01-01' }, t).type,
    'linear',
  );
  // The examples fit the payment.
  const ex = examplesFor(160_000, t);
  assert.ok(Math.abs(viewOf(ex.linear, 160_000, '2027-01-01', t).monthsLeft! - 306) <= 2);
  assert.ok(Math.abs(viewOf(ex.interest_only, 160_000, '2027-01-01', t).interest - 160_000) < 100);
  assert.equal(ex.interest_only.endDate, '2046-12-01');
});

test('payment requests: a split is read with every refusal as a sentence, and names fit as a bank gives them', async () => {
  const { readSplit, nameFits } = await import('../src/shares.js');
  const t = '2026-12-13';
  const ok = readSplit(
    {
      shares: [
        { name: ' Sam  ', amount: 2500 },
        { name: 'Noor', amount: 2500, iban: 'nl91 abna 0417 1643 00' },
      ],
      expectedOn: '2026-12-20',
      note: ' Dinner ',
    },
    7500,
    t,
  );
  assert.deepEqual(ok, {
    shares: [
      { name: 'Sam', amount: 2500, iban: null },
      { name: 'Noor', amount: 2500, iban: 'NL91ABNA0417164300' },
    ],
    expectedOn: '2026-12-20',
    note: 'Dinner',
  });
  assert.equal(
    readSplit({ shares: [{ name: 'Sam', amount: 7500 }], expectedOn: t }, 7500, t).shares.length,
    1,
    'paid entirely for someone else',
  );
  assert.throws(() => readSplit({ shares: [], expectedOn: t }, 7500, t), /at least one person/);
  assert.throws(
    () =>
      readSplit(
        {
          shares: [
            { name: 'Sam', amount: 5000 },
            { name: 'Noor', amount: 5000 },
          ],
          expectedOn: t,
        },
        7500,
        t,
      ),
    /more than the €75.00/,
  );
  assert.throws(
    () => readSplit({ shares: [{ name: '', amount: 5 }], expectedOn: t }, 7500, t),
    /Person 1: give a name/,
  );
  assert.throws(() => readSplit({ shares: [{ name: 'Sam', amount: 0 }], expectedOn: t }, 7500, t), /Sam: the amount/);
  assert.throws(
    () => readSplit({ shares: [{ name: 'Sam', amount: 5, iban: 'NL00ABNA0417164300' }], expectedOn: t }, 7500, t),
    /^Error: Sam: /,
  );
  assert.throws(
    () => readSplit({ shares: [{ name: 'Sam', amount: 5 }], expectedOn: '2026-12-12' }, 7500, t),
    /Expected back by/,
  );
  assert.equal(nameFits('Sam', 'Sam de Jong'), true);
  assert.equal(nameFits('Sam de Jong', 'S. de Jong'), true);
  assert.equal(nameFits('S de Jong', 'SAM DE JONG'), true);
  assert.equal(nameFits('Noor', 'Tikkie Sam de Jong via Tikkie'), false);
  assert.equal(nameFits('Sam', null), false);
});

test('pattern details: purpose and last payment, and the forecast stops after it', () => {
  const t = '2026-12-13';
  assert.deepEqual(readDetails({ purpose: '  Solar   panels ', endDate: '2035-10-01' }, t), {
    purpose: 'Solar panels',
    endDate: '2035-10-01',
  });
  assert.deepEqual(readDetails({ purpose: '' }, t), { purpose: null }, 'empty clears it; endDate untouched');
  assert.deepEqual(readDetails({ endDate: null }, t), { endDate: null });
  assert.deepEqual(readDetails({}, t), {});
  assert.throws(() => readDetails({ purpose: 'x'.repeat(61) }, t), /at most 60/);
  assert.throws(() => readDetails({ purpose: 5 }, t), /must be text/);
  for (const bad of ['2026-12-12', '2026-02-30', 'soon', '2067-01-01'])
    assert.throws(() => readDetails({ endDate: bad }, t), /from today up to 40 years/, bad);
  assert.equal(readDetails({ endDate: t }, t).endDate, t, 'today is fine');
  const items = [{ date: '2027-01-28' }, { date: '2027-02-28' }, { date: '2027-03-28' }];
  assert.deepEqual(
    untilEnd(items, '2027-02-28').map((i) => i.date),
    ['2027-01-28', '2027-02-28'],
    'the end date itself still counts',
  );
  assert.equal(untilEnd(items, null).length, 3);
});

test('an investment value is checked, and the earlier one goes into the history', async () => {
  const { readInvestmentFacts, exampleFrom, looksLikeInvestment, InvestmentError } =
    await import('../src/investments.js');
  const t = '2026-12-13' as never;
  assert.deepEqual(
    readInvestmentFacts({}, t),
    { value: null, valueOn: null, history: [] },
    'no value yet: the deposits alone',
  );
  const first = readInvestmentFacts({ value: 742_000, valueOn: '2026-12-01' }, t);
  assert.deepEqual(first, { value: 742_000, valueOn: '2026-12-01', history: [] });
  const next = readInvestmentFacts({ value: 760_000, valueOn: '2026-12-13' }, t, first);
  assert.deepEqual(next.history, [{ on: '2026-12-01', value: 742_000 }], 'the earlier value is kept');
  assert.deepEqual(
    readInvestmentFacts({ value: 1, valueOn: '2026-12-13' }, t, { ...first, funds: [{ fund: 'world', weight: 100 }] })
      .funds,
    [{ fund: 'world', weight: 100 }],
    'the split of the Investments page stays',
  );
  assert.deepEqual(
    readInvestmentFacts({ value: 750_000, valueOn: '2026-12-01' }, t, first).history,
    [],
    'a new figure for the same day replaces it',
  );
  for (const [facts, field] of [
    [{ value: -1, valueOn: '2026-12-01' }, 'value'],
    [{ value: 12.5, valueOn: '2026-12-01' }, 'value'],
    [{ value: 100 }, 'valueOn'],
    [{ value: 100, valueOn: '2026-12-14' }, 'valueOn'],
    [{ value: 100, valueOn: '2020-01-01' }, 'valueOn'],
  ] as const)
    assert.throws(
      () => readInvestmentFacts(facts, t),
      (e: unknown) => e instanceof InvestmentError && e.field === field,
      JSON.stringify(facts),
    );
  assert.deepEqual(
    exampleFrom(650_000, '2026-12-01' as never),
    { value: 702_000, valueOn: '2026-12-01', history: [] },
    '8% over what was put in up to that day',
  );
  assert.equal(looksLikeInvestment({ direction: 'out', name: 'Flux Beleggen' }), true);
  assert.equal(
    looksLikeInvestment({ direction: 'in', name: 'Flux Beleggen' }),
    false,
    'money coming back is not the plan',
  );
  assert.equal(looksLikeInvestment({ direction: 'out', name: 'Albert Heijn' }), false);
});

test('insurance facts, premium changes and renewals', async () => {
  const { readInsuranceFacts, premiumChanges, nextRenewal, guessCovers, looksLikeInsurance, InsuranceError } =
    await import('../src/insurance.js');
  const t = '2026-12-13' as never;
  assert.deepEqual(
    readInsuranceFacts(
      { covers: ['health', 'health'], deductible: 38500, newPremium: 15995, newFrom: '2027-01-01' },
      t,
    ),
    { covers: ['health'], renewsOn: null, deductible: 38500, newPremium: 15995, newFrom: '2027-01-01' },
  );
  assert.equal(
    readInsuranceFacts({ covers: ['car'], newFrom: '2027-01-01' }, t).newFrom,
    null,
    'no date without a new premium',
  );
  for (const [facts, field] of [
    [{ covers: [] }, 'covers'],
    [{ covers: ['boat'] }, 'covers'],
    [{ covers: ['car'], renewsOn: '2027-02-30' }, 'renewsOn'],
    [{ covers: ['health'], deductible: 1.5 }, 'deductible'],
    [{ covers: ['health'], newPremium: 0, newFrom: '2027-01-01' }, 'newPremium'],
    [{ covers: ['health'], newPremium: 16000 }, 'newFrom'],
    [{ covers: ['health'], newPremium: 16000, newFrom: '2028-06-01' }, 'newFrom'],
  ] as const)
    assert.throws(
      () => readInsuranceFacts(facts, t),
      (e: unknown) => e instanceof InsuranceError && e.field === field,
      JSON.stringify(facts),
    );
  const pay = (date: string, amount: number) => ({ date: date as never, amount: -amount });
  assert.deepEqual(
    premiumChanges([
      pay('2025-11-28', 14495),
      pay('2025-12-28', 14495),
      pay('2026-01-28', 15280),
      pay('2026-02-28', 15280),
    ]),
    [{ on: '2026-01-28', before: 14495, after: 15280, pct: 5.4 }],
  );
  assert.deepEqual(
    premiumChanges([
      pay('2026-01-28', 15280),
      pay('2026-02-28', 15280),
      pay('2026-03-28', 9610),
      pay('2026-04-28', 15280),
      pay('2026-05-28', 15280),
    ]),
    [],
    'a one-off amount is not a change',
  );
  assert.equal(nextRenewal('2025-03-01' as never, t), '2027-03-01', 'rolled forward a year at a time');
  assert.equal(nextRenewal('2029-03-01' as never, t), '2027-03-01', 'and back');
  assert.equal(nextRenewal('2026-12-13' as never, t), '2026-12-13', 'today counts');
  assert.deepEqual(guessCovers({ name: 'Verzekeraar Unie', description: 'WOONPAKKET' }), ['liability', 'contents']);
  assert.deepEqual(guessCovers({ name: 'Zorgzeker' }), ['health']);
  assert.equal(looksLikeInsurance({ direction: 'out', name: 'Verzekeraar Unie' }), true);
  assert.equal(looksLikeInsurance({ direction: 'in', name: 'Verzekeraar Unie' }), false, 'a payout is not a premium');
});

test('loans: facts, what is left after the repayments, the last payment and examples', async () => {
  const {
    readLoanFacts,
    payoff,
    presentValue,
    rollBalance,
    exampleLoan,
    guessLoanKind,
    looksLikeLoan,
    stepDate,
    LoanError,
  } = await import('../src/loans.js');
  const t = '2026-12-13' as never;
  assert.deepEqual(
    readLoanFacts({ kind: 'personal', balance: 496800, ratePct: 7.9, limit: 900000 }, t),
    { kind: 'personal', balance: 496800, balanceOn: t, ratePct: 7.9, limit: null },
    'a limit only for revolving credit',
  );
  assert.equal(readLoanFacts({ kind: 'family', balance: 120000 }, t).ratePct, 0, 'no rate is no interest');
  for (const [facts, field] of [
    [{ kind: 'car', balance: 1 }, 'kind'],
    [{ kind: 'personal' }, 'balance'],
    [{ kind: 'personal', balance: 10.5 }, 'balance'],
    [{ kind: 'personal', balance: 1000, ratePct: 30 }, 'ratePct'],
    [{ kind: 'revolving', balance: 138000, limit: 100000 }, 'limit'],
  ] as const)
    assert.throws(
      () => readLoanFacts(facts, t),
      (e: unknown) => e instanceof LoanError && e.field === field,
      JSON.stringify(facts),
    );
  // €4,968 at 7.9% with €194.90 a month: 28 payments, the last one smaller.
  const p = payoff(496800, 7.9, 19490, 12);
  assert.equal(p.payments, 28);
  assert.ok(p.lastAmount > 0 && p.lastAmount <= 19490);
  assert.equal(
    p.payments! * 19490 - (19490 - p.lastAmount) - 496800,
    p.interest,
    'what is paid is the balance plus the interest',
  );
  assert.equal(payoff(100000, 12, 1000, 12).payments, null, 'a payment that only covers the interest never repays');
  assert.deepEqual(payoff(120000, 0, 10000, 12), { payments: 12, lastAmount: 10000, interest: 0, left: 0 });
  assert.equal(payoff(100000, 0, 10000, 12, 6).left, 40000, 'stopped at an end date, with what is left');
  assert.equal(presentValue(10000, 0, 12), 120000);
  assert.ok(
    Math.abs(payoff(presentValue(8950, 2.9, 106), 2.9, 8950, 12).payments! - 106) <= 1,
    'the present value is repaid in its months',
  );
  const f = { kind: 'personal' as const, balance: 100000, balanceOn: '2026-10-01' as never, ratePct: 12, limit: null };
  assert.equal(
    rollBalance(
      f,
      [
        { date: '2026-09-20' as never, amount: -11000 },
        { date: '2026-10-20' as never, amount: -11000 },
        { date: '2026-11-20' as never, amount: -11000 },
      ],
      12,
    ),
    79900,
    'only the repayments after the balance come off, each less its interest',
  );
  assert.equal(stepDate('2026-12-20' as never, 3, 'monthly'), '2027-03-20');
  assert.equal(stepDate('2026-12-20' as never, 2, 'four_weekly'), '2027-02-14');
  assert.equal(guessLoanKind({ name: 'DUO Student Loan' }), 'study');
  assert.equal(guessLoanKind({ name: 'Warmtefonds', purpose: 'Solar panels' }), 'energy');
  assert.equal(guessLoanKind({ name: 'P De Boer', purpose: 'Paying back my parents' }), 'family');
  assert.equal(guessLoanKind({ name: 'Flexkrediet Noord' }), 'revolving');
  assert.equal(looksLikeLoan({ direction: 'out', name: 'P De Boer', purpose: 'Paying back my parents' }), true);
  assert.equal(
    looksLikeLoan({ direction: 'out', name: 'Creditcard Bank', purpose: 'Krediet' }),
    false,
    'a credit card bill is not a loan',
  );
  assert.equal(looksLikeLoan({ direction: 'in', name: 'KredietBank' }), false);
  assert.deepEqual(exampleLoan({ name: 'Flexkrediet Noord', amount: 5000, cadence: 'monthly' }, t), {
    kind: 'revolving',
    balance: 125000,
    balanceOn: t,
    ratePct: 9.9,
    limit: 250000,
  });
  assert.equal(
    exampleLoan(
      {
        name: 'Mum',
        amount: 15000,
        cadence: 'monthly',
        nextExpected: '2026-12-15' as never,
        endDate: '2027-05-31' as never,
      },
      t,
      'family',
    ).balance,
    90000,
    'the payments up to the end date',
  );
});

test('KEW: the exemption at the payout, and the accrued interest above it', async () => {
  const { kewView, readSavingsTax, exemptionFor, exampleSavingsTax, TaxError } = await import('../src/kew.js');
  const t = '2026-12-13' as never;
  assert.equal(exemptionFor(2026), 207_500_00);
  assert.equal(exemptionFor(2040), 207_500_00, 'a later year gets the latest amount known');
  const tax = (o: object = {}) => ({
    product: 'kew' as const,
    startedOn: '1998-07-01' as never,
    partner: false,
    premiumsPaid: 0,
    exemptionUsed: 0,
    ...o,
  });
  const at = (payout: number, premiums: number, o: object = {}, repays = payout) =>
    kewView(tax({ premiumsPaid: premiums, ...o }), {
      projected: payout,
      paysOff: repays,
      deposit: 0,
      monthsToTarget: 0,
      targetDate: '2026-07-01' as never,
    });
  // The Belastingdienst's examples: €160,000 with €79,500 premiums is within the exemption;
  // €500,000 with €100,000 accrued interest and a partner: (500,000 − 415,000) / 500,000 × 100,000 = €17,000.
  assert.deepEqual([at(160_000_00, 79_500_00).taxFree, at(160_000_00, 79_500_00).taxable], [true, 0]);
  const big = at(500_000_00, 400_000_00, { partner: true });
  assert.deepEqual([big.available, big.interest, big.taxable, big.taxFree], [415_000_00, 100_000_00, 17_000_00, false]);
  assert.equal(
    at(500_000_00, 400_000_00, { partner: true, exemptionUsed: 15_000_00 }).available,
    400_000_00,
    'less what was used before',
  );
  assert.equal(
    at(300_000_00, 200_000_00, {}, 150_000_00).available,
    150_000_00,
    'never more than what the payout repays',
  );
  const round = at(150_056_00, 80_000_00, {}, 150_000_00);
  assert.deepEqual(
    [round.payout, round.taxFree, round.conditions[3].ok],
    [150_000_00, true, true],
    'a projection a little over the loan is the rounding of the deposit',
  );
  const over = at(160_000_00, 80_000_00, {}, 150_000_00);
  assert.deepEqual(
    [over.payout, over.taxFree, over.taxable, over.conditions[3].ok],
    [160_000_00, false, 5_000_00, false],
    'a real surplus is paid out and taxed pro rata',
  );
  const { taxSentence } = await import('../src/products.js');
  assert.equal(taxSentence(null), '', 'no sentence without tax facts');
  assert.match(taxSentence(round), /within the exemption of €150,000/);
  assert.match(taxSentence(big), /about €17,000 of accrued interest .* box 1/);
  assert.match(taxSentence(at(100_000_00, 80_000_00, { startedOn: '2014-01-01' })), /box 3/);
  const late = at(100_000_00, 80_000_00, { startedOn: '2014-03-01' });
  assert.deepEqual(
    [late.eligible, late.taxable, late.conditions[0].ok],
    [false, 20_000_00, false],
    'from 2013 there is no exemption',
  );
  assert.equal(
    at(300_000_00, 0, { premiumsPaid: null }).taxable,
    null,
    'without premiums paid the interest is unknown',
  );
  assert.deepEqual(readSavingsTax({ product: 'sew', startedOn: '2009-05-01', partner: true, premiumsPaid: 100 }, t), {
    product: 'sew',
    startedOn: '2009-05-01',
    partner: true,
    premiumsPaid: 100,
    exemptionUsed: 0,
  });
  assert.equal(readSavingsTax(null, t), null);
  for (const [f, field] of [
    [{ product: 'x', startedOn: '2009-05-01' }, 'savings.tax.product'],
    [{ product: 'kew', startedOn: '2027-01-01' }, 'savings.tax.startedOn'],
    [{ product: 'kew', startedOn: '2009-05-01', premiumsPaid: 1.5 }, 'savings.tax.premiumsPaid'],
    [{ product: 'kew', startedOn: '2009-05-01', exemptionUsed: 300_000_00 }, 'savings.tax.exemptionUsed'],
  ] as const)
    assert.throws(
      () => readSavingsTax(f, t),
      (e: unknown) => e instanceof TaxError && e.field === field,
      JSON.stringify(f),
    );
  const ex = exampleSavingsTax({ balance: 5_760_000, ratePct: 3.9, targetDate: '2038-12-01' as never }, t);
  assert.equal(ex.startedOn, '2008-12-01');
  assert.ok(
    ex.premiumsPaid! < 5_760_000 && ex.premiumsPaid! > 3_000_000,
    'premiums are less than the savings: the rest is interest',
  );
  assert.equal(
    exampleSavingsTax({ balance: 1000, ratePct: 3, targetDate: '2045-01-01' as never }, t).startedOn,
    '2012-12-01',
    'always before 2013',
  );
});

test('an extra bill from the same counterparty stays out of the rhythm', () => {
  const occ = ['2026-01-28', '2026-02-28', '2026-03-28', '2026-04-20', '2026-04-28', '2026-05-28', '2026-06-28'].map(
    (d, i) => ({ id: String(i), date: d as never, amount: d === '2026-04-20' ? -12840 : -15280 }),
  );
  const s = detectSeries(occ, '2026-07-10' as never)!;
  assert.equal(s.cadence, 'monthly');
  assert.equal(s.transactionIds.includes('3'), false, 'the deductible bill is not part of the premium');
  assert.equal(s.amountMin, 15280);
});

test('Extra repayment: which debt, and what it saves', async () => {
  const { rankDebts, extraEffect, linearInterest, SAVINGS_EARN_PCT } = await import('../src/extra.js');
  const { payoff, rollBalance } = await import('../src/loans.js');
  const loan = (o: object = {}) => ({
    seriesId: 'l',
    name: 'KredietBank',
    product: 'loan' as const,
    kind: 'personal' as const,
    ratePct: 7.9,
    balance: 10_000_00,
    payment: 300_00,
    cadence: 'monthly',
    paymentsLeft: 38,
    ...o,
  });
  const mortgage = (o: object = {}) => ({
    seriesId: 'm',
    name: 'Hypotheekbank',
    product: 'mortgage' as const,
    kind: 'annuity' as const,
    ratePct: 3.9,
    balance: 200_000_00,
    payment: 1_000_00,
    cadence: 'monthly',
    paymentsLeft: 300,
    freeLeft: 20_000_00,
    ...o,
  });
  // Consumer loans before a mortgage, the highest rate first; not study debt, interest-free, a savings mortgage or a rate close to savings.
  const ranked = rankDebts([
    mortgage(),
    loan(),
    loan({ seriesId: 'r', kind: 'revolving', ratePct: 9.9 }),
    loan({ seriesId: 's', kind: 'study', ratePct: 2.6 }),
    loan({ seriesId: 'f', kind: 'family', ratePct: 0 }),
    mortgage({ seriesId: 'x', kind: 'savings' }),
    loan({ seriesId: 'e', kind: 'energy', ratePct: SAVINGS_EARN_PCT + 0.5 }),
  ]);
  assert.deepEqual(
    ranked.map((d) => d.seriesId),
    ['r', 'l', 'm'],
  );
  assert.deepEqual(rankDebts([mortgage({ freeLeft: 0 })]), [], 'nothing left to repay without a fee this year');
  // A personal loan: same payment, fewer payments, less interest; at most 1% fee.
  const e = extraEffect(loan(), 1_000_00)!;
  const before = payoff(10_000_00, 7.9, 300_00, 12),
    after = payoff(9_000_00, 7.9, 300_00, 12);
  assert.deepEqual(
    [e.amount, e.interestSaved, e.paymentsSooner, e.monthlyLess, e.maxFee],
    [1_000_00, before.interest - after.interest, before.payments! - after.payments!, 658, 10_00],
  );
  assert.ok(e.paymentsSooner! >= 3 && e.interestSaved! > 0);
  assert.equal(extraEffect(loan({ paymentsLeft: 10 }), 1_000_00)!.maxFee, 5_00, '0.5% in the last year');
  assert.equal(extraEffect(loan({ balance: 400_00 }), 1_000_00)!.amount, 400_00, 'never more than the debt');
  assert.equal(extraEffect(loan(), 10_00), null, 'too small to bother');
  // A mortgage: capped at what is left without a fee; interest only saves its interest until the end date.
  assert.equal(extraEffect(mortgage({ freeLeft: 500_00 }), 1_000_00)!.amount, 500_00);
  const io = extraEffect(mortgage({ kind: 'interest_only', ratePct: 4.2, monthsToEnd: 120 }), 1_000_00)!;
  assert.deepEqual([io.monthlyLess, io.interestSaved, io.paymentsSooner], [350, 42_000, null]);
  assert.equal(extraEffect(mortgage({ kind: 'interest_only', monthsToEnd: null }), 1_000_00)!.interestSaved, null);
  // Linear: 1,200 a month on 120,000 at 3% is 100 months; 1,200 extra makes it 99.
  assert.equal(linearInterest(120_000_00, 1_200_00, 3).months, 100);
  const lin = extraEffect(
    mortgage({ kind: 'linear', ratePct: 3, balance: 120_000_00, linearRepayment: 1_200_00 }),
    1_200_00,
  )!;
  assert.equal(lin.paymentsSooner, 1);
  assert.ok(lin.interestSaved! > 0);
  // An extra repayment comes off the balance in full; a regular one pays the interest first.
  const f = {
    kind: 'personal' as const,
    balance: 10_000_00,
    balanceOn: '2026-01-01' as never,
    ratePct: 12,
    limit: null,
  };
  assert.equal(rollBalance(f, [{ date: '2026-02-01' as never, amount: 1_000_00, extra: true }], 12), 9_000_00);
  assert.equal(rollBalance(f, [{ date: '2026-02-01' as never, amount: 1_000_00 }], 12), 9_100_00);
  assert.equal(
    rollBalance(f, [{ date: '2026-01-01' as never, amount: 1_000_00, extra: true, afterFacts: true }], 12),
    9_000_00,
    'paid extra on the day the balance was filled in, after it',
  );
  assert.equal(
    rollBalance(f, [{ date: '2026-01-01' as never, amount: 1_000_00, extra: true, afterFacts: false }], 12),
    10_000_00,
    'already in the balance filled in',
  );
});

test('Example lenders have a valid made-up IBAN', async () => {
  const { lenderIban } = await import('../src/prototypes.js');
  const { checkIban } = await import('../src/payments.js');
  for (const n of [4471000, 4472013, 1]) {
    const i = lenderIban(n);
    assert.equal(checkIban(i).ok, true, i);
    assert.match(i, /^NL\d\dLEND\d{10}$/);
  }
});

test("Extra repayment: the savings rate is the user's own, else from the interest paid", async () => {
  const { rankDebts, extraEffect, rateFromInterest } = await import('../src/extra.js');
  const { checkPreference, preferenceByKey } = await import('../src/preferences.js');
  const energy = {
    seriesId: 'e',
    name: 'Warmtefonds',
    product: 'loan' as const,
    kind: 'energy' as const,
    ratePct: 2.9,
    balance: 8_000_00,
    payment: 90_00,
    cadence: 'monthly',
    paymentsLeft: 100,
  };
  // At 1.5% an energy loan at 2.9% is worth it; with savings at 2.25% it is not (less than a point apart).
  assert.equal(rankDebts([energy], 1.5).length, 1);
  assert.equal(rankDebts([energy], 2.25).length, 0);
  const e = extraEffect(energy, 500_00, { pct: 1.75, source: 'yours' })!;
  assert.deepEqual([e.savingsPct, e.savingsSource], [1.75, 'yours']);
  // €180 interest on €12,000 is 1.5%.
  assert.equal(rateFromInterest(180_00, 12_000_00), 1.5);
  assert.equal(rateFromInterest(0, 12_000_00), null);
  assert.equal(rateFromInterest(100_00, 0), null);
  const d = preferenceByKey('savingsInterestPct')!;
  assert.deepEqual(checkPreference(d, 2.25), { value: 2.25 });
  assert.deepEqual(checkPreference(d, null), { value: null }, 'empty: worked out or assumed');
  assert.ok(
    'error' in checkPreference(d, 2.255) && 'error' in checkPreference(d, 11) && 'error' in checkPreference(d, '2'),
  );
});

test('Simulated extra mortgage repayment: lower payment or shorter term, and the interest saved', async () => {
  const { processed, simulation, interestLeft } = await import('../src/simulate.js');
  const { annuity, monthsToRepay } = await import('../src/mortgage.js');
  const t = '2026-12-13',
    next = '2027-01-01',
    far = '2056-12-01';
  // An annuity: €200,000 at 3% over 25 years; €10,000 paid extra.
  const a = { type: 'annuity' as const, balance: 20_000_000, ratePct: 3, fixedUntil: far, newRatePct: null };
  const pay = Math.round(annuity(a.balance, 3, 300));
  const lower = processed(a, pay, 1_000_000, 'payment')!;
  assert.equal(lower.facts.balance, 19_000_000);
  assert.ok(Math.abs(lower.payment - annuity(19_000_000, 3, 300)) < 1, 'the same 300 payments, each lower');
  assert.equal(lower.payment, Math.ceil(pay * 0.95));
  // Example figures fit 306 payments exactly: a lower payment must not tip it into a 307th.
  const ex = { balance: 20_480_600, ratePct: 1.9, fixedUntil: far, newRatePct: null },
    exLow = processed(ex, 84_500, 500_000, 'payment')!;
  assert.ok(monthsToRepay(exLow.facts.balance, 1.9, exLow.payment)! <= monthsToRepay(ex.balance, 1.9, 84_500)!);
  assert.equal(monthsToRepay(19_000_000, 3, lower.payment), monthsToRepay(a.balance, 3, pay), 'the same end date');
  const sooner = processed(a, pay, 1_000_000, 'term')!;
  assert.equal(sooner.payment, pay, 'the same payment');
  assert.ok(monthsToRepay(19_000_000, 3, pay)! < 300, 'done sooner');
  assert.ok(a.balance === 20_000_000, 'the facts as filled in stay as they are');
  const before = interestLeft(a, pay, next, t)!,
    afterTerm = interestLeft(sooner.facts, sooner.payment, next, t)!,
    afterPay = interestLeft(lower.facts, lower.payment, next, t)!;
  assert.ok(
    afterPay < before && afterTerm < afterPay,
    `a shorter term saves the most interest: ${before} ${afterPay} ${afterTerm}`,
  );
  // Linear: the same repayment (term) or a lower repayment over the same number of months (payment).
  const l = { type: 'linear' as const, balance: 12_000_000, ratePct: 2.4, fixedUntil: far, newRatePct: null };
  assert.equal(processed(l, 64_000, 1_200_000, 'term')!.payment, 40_000 + 21_600);
  assert.equal(processed(l, 64_000, 1_200_000, 'payment')!.payment, 36_000 + 21_600);
  // Interest only: the interest on what was paid extra stops; the mode makes no difference.
  const io = {
    type: 'interest_only' as const,
    balance: 30_000_000,
    ratePct: 3.2,
    fixedUntil: far,
    newRatePct: null,
    endDate: '2046-12-01',
  };
  assert.equal(processed(io, 80_000, 3_000_000, 'term')!.payment, 72_000);
  assert.equal(processed(io, 80_000, 3_000_000, 'payment')!.payment, 72_000);
  // Paid off in full; nothing paid extra; a savings mortgage (the lender's own rules).
  assert.deepEqual(processed(a, pay, 25_000_000, 'payment'), { facts: { ...a, balance: 0 }, payment: 0 });
  assert.equal(processed(a, pay, 0, 'payment'), null);
  const sv = {
    type: 'savings' as const,
    balance: 20_000_000,
    ratePct: 3.9,
    fixedUntil: far,
    newRatePct: null,
    savings: { balance: 5_000_000, ratePct: 3.9, target: 20_000_000, targetDate: '2038-12-01' },
  };
  assert.equal(processed(sv, 90_000, 1_000_000, 'payment'), null);
  const s1 = simulation(sv, 90_000, next, t, [{ date: '2026-12-12', amount: 1_000_000 }], {
    on: true,
    mode: 'payment',
  });
  assert.equal(s1.possible, false);
  assert.match(s1.reason!, /savings/);
  const s2 = simulation(a, pay, next, t, [], { on: true, mode: 'payment' });
  assert.equal(s2.possible, false);
  assert.equal(s2.after, null);
  assert.match(s2.reason!, /Nothing paid extra/);
  const s3 = simulation(
    a,
    pay,
    next,
    t,
    [
      { date: '2026-12-10', amount: 600_000 },
      { date: '2026-12-12', amount: 400_000 },
    ],
    { on: false, mode: 'term' },
  );
  assert.equal(s3.total, 1_000_000);
  assert.equal(s3.possible, true);
  assert.equal(s3.after!.balance, 19_000_000);
  assert.equal(s3.after!.payment, pay);
  assert.ok(s3.after!.monthsLeft! < s3.before.monthsLeft!);
  assert.equal(
    simulation(io, 80_000, next, t, [{ date: t, amount: 3_000_000 }], { on: true, mode: 'payment' }).modeMatters,
    false,
  );
});

test('month in moments: the largest three categories with a photo, each with everything below it', () => {
  const cats = [
    { id: 'gro', path: 'living.groceries', level: 2, name: 'Groceries' },
    { id: 'res', path: 'leisure.eating_out.restaurants', level: 3, name: 'Restaurants' },
    { id: 'tak', path: 'leisure.eating_out.takeaway', level: 3, name: 'Takeaway' },
    { id: 'cof', path: 'leisure.eating_out.coffee', level: 3, name: 'Coffee' },
    { id: 'pub', path: 'transport.public', level: 2, name: 'Public transport' },
    { id: 'bik', path: 'transport.bike', level: 2, name: 'Bike' },
  ];
  const rows = [
    { l2: 'gro', l3: null, amount: '50000', count: 6 },
    { l2: 'gro', l3: 'gro-bakery', amount: '12856', count: 3 },
    { l2: 'eat', l3: 'res', amount: '25724', count: 3 },
    { l2: 'eat', l3: 'tak', amount: '20490', count: 6 },
    { l2: 'eat', l3: 'cof', amount: '3660', count: 6 },
    { l2: 'housing', l3: null, amount: '156619', count: 4 },
  ];
  assert.deepEqual(
    pickMoments(cats, rows).map((m) => [m.id, m.amount, m.count]),
    [
      ['gro', 62856, 9],
      ['res', 25724, 3],
      ['tak', 20490, 6],
    ],
  );
  // Nothing spent: not shown, also when fewer than three are left.
  assert.deepEqual(
    pickMoments(
      cats,
      rows.filter((r) => r.l2 !== 'gro' && r.l2 !== 'eat'),
    ),
    [],
  );
  assert.deepEqual(
    pickMoments(cats, [{ l2: 'pub', l3: null, amount: 4200, count: 2 }]).map((m) => m.name),
    ['Public transport'],
  );
  // The bike is always there when something was spent on it: as a fourth when it is not among the largest three.
  const four = [
    { l2: 'gro', l3: null, amount: 50000, count: 6 },
    { l2: 'eat', l3: 'res', amount: 25724, count: 3 },
    { l2: 'eat', l3: 'tak', amount: 20490, count: 6 },
    { l2: 'eat', l3: 'cof', amount: 3660, count: 6 },
    { l2: 'bik', l3: null, amount: 1690, count: 1 },
  ];
  assert.deepEqual(
    pickMoments(cats, four).map((m) => m.id),
    ['gro', 'res', 'tak', 'bik'],
  );
  assert.deepEqual(
    pickMoments(cats, four.slice(0, 4)).map((m) => m.id),
    ['gro', 'res', 'tak'],
  );
  // A bike plan counts too, in its place by amount.
  assert.deepEqual(
    pickMoments(cats, [
      { l2: 'pub', l3: null, amount: 1200, count: 2 },
      { l2: 'bik', l3: null, amount: 1690, count: 1 },
    ]).map((m) => m.name),
    ['Bike', 'Public transport'],
  );
});

test('Request links: the token opens only its own request, and the page escapes what people typed', async () => {
  const { linkToken, readLinkToken } = await import('../src/auth.js');
  const { _test } = await import('../src/requestlinks.js');
  const id = '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';
  const tok = linkToken(id);
  assert.match(tok, /^[A-Za-z0-9_-]{44}$/);
  assert.equal(readLinkToken(tok), id);
  assert.equal(linkToken(id), tok, 'the same link every time');
  // Another id with a copied signature, a changed character, a short token: nothing.
  const other = linkToken('3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e60');
  assert.equal(readLinkToken(other.slice(0, 22) + tok.slice(22)), null);
  assert.equal(readLinkToken(tok.slice(0, 43) + (tok[43] === 'A' ? 'B' : 'A')), null);
  assert.equal(readLinkToken(tok.slice(0, 40)), null);
  assert.equal(readLinkToken('../../etc/passwd'), null);
  assert.equal(_test.esc(`<b>"Sam" & 'co'</b>`), '&lt;b&gt;&quot;Sam&quot; &amp; &#39;co&#39;&lt;/b&gt;');
  const c = (linkStatus: string | null, shareStatus: string | null) =>
    _test.closedBy({ fromName: 'Noor', linkStatus, shareStatus });
  assert.equal(c('open', 'open'), null);
  assert.equal(c('withdrawn', 'open'), 'Noor withdrew the request');
  assert.equal(c('open', 'paid'), 'Noor marked it as paid');
  assert.equal(c('open', 'forgiven'), 'Noor let it go');
  assert.equal(c(null, null), 'Noor removed the request');
});

test('Money days: bills and incomes until the next income, late ones on today, largest first', () => {
  const items = [
    { date: '2026-12-10', amount: -2995, status: 'expected', source: 'recurring', name: 'FitPoint' },
    { date: '2026-12-15', amount: -1399, status: 'expected', source: 'recurring', name: 'StreamMax' },
    { date: '2026-12-15', amount: -95000, status: 'expected', source: 'recurring', name: 'Rent' },
    { date: '2026-12-15', amount: 3000, status: 'expected', source: 'payment_request', name: 'Sam' },
    { date: '2026-12-16', amount: -500, status: 'matched', source: 'recurring', name: 'Paid already' },
    { date: '2026-12-18', amount: -2000, status: 'expected', source: 'payment_request', name: 'Not ours' },
    { date: '2026-12-24', amount: -800, status: 'expected', source: 'recurring', name: 'On payday' },
  ];
  items.push(
    { date: '2026-12-20', amount: 29150, status: 'expected', source: 'recurring', name: 'Child benefit' },
    { date: '2026-12-24', amount: 328000, status: 'expected', source: 'recurring', name: 'Employer' },
  );
  assert.deepEqual(moneyDays(items, '2026-12-12', '2026-12-24', 'in'), [
    { date: '2026-12-20', total: 29150, items: [{ name: 'Child benefit', amount: 29150 }] },
  ]);
  assert.deepEqual(moneyDays(items, '2026-12-12', '2026-12-24', 'out'), [
    { date: '2026-12-12', total: 2995, items: [{ name: 'FitPoint', amount: 2995 }] },
    {
      date: '2026-12-15',
      total: 96399,
      items: [
        { name: 'Rent', amount: 95000 },
        { name: 'StreamMax', amount: 1399 },
      ],
    },
  ]);
});

test('Mortgage schedule: each way of repaying comes down to what its card says', () => {
  const t = '2026-12-13';
  // An annuity of €200,000 at 2% for 25 years: the same payment, then the rate after the fixed period.
  const pay = (200_000_00 * (2 / 1200)) / (1 - (1 + 2 / 1200) ** -300);
  const a = schedule(
    { balance: 200_000_00, ratePct: 2, fixedUntil: '2036-12-01', newRatePct: 4 },
    pay,
    '2027-01-01',
    t,
  );
  assert.equal(a.length, 300);
  assert.equal(a.at(-1)!.balance, 0);
  assert.ok(Math.abs(a[0].payment - pay) <= 1);
  assert.ok(a[119].payment > a[118].payment + 1000, 'a higher payment from the day the fixed period ends');
  assert.equal(a[118].date, '2036-11-01');
  // Linear: the same repayment every month.
  const l = schedule(
    { type: 'linear', balance: 120_000_00, ratePct: 3, fixedUntil: '2040-01-01' },
    400_00 + 300_00,
    '2027-01-01',
    t,
  );
  assert.equal(l[0].repayment, 400_00);
  assert.equal(l.length, 300);
  // Interest only with an end date: repaid at once in its last month.
  const io = schedule(
    { type: 'interest_only', balance: 75_000_00, ratePct: 3.2, fixedUntil: '2031-12-01', endDate: '2046-12-01' },
    200_00,
    '2027-01-04',
    t,
  );
  assert.equal(io.at(-1)!.date, '2046-12-04');
  assert.equal(io.at(-1)!.repayment, 75_000_00);
  assert.ok(io.slice(0, -1).every((m) => m.repayment === 0));
  // A savings mortgage: the loan stays until the savings pay it off.
  const sv = schedule(
    {
      type: 'savings',
      balance: 100_000_00,
      ratePct: 3,
      fixedUntil: '2040-01-01',
      savings: { balance: 50_000_00, ratePct: 3, target: 100_000_00, targetDate: '2036-12-01' },
    },
    700_00,
    '2027-01-01',
    t,
  );
  assert.ok(sv.slice(0, -1).every((m) => m.balance === 100_000_00));
  assert.equal(sv.at(-1)!.date, '2036-12-01');
  // Per year: today first, then every year end, the interest of that year.
  const ys = byYear([{ id: 'a', balance: 200_000_00, savings: 0, months: a }], t);
  assert.equal(ys[0].year, null);
  assert.equal(ys[0].total, 200_000_00);
  assert.equal(ys[1].year, 2026);
  assert.equal(ys.at(-1)!.total, 0);
  assert.equal(
    ys[2].interest,
    a.slice(0, 12).reduce((x, m) => x + m.interest, 0),
  );
});

test('The home: what is filled in is checked, and the loan to value steps down by risk class', () => {
  const t = '2026-12-13';
  const h = readHome({ marketValue: 500_000_00, valuedOn: '2026-01-10', energyLabel: 'A+', nhg: true }, t);
  assert.equal(h.name, 'Our home');
  assert.equal(h.valuation, 'own_estimate');
  assert.equal(h.nhg, true);
  assert.equal(h.wozValue, null);
  for (const [body, field] of [
    [{ marketValue: 0, valuedOn: t }, 'marketValue'],
    [{ marketValue: 1, valuedOn: '2027-01-01' }, 'valuedOn'],
    [{ marketValue: 1, valuedOn: t, energyLabel: 'H' }, 'energyLabel'],
    [{ marketValue: 1, valuedOn: t, wozYear: 1990 }, 'wozYear'],
    [{ marketValue: 1, valuedOn: t, name: '' }, 'name'],
    [{ marketValue: 1, valuedOn: t, valuation: 'guess' }, 'valuation'],
  ] as const)
    assert.throws(
      () => readHome(body, t),
      (e: unknown) => e instanceof HomeError && e.field === field,
    );
  // €400,000 on a €500,000 home is 80%: in the class up to 80%, then below 70% and 60% as it is repaid.
  const months = Array.from({ length: 200 }, (_, i) => ({
    date: `${2027 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`,
    balance: 400_000_00 - (i + 1) * 1_000_00,
    interest: 0,
    repayment: 1_000_00,
    payment: 1_000_00,
  }));
  const l = loanToValue(500_000_00, 400_000_00, [{ balance: 400_000_00, months }]);
  assert.equal(l.now, 80);
  assert.equal(l.class, 80);
  assert.deepEqual(l.steps, [
    { below: 70, from: '2031-02' },
    { below: 60, from: '2035-04' },
  ]);
});

test('Extra repayment: what is left without a fee, and a lower payment or a shorter term', () => {
  const t = '2026-12-13';
  const f = { balance: 200_000_00, ratePct: 4, fixedUntil: '2036-12-01' };
  const pay = Math.round((200_000_00 * (4 / 1200)) / (1 - (1 + 4 / 1200) ** -300));
  // 10% of €200,000 a year, €5,000 already repaid this year: €15,000 left; €20,000 goes €5,000 over.
  const x = extraEffect(f, pay, '2027-01-01', t, 20_000_00, 20_000_00, 5_000_00);
  assert.equal(x.freeLeft, 15_000_00);
  assert.equal(x.aboveFree, 5_000_00);
  // A lower payment keeps the end date; a shorter term keeps the payment and saves more interest.
  assert.ok(x.lowerPayment.paymentDown > 0);
  assert.ok(x.lowerPayment.monthsSooner! <= 1, 'about the same end date (a cent of rounding can move it a month)');
  assert.ok(x.shorterTerm!.monthsSooner! > 12);
  assert.equal(x.shorterTerm!.paymentDown, 0);
  assert.ok(x.shorterTerm!.interestSaved! > x.lowerPayment.interestSaved! && x.lowerPayment.interestSaved! > 0);
  // Interest only: the interest falls with the balance, there is no term to shorten.
  const io = extraEffect(
    { type: 'interest_only', balance: 75_000_00, ratePct: 3.2, fixedUntil: '2031-12-01', endDate: '2046-12-01' },
    200_00,
    '2027-01-04',
    t,
    25_000_00,
    7_500_00,
    0,
  );
  assert.equal(io.shorterTerm, null);
  assert.equal(io.lowerPayment.payment, 133_33);
  assert.equal(io.aboveFree, 17_500_00);
});

test('Breaking the fixed rate: penalty by present value, pay at once or averaged, against keeping it', () => {
  const t = '2026-12-13';
  // Interest only, €52,200 at 4.6% until Dec 2033: 83 payments; today 3.6% for 6 years; €5,220 free.
  const f = {
    type: 'interest_only' as const,
    balance: 52_200_00,
    ratePct: 4.6,
    fixedUntil: '2033-12-01',
    endDate: '2046-12-01',
  };
  const r = breakRate(f, 200_10, '2027-01-04', t, { compareRatePct: 3.6, years: 10, newRatePct: 3.75, free: 5_220_00 });
  assert.equal(r.fixed.months, 83);
  assert.equal(r.compare.years, 6);
  // 1% of €46,980 a month, discounted at 3.6%: a little under 83 × €39.15.
  const plain = (83 * 46_980_00 * 0.01) / 12;
  assert.ok(r.penalty < plain && r.penalty > plain * 0.85, `penalty ${r.penalty}`);
  assert.equal(r.window.months, 120);
  assert.equal(r.pay.payment, Math.round((52_200_00 * 3.75) / 1200));
  assert.equal(r.pay.saved, r.keep.interest - r.pay.interest - r.penalty);
  assert.ok(r.pay.breakEven && r.pay.breakEven < '2033-12-01');
  // Averaging: the new rate plus a surcharge that pays the penalty over ten years, no penalty up front.
  assert.ok(r.average && r.average.surchargePct > 0.5 && r.average.surchargePct < 0.8);
  assert.equal(r.average!.ratePct, Math.round((3.75 + r.average!.surchargePct) * 100) / 100);
  assert.equal(r.average!.cost, r.average!.interest);
  // A rate below today's: no penalty, no averaging, and a higher payment.
  const low = breakRate({ balance: 200_000_00, ratePct: 1.9, fixedUntil: '2030-01-01' }, 845_00, '2027-01-01', t, {
    compareRatePct: 3.5,
    years: 10,
    newRatePct: 3.75,
    free: 0,
  });
  assert.equal(low.penalty, 0);
  assert.equal(low.average, null);
  assert.ok(low.pay.paymentDown < 0 && low.pay.saved < 0 && low.pay.breakEven === null);
  // Example rates: a higher class costs more, NHG less; the comparison period rounds down.
  assert.ok(
    exampleRate(10, 90, false) > exampleRate(10, 60, false) && exampleRate(10, 90, true) < exampleRate(10, 60, false),
  );
  assert.equal(comparePeriod(83), 6);
  assert.equal(comparePeriod(5), 1);
  assert.equal(exampleRate(8, 60, false), exampleRate(7, 60, false));
});

test("Index funds: a split that adds up, units bought at each day's emulated price, and the spread", () => {
  assert.equal(readFunds([]), null);
  assert.deepEqual(
    readFunds([
      { fund: 'world', weight: 80 },
      { fund: 'globalbond', weight: 20 },
    ]),
    [
      { fund: 'world', weight: 80 },
      { fund: 'globalbond', weight: 20 },
    ],
  );
  assert.throws(() => readFunds([{ fund: 'world', weight: 80 }]), FundsError);
  assert.throws(() => readFunds([{ fund: 'nope', weight: 100 }]), FundsError);
  assert.throws(
    () =>
      readFunds([
        { fund: 'world', weight: 50 },
        { fund: 'world', weight: 50 },
      ]),
    FundsError,
  );
  // The same price on every run, above zero, and different per fund.
  assert.equal(priceOn('world', '2025-06-02'), priceOn('world', '2025-06-02'));
  assert.ok(priceOn('world', '2025-06-02') > 0 && priceOn('world', '2025-06-02') !== priceOn('europe', '2025-06-02'));
  // Two deposits of €100 at 70/30, then €50 back: a fifth or so sold of each, put in the same share down.
  const deps = [
    { date: '2025-01-02', amount: -100_00 },
    { date: '2025-02-03', amount: -100_00 },
    { date: '2025-03-03', amount: 50_00 },
  ];
  const before = holdingsOn(
    deps,
    [
      { fund: 'world', weight: 70 },
      { fund: 'globalbond', weight: 30 },
    ],
    '2025-02-28',
  );
  const w = before.find((h) => h.fund === 'world')!;
  assert.ok(
    Math.abs(w.units - (70_00 / priceOn('world', '2025-01-02') + 70_00 / priceOn('world', '2025-02-03'))) < 1e-9,
  );
  assert.equal(Math.round(w.putIn), 140_00);
  const after = holdingsOn(
    deps,
    [
      { fund: 'world', weight: 70 },
      { fund: 'globalbond', weight: 30 },
    ],
    '2025-12-31',
  );
  const valueAt = before.reduce((s, h) => s + h.units * priceOn(h.fund, '2025-03-03'), 0);
  assert.ok(Math.abs(after[0].units / before[0].units - (1 - 50_00 / valueAt)) < 1e-9);
  // Past four parts the rest folds into Other.
  const s = shares([1, 2, 3, 4, 5].map((v) => ({ key: `k${v}`, label: `K${v}`, value: v * 100 })));
  assert.deepEqual(
    s.map((x) => x.key),
    ['k5', 'k4', 'k3', 'other'],
  );
  assert.equal(s.at(-1)!.value, 300);
  assert.equal(
    s.reduce((x, r) => x + r.pct, 0),
    100,
  );
});

test('Investments over time: weekly worth against put in, and the money-weighted return a year', () => {
  const t = '2026-12-13';
  const deps = [
    { date: '2025-02-02', amount: -250_00 },
    { date: '2025-03-02', amount: -250_00 },
    { date: '2026-01-20', amount: -1000_00 },
  ];
  const h = valueHistory([{ deposits: deps, split: [{ fund: 'world', weight: 100 }] }], t);
  assert.equal(h[0].date, '2025-02-02');
  assert.equal(h.at(-1)!.date, t);
  assert.ok(h.every((p, i) => i === 0 || diffDays(p.date, h[i - 1].date) <= 7));
  assert.equal(h.at(-1)!.putIn, 1500_00);
  assert.equal(h[0].putIn, 250_00);
  // Worth now is the units at today's price.
  const units =
    250_00 / priceOn('world', '2025-02-02') +
    250_00 / priceOn('world', '2025-03-02') +
    1000_00 / priceOn('world', '2026-01-20');
  assert.ok(Math.abs(h.at(-1)!.value - units * priceOn('world', t)) <= 1);
  // €1,000 a year ago worth €1,100 now: 10% a year. Less than a year: none.
  assert.equal(moneyWeighted([{ date: '2025-12-13', amount: -1000_00 }], 1100_00, t), 10);
  assert.equal(moneyWeighted([{ date: '2026-06-13', amount: -1000_00 }], 1100_00, t), null);
  // Two deposits: the later one counts for less time, so the yearly rate is above the plain 10%.
  assert.ok(
    moneyWeighted(
      [
        { date: '2025-12-13', amount: -1000_00 },
        { date: '2026-06-13', amount: -1000_00 },
      ],
      2200_00,
      t,
    )! > 10,
  );
});

test('today is the date in Dutch time: after midnight there, while UTC still says the day before', () => {
  assert.equal(dayIn(new Date('2026-12-13T23:30:00Z')), '2026-12-14'); // winter: UTC+1
  assert.equal(dayIn(new Date('2026-12-13T22:59:59Z')), '2026-12-13');
  assert.equal(dayIn(new Date('2026-07-01T22:15:00Z')), '2026-07-02'); // summer: UTC+2
  assert.equal(dayIn(new Date('2026-07-01T21:59:00Z')), '2026-07-01');
  assert.equal(dayIn(new Date('2026-12-13T23:30:00Z'), 'UTC'), '2026-12-13');
  assert.equal(dayIn(new Date('2026-12-31T23:30:00Z')), '2027-01-01', 'the year turns in Dutch time');
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-13T23:30:00Z') });
  try {
    assert.equal(today(), '2026-12-14');
  } finally {
    mock.timers.reset();
  }
});

test('The example prices give the example plan a positive return, whatever day it is from 2026 to 2030', () => {
  const split = [
    { fund: 'world', weight: 70 },
    { fund: 'emerging', weight: 10 },
    { fund: 'globalbond', weight: 20 },
  ];
  for (let t = '2026-01-01'; t <= '2030-12-31'; t = addDays(t, 7)) {
    // As the example couple: €250 on the 2nd for the last 22 months, and €1,000 extra eleven months ago.
    const deps = Array.from({ length: 23 }, (_, m) => ({
      date: addMonths(`${t.slice(0, 8)}02`, m - 22),
      amount: -250_00,
    })).filter((d) => d.date <= t);
    deps.push({ date: addMonths(`${t.slice(0, 8)}20`, -11), amount: -1000_00 });
    deps.sort((a, b) => (a.date < b.date ? -1 : 1));
    const value = holdingsOn(deps, split, t).reduce((s, h) => s + h.units * priceOn(h.fund, t), 0);
    assert.ok(moneyWeighted(deps, value, t)! > 0, `a positive return on ${t}`);
  }
});

test('life events: a payment to a notary is named after the notary, wherever the bank put the name', async () => {
  const { notaryName } = await import('../src/lifeevents.js');
  assert.equal(
    notaryName({ counterparty: 'Notariskantoor De Wit', merchant: 'Bouwmarkt Hamer', description: 'x' }),
    'Notariskantoor De Wit',
  );
  assert.equal(notaryName({ counterparty: null, merchant: 'Notariaat Oost', description: '' }), 'Notariaat Oost');
  assert.equal(
    notaryName({ counterparty: 'J. de Wit', merchant: null, description: 'Notariële akte levering' }),
    'J. de Wit',
  );
  assert.equal(notaryName({ counterparty: '', merchant: null, description: 'akte notaris' }), 'a notary');
  assert.equal(
    notaryName({ counterparty: 'Bouwmarkt Hamer', merchant: 'Bouwmarkt Hamer', description: 'Tegels' }),
    null,
  );
});

test('room to invest: savings minus goals minus three months of spending, and only when nothing stands in the way', async () => {
  const { roomFrom } = await import('../src/investroom.js');
  const base = {
    savings: 2_000_000,
    goals: 300_000,
    monthlySpending: 250_000,
    keptPerMonth: 40_000,
    months: 6,
    debts: [],
    investing: false,
  };
  const r = roomFrom(base);
  assert.equal(r.buffer, 750_000);
  assert.equal(r.room, 950_000);
  assert.deepEqual(r.reasons, []);
  assert.equal(r.ready, true);
  // Already investing: the sums stay, the nudge does not come.
  assert.equal(roomFrom({ ...base, investing: true }).ready, false);
  assert.deepEqual(roomFrom({ ...base, debts: ['Lening Snel'] }).reasons, ['debt']);
  assert.deepEqual(roomFrom({ ...base, months: 2 }).reasons, ['history']);
  assert.deepEqual(roomFrom({ ...base, keptPerMonth: 0 }).reasons, ['kept']);
  // Under €1,000 left after the buffer and the goals.
  const low = roomFrom({ ...base, savings: 1_140_000 });
  assert.equal(low.room, 90_000);
  assert.deepEqual(low.reasons, ['room']);
});

test('life plans: every life event has something to save for and to arrange, with keys of its own', async () => {
  const { LIFE_PLANS, LIFE_EVENT_KINDS, goalDate } = await import('../src/lifeplans.js');
  for (const kind of LIFE_EVENT_KINDS) {
    const p = LIFE_PLANS[kind];
    assert.ok(p.goals.length && p.checks.length, kind);
    assert.equal(new Set(p.goals.map((g) => g.key)).size, p.goals.length, kind);
    assert.equal(new Set(p.checks.map((k) => k.key)).size, p.checks.length, kind);
    for (const g of p.goals) assert.ok(g.amount > 0, `${kind}.${g.key}`);
  }
  // Save by the day itself when it is a month or more away; otherwise within a year.
  assert.equal(goalDate('2027-08-01', '2026-12-14'), '2027-08-01');
  assert.equal(goalDate('2027-01-01', '2026-12-14'), '2027-12-14');
  assert.equal(goalDate('2025-05-01', '2026-12-14'), '2027-12-14');
});

test('every nudge event either offers an action or needs nothing done', () => {
  // These only tell: a bill that was covered, a late transfer the app follows, a payment that went through.
  const onlyTell = [
    'bill_covered',
    'transfer_delayed',
    'scheduled_payment_done',
    'payment_request_paid',
    'goal_milestone',
    'preference_changed',
  ];
  for (const e of Object.keys(EVENTS))
    assert.ok(e in EVENT_ACTIONS !== onlyTell.includes(e), `${e}: an action, or on the list of events that only tell`);
  assert.deepEqual(actionsFor({ event: 'payment_missed', subjectId: 'a1b2' }), [
    { label: 'Check or pause it', screen: 'recurring', item: 'a1b2' },
  ]);
  assert.deepEqual(actionsFor({ event: 'payment_missed', subjectId: null }), [], 'no series, nothing to open');
  assert.deepEqual(actionsFor({ event: 'bill_covered', subjectId: 'a1b2' }), []);
});

test('a nudge about a goal, a life event or a loan part opens its screen at it', () => {
  const id = '0198c3a0-0000-7000-8000-00000000000a';
  assert.deepEqual(actionsFor({ event: 'goal_checked', subjectId: id }), [
    { label: 'Adjust your goal', screen: 'goals', item: id },
  ]);
  assert.deepEqual(actionsFor({ event: 'home_bought_seen', subjectId: id }), [
    { label: 'Answer under Goals', screen: 'goals', item: id },
  ]);
  for (const e of ['mortgage_rate_ending', 'mortgage_savings_target', 'mortgage_end_date'])
    assert.deepEqual(actionsFor({ event: e, subjectId: id }), [
      { label: 'See your mortgage', screen: 'mortgage', item: id },
    ]);
  // Without a subject the screen opens at its top.
  assert.deepEqual(actionsFor({ event: 'goal_checked', subjectId: null }), [
    { label: 'Adjust your goal', screen: 'goals' },
  ]);
  // A rule with its own text keeps where the event's button goes.
  assert.deepEqual(
    offered({ offer: 'event', label: 'Look at {{goal}}' }, actionsFor({ event: 'goal_checked', subjectId: id }), {
      goal: 'Bike',
    }),
    [{ label: 'Look at Bike', screen: 'goals', item: id }],
  );
});

test('a measure opens a screen its widget is on; a rule on free to spend explains it', () => {
  for (const m of MEASURES) {
    const [a] = WIDGET_ACTIONS[m.key] ?? [];
    assert.ok(a && m.screens.includes(a.screen), `${m.key}: opens one of ${m.screens.join(', ')}`);
    assert.deepEqual(actionsFor({ event: 'schedule', subjectId: null, widget: m.key }), [a]);
  }
  assert.deepEqual(actionsFor({ event: 'schedule', subjectId: null, calculationRef: 'sys.free_to_spend' }), [
    { label: 'See how it adds up', screen: 'free-to-spend' },
  ]);
  assert.deepEqual(actionsFor({ event: 'schedule', subjectId: null, widget: '', calculationRef: null }), []);
});

test("a subject's own actions come first, and keep only what Pay can fill in", () => {
  const own = actionsFor({
    event: 'transfer_failed',
    subjectId: 'x',
    own: [
      {
        label: 'Try again',
        screen: 'pay',
        payment: {
          from: '0198c3a0-0000-7000-8000-000000000001',
          iban: 'nl91 abna 0417 1643 00',
          name: '  Landlord ',
          amount: 12345.4,
          description: '',
        },
      },
    ],
  });
  assert.deepEqual(own, [
    {
      label: 'Try again',
      screen: 'pay',
      payment: {
        from: '0198c3a0-0000-7000-8000-000000000001',
        iban: 'NL91ABNA0417164300',
        name: 'Landlord',
        amount: 12345,
      },
    },
  ]);
  assert.deepEqual(
    cleanActions([
      { label: 'A', screen: 'pay', item: '../admin', payment: { from: 'nope', iban: 'not an iban', amount: -5 } },
      { label: ' ', screen: 'goals' },
      { label: 'B', screen: 'goals', item: 'payday' },
      { label: 'C', screen: 'home' },
    ]),
    [{ label: 'A', screen: 'pay' }],
    'at most two; a bad item, a payment without usable values and an empty label are left out',
  );
});

test("a rule's button: what the event offers, a screen of its choice, or none", () => {
  const byEvent = [
    { label: 'Add €50.00', screen: 'pay' as const, payment: { amount: 5000 } },
    { label: 'Pause or move it', screen: 'pay' as const, item: 'scheduled' },
  ];
  const vars = { name: 'Rent', free_to_spend: '€80.00' };
  assert.deepEqual(offered(null, byEvent, vars), byEvent, 'nothing chosen: what the event offers');
  assert.deepEqual(offered({ offer: 'event' }, byEvent, vars), byEvent);
  assert.deepEqual(
    offered({ offer: 'event', label: 'Top up for {{name}}' }, byEvent, vars),
    [{ ...byEvent[0], label: 'Top up for Rent' }, byEvent[1]],
    'its own text on the main button; the payment stays',
  );
  assert.deepEqual(offered({ offer: 'event', label: 'Go' }, [], vars), [], 'an event without a button gets none');
  assert.deepEqual(offered({ offer: 'none' }, byEvent, vars), []);
  assert.deepEqual(
    offered({ offer: 'screen', label: 'Plan {{free_to_spend}}', screen: 'goals', item: 'payday' }, byEvent, vars),
    [{ label: 'Plan €80.00', screen: 'goals', item: 'payday' }],
  );
  assert.deepEqual(
    offered({ offer: 'screen', label: 'x', screen: 'admin' }, byEvent, vars),
    byEvent,
    'a screen the app does not have',
  );

  assert.equal(storeOffer(undefined), null);
  assert.equal(storeOffer({ offer: 'event' }), null, 'the default is not stored');
  assert.deepEqual(storeOffer({ offer: 'event', label: ' Go ' }), { offer: 'event', label: 'Go' });
  assert.deepEqual(storeOffer({ offer: 'screen', label: 'Go', screen: 'home', extra: 1 } as never), {
    offer: 'screen',
    label: 'Go',
    screen: 'home',
  });
  assert.deepEqual(readOffer(null), { offer: 'event' });
  assert.deepEqual(readOffer({ offer: 'none', label: 'x' }), { offer: 'none' });

  assert.equal(offerProblem(undefined), null);
  assert.equal(offerProblem({ offer: 'screen', label: 'Go', screen: 'pay', item: 'owed' }), null);
  assert.equal(
    offerProblem({ offer: 'screen', label: 'Go', screen: 'pay', item: 'payday' }),
    'Choose a part of that screen',
  );
  assert.equal(
    offerProblem({ offer: 'screen', label: ' ', screen: 'pay' }),
    'Write the text of the button (40 characters at most)',
  );
  assert.equal(offerProblem({ offer: 'maybe' } as never), 'Choose what the nudge offers');
});

test('every screen a rule can choose is one a nudge can open, and the filled events are events', async () => {
  const { NUDGE_SCREENS } = await import('@patpfm/api-contract');
  for (const s of OFFER_SCREENS) assert.ok(NUDGE_SCREENS.includes(s.screen), s.screen);
  assert.deepEqual(OFFER_SCREENS.map((s) => s.screen).sort(), [...NUDGE_SCREENS].sort(), 'every screen can be chosen');
  for (const e of FILLED_EVENTS) assert.ok(e in EVENTS, e);
});

test('shared view: an account both hold counts once, from the copy of the one who looks', () => {
  const row = (id: string, userId: string, ref: string) => ({ id, userId, ref, name: id, type: 'current', balance: 1 });
  const seen = together([row('a', 'u1', 'NL01 X'), row('b', 'u2', 'nl01x'), row('c', 'u2', 'NL02Y')], 'u2');
  assert.deepEqual(
    seen.map((a) => [a.id, a.owner]),
    [
      ['b', 'both'],
      ['c', 'me'],
    ],
  );
});
