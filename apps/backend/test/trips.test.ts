/** Trips, as pure logic: what is accepted as one, and the summary of what was paid for it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTrip, type Slice, summarise, TripError, TRIP_MAX_DAYS, tripState } from '../src/trips.js';

const refused = (b: Parameters<typeof readTrip>[0], field: string) =>
  assert.throws(
    () => readTrip(b),
    (e: unknown) => e instanceof TripError && e.field === field,
  );
const label = (categoryId: string) => ({ category: categoryId.toUpperCase(), icon: '•' });

test('the tag of a trip is its name as a tag', () => {
  assert.deepEqual(readTrip({ name: '  Lisbon   2027 ', startsOn: '2027-05-01', endsOn: '2027-05-05' }), {
    name: 'Lisbon 2027',
    tag: 'lisbon 2027',
    startsOn: '2027-05-01',
    endsOn: '2027-05-05',
  });
  // One day is a trip too.
  assert.equal(readTrip({ name: 'Day out', startsOn: '2027-05-01', endsOn: '2027-05-01' }).tag, 'day out');
});

test('a trip needs a usable name and days in order, at most three months', () => {
  refused({ name: '   ', startsOn: '2027-05-01', endsOn: '2027-05-05' }, 'name');
  refused({ name: 'Rome!', startsOn: '2027-05-01', endsOn: '2027-05-05' }, 'name');
  refused({ name: 'Rome', startsOn: '2027-05-05', endsOn: '2027-05-01' }, 'endsOn');
  refused({ name: 'Rome', startsOn: '2027-01-01', endsOn: '2027-04-03' }, 'endsOn');
  assert.equal(TRIP_MAX_DAYS, 92);
  assert.ok(readTrip({ name: 'Rome', startsOn: '2027-01-01', endsOn: '2027-04-02' }));
});

test('a trip is upcoming, now or over by the day', () => {
  const t = { startsOn: '2027-05-01', endsOn: '2027-05-05' };
  assert.equal(tripState(t, '2027-04-30'), 'upcoming');
  assert.equal(tripState(t, '2027-05-01'), 'now');
  assert.equal(tripState(t, '2027-05-05'), 'now');
  assert.equal(tripState(t, '2027-05-06'), 'over');
});

const slices: Slice[] = [
  { id: 'flight', day: '2027-03-10', categoryId: 'transport', spent: 18000, name: 'Air' },
  { id: 'hotel', day: '2027-05-01', categoryId: 'stays', spent: 30000, name: 'Hotel' },
  // One dinner divided over two categories: one payment in the list, two categories.
  { id: 'dinner', day: '2027-05-02', categoryId: 'restaurants', spent: 4000, name: 'Tasca' },
  { id: 'dinner', day: '2027-05-02', categoryId: 'drinks', spent: 2000, name: 'Tasca' },
  { id: 'taxi', day: '2027-05-07', categoryId: 'transport', spent: 3000, name: 'Taxi' },
];

test('the summary of a trip that is over', () => {
  const s = summarise({ startsOn: '2027-05-01', endsOn: '2027-05-04' }, '2027-06-01', slices, 2500, label);
  assert.equal(s.before, 18000);
  assert.equal(s.during, 36000);
  assert.equal(s.after, 3000);
  assert.equal(s.perDay, 9000);
  assert.equal(s.usualPerDay, 2500);
  assert.deepEqual(
    s.categories.map((c) => [c.categoryId, c.amount]),
    [
      ['stays', 30000],
      ['transport', 21000],
      ['restaurants', 4000],
      ['drinks', 2000],
    ],
  );
  assert.deepEqual(s.byDay, [
    { day: '2027-05-01', amount: 30000 },
    { day: '2027-05-02', amount: 6000 },
    { day: '2027-05-03', amount: 0 },
    { day: '2027-05-04', amount: 0 },
  ]);
  assert.deepEqual(
    s.payments.map((p) => [p.id, p.amount]),
    [
      ['hotel', 30000],
      ['flight', 18000],
      ['dinner', 6000],
      ['taxi', 3000],
    ],
  );
});

test('a trip that runs counts the days that have passed; one that has not started has no per day', () => {
  const t = { startsOn: '2027-05-01', endsOn: '2027-05-04' };
  const now = summarise(t, '2027-05-02', slices, null, label);
  assert.equal(now.perDay, 18000);
  assert.equal(now.byDay.length, 2);
  const ahead = summarise(t, '2027-04-01', slices.slice(0, 1), null, label);
  assert.equal(ahead.perDay, null);
  assert.deepEqual(ahead.byDay, []);
  assert.equal(ahead.before, 18000);
});
