/** The review of a month or a year, as pure logic: which days it covers, and what it tells. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { before, type Figures, lastMonth, periodOf, tell } from '../src/review.js';

test('a month or a year as a period, cut off at today', () => {
  assert.deepEqual(periodOf('2026-11', '2026-12-15'), {
    id: '2026-11',
    kind: 'month',
    label: 'November 2026',
    from: '2026-11-01',
    to: '2026-11-30',
    complete: true,
  });
  const running = periodOf('2026', '2026-12-15')!;
  assert.deepEqual(
    [running.kind, running.from, running.to, running.complete],
    ['year', '2026-01-01', '2026-12-15', false],
  );
  assert.equal(periodOf('2024-02', '2026-12-15')!.to, '2024-02-29');
  // What lies ahead, or is no month, is no period.
  assert.equal(periodOf('2027-01', '2026-12-15'), null);
  assert.equal(periodOf('2026-13', '2026-12-15'), null);
  assert.equal(periodOf('november', '2026-12-15'), null);
});

test('the period before: the month or year before, and for a running one the same stretch', () => {
  assert.deepEqual(before(periodOf('2026-03', '2026-12-15')!), {
    label: 'February 2026',
    from: '2026-02-01',
    to: '2026-02-28',
  });
  assert.deepEqual(before(periodOf('2026', '2026-12-15')!), { label: '2025', from: '2025-01-01', to: '2025-12-15' });
  assert.equal(lastMonth('2026-12-15'), '2026-11');
  assert.equal(lastMonth('2027-01-01'), '2026-12');
});

const figures: Figures = {
  income: 250000,
  spent: 200000,
  previous: { label: 'October 2026', spent: 250000 },
  payments: 40,
  noSpendDays: 6,
  fixed: 90000,
  categories: [
    { name: 'Living', icon: '🏠', amount: 120000 },
    { name: 'Leisure', icon: '🎉', amount: 80000 },
  ],
  merchants: [{ name: 'Verse Markt', amount: 30000, count: 9 }],
  biggest: { id: 'x', name: 'Modehuis', day: '2026-11-07', amount: 10000 },
  busiestDay: { day: '2026-11-07', amount: 15000 },
  months: [],
  trips: [{ id: 't', name: 'Lisbon', total: 49000 }],
};

test('what a month tells, with amounts for you and without for others', () => {
  const r = tell(periodOf('2026-11', '2026-12-15')!, figures);
  assert.equal(r.kept, 50000);
  assert.equal(r.keptPct, 20);
  assert.equal(r.previous!.changePct, -20);
  assert.equal(r.fixedPct, 45);
  assert.deepEqual(
    r.categories.map((c) => c.sharePct),
    [60, 40],
  );
  assert.ok(r.highlights[0].startsWith('In November you kept €500 of the €2,500 that came in: 20%'));
  assert.ok(r.highlights.some((h) => h.includes('20% less than in October 2026')));
  assert.ok(r.highlights.some((h) => h.includes('Verse Markt 9 times')));
  assert.ok(r.highlights.some((h) => h.includes('Saturday 7 November')));
  assert.deepEqual(r.share, [
    'I kept 20% of what came in',
    'Spent 20% less than in October 2026',
    'Most went to 🏠 Living: 60%',
    '9× Verse Markt',
    '6 days without spending',
    '✈️ Lisbon',
  ]);
  // What is shown to others never carries an amount.
  assert.ok(r.share.every((s) => !s.includes('€')));
});

test('a month with more out than in, and one with nothing in it', () => {
  const short = tell(periodOf('2026-11', '2026-12-15')!, { ...figures, income: 150000, previous: null });
  assert.equal(short.keptPct, -33);
  assert.ok(short.highlights[0].includes('€500 more went out than came in'));
  assert.ok(!short.share.some((s) => s.includes('kept')));
  const empty = tell(periodOf('2026-11', '2026-12-15')!, {
    ...figures,
    income: 0,
    spent: 0,
    previous: null,
    payments: 0,
    noSpendDays: 0,
    fixed: 0,
    categories: [],
    merchants: [],
    biggest: null,
    busiestDay: null,
    trips: [],
  });
  assert.deepEqual([empty.keptPct, empty.fixedPct, empty.highlights, empty.share], [null, null, [], []]);
});

test('a year names its most expensive and its lightest month', () => {
  const r = tell(periodOf('2025', '2026-12-15')!, {
    ...figures,
    months: [
      { month: '2025-01-01', income: 250000, spent: 180000 },
      { month: '2025-07-01', income: 250000, spent: 320000 },
      { month: '2025-12-01', income: 250000, spent: 210000 },
    ],
  });
  assert.ok(
    r.highlights.some((h) => h.startsWith('July was your most expensive month (€3,200), January the lightest')),
  );
  assert.ok(r.share.includes('Most expensive month: July'));
  assert.ok(r.highlights[0].startsWith('In 2025 you kept'));
  // A year that still runs does not call its unfinished month the lightest.
  const running = tell(periodOf('2026', '2026-12-15')!, {
    ...figures,
    months: [
      { month: '2026-10-01', income: 250000, spent: 320000 },
      { month: '2026-11-01', income: 250000, spent: 210000 },
      { month: '2026-12-01', income: 250000, spent: 90000 },
    ],
  });
  assert.ok(running.highlights.some((h) => h.includes('November the lightest')));
});
