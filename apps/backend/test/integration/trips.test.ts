/**
 * Trips, through the API: payments on the days of a trip get its tag by themselves, also the ones
 * that come in later; fixed costs, income and what the user took out stay out; a payment tagged by
 * hand counts; other days and another name move the tag; and a trip is its user's alone.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Trip, TripSummary } from '@patpfm/api-contract';
import { addUser, type Client, signIn, skip, startApp, type TestApp } from './harness.js';

const CURRENT = 'NL91TEST0000000096';
const OTHERS = 'NL91TEST0000000097';

describe('trips', { skip }, () => {
  let t: TestApp;
  let owner: Client;
  let other: Client;
  let d: TestApp['src']['dates'];
  let day: (n: number) => string;
  let trip: Trip;

  const pay = (externalId: string, n: number, amount: number, name: string, accountRef = CURRENT) => ({
    externalId,
    accountRef,
    bookingDate: day(n),
    amount,
    description: name.toUpperCase(),
    counterpartyName: name,
  });
  /** The user's transactions by the name of the other party, with their tags. */
  const byName = async (who: Client = owner) =>
    Object.fromEntries(
      (
        (await who.get('/api/transactions?limit=200')).items as { id: string; counterparty: string; tags: string[] }[]
      ).map((x) => [x.counterparty, x]),
    );
  const tagged = async (who: Client = owner) =>
    Object.values(await byName(who))
      .filter((x) => x.tags.length)
      .map((x) => `${x.counterparty}:${x.tags.join('+')}`)
      .sort();

  before(async () => {
    t = await startApp();
    owner = await signIn(t);
    other = (await addUser(t, owner, 'noa')).client;
    d = t.src.dates;
    day = (n) => d.addDays(d.today(), n);
    await owner.ok('POST', '/api/accounts', { name: 'Current', ref: CURRENT, type: 'current', balance: 500000 }, 201);
    await other.ok('POST', '/api/accounts', { name: 'Current', ref: OTHERS, type: 'current', balance: 500000 }, 201);
    await owner.ok('POST', '/api/transactions/batch', {
      transactions: [
        // Eight weeks at home, €20 every other day: €10 a day.
        ...Array.from({ length: 28 }, (_, i) => pay(`home-${i}`, -10 - i * 2, -2000, `Shop ${i}`)),
        pay('flight', -30, -18000, 'Air Lisboa'),
        pay('hotel', -3, -30000, 'Hotel Alfama'),
        pay('dinner', -2, -6000, 'Tasca'),
        pay('salary', -2, 250000, 'Werkgever'),
      ],
    });
    await other.ok('POST', '/api/transactions/batch', {
      transactions: [pay('theirs', -2, -4000, 'Elsewhere', OTHERS)],
    });
  });
  after(() => t?.close());

  test('a trip tags the payments of its days, not income or what was paid on other days', async () => {
    trip = (await owner.ok('POST', '/api/trips', { name: 'Lisbon', startsOn: day(-3), endsOn: day(2) }, 201)) as Trip;
    assert.equal(trip.tag, 'lisbon');
    assert.equal(trip.state, 'now');
    assert.equal(trip.days, 6);
    assert.equal(trip.total, 36000);
    assert.equal(trip.count, 2);
    assert.deepEqual(await tagged(), ['Hotel Alfama:lisbon', 'Tasca:lisbon']);
    // The other user paid on the same day: theirs is not touched.
    assert.deepEqual(await tagged(other), []);
  });

  test('a payment that comes in during the trip gets the tag by itself', async () => {
    await owner.ok('POST', '/api/transactions/batch', { transactions: [pay('tram', 0, -700, 'Tram 28')] });
    assert.deepEqual((await byName())['Tram 28'].tags, ['lisbon']);
  });

  test('a payment taken out stays out, and one tagged by hand counts', async () => {
    const x = await byName();
    await owner.ok('PATCH', `/api/transactions/${x['Tasca'].id}`, { tags: [] });
    await owner.ok('PATCH', `/api/transactions/${x['Air Lisboa'].id}`, { tags: ['lisbon'] });
    // The next payment brings the user up to date again: the dinner does not get its tag back.
    await owner.ok('POST', '/api/transactions/batch', { transactions: [pay('coffee', 0, -300, 'Pastelaria')] });
    assert.deepEqual(await tagged(), [
      'Air Lisboa:lisbon',
      'Hotel Alfama:lisbon',
      'Pastelaria:lisbon',
      'Tram 28:lisbon',
    ]);
    // Put back by hand, it is part of the trip again, and stays so.
    await owner.ok('PATCH', `/api/transactions/${x['Tasca'].id}`, { tags: ['lisbon'] });
    await owner.ok('PATCH', `/api/transactions/${x['Tasca'].id}`, { tags: [] });
  });

  test('the summary: before and during, per day against a day at home, per category and per day', async () => {
    const s = (await owner.get(`/api/trips/${trip.id}`)) as TripSummary;
    assert.equal(s.trip.total, 18000 + 30000 + 700 + 300);
    assert.equal(s.before, 18000);
    assert.equal(s.during, 31000);
    assert.equal(s.after, 0);
    // Four days have passed: the first day up to today.
    assert.equal(s.perDay, 7750);
    assert.equal(s.byDay.length, 4);
    assert.deepEqual(
      s.byDay.map((x) => x.amount),
      [30000, 0, 0, 1000],
    );
    // At home: 28 payments of €20 in the 84 days before, and the flight, which belongs to the trip, not counted.
    // The first payment was 64 days before today, 61 before the trip.
    assert.equal(s.usualPerDay, Math.round((28 * 2000) / 61));
    assert.equal(s.payments[0].name, 'Hotel Alfama');
    assert.equal(
      s.categories.reduce((a, c) => a + c.amount, 0),
      s.trip.total,
    );
    const list = (await owner.get('/api/trips')) as Trip[];
    assert.equal(list.length, 1);
    assert.equal(list[0].total, s.trip.total);
  });

  test('other days and another name move the tag', async () => {
    const changed = (await owner.ok('PUT', `/api/trips/${trip.id}`, {
      name: 'Lisbon 2',
      startsOn: day(-1),
      endsOn: day(2),
    })) as Trip;
    assert.equal(changed.tag, 'lisbon 2');
    // The hotel was paid on a day that is no longer part of it; the flight was tagged by hand and stays.
    assert.deepEqual(await tagged(), ['Air Lisboa:lisbon 2', 'Pastelaria:lisbon 2', 'Tram 28:lisbon 2']);
    // Back to the first days: the hotel is in again, the dinner the user took out is not.
    await owner.ok('PUT', `/api/trips/${trip.id}`, { name: 'Lisbon', startsOn: day(-3), endsOn: day(2) });
    assert.deepEqual(await tagged(), [
      'Air Lisboa:lisbon',
      'Hotel Alfama:lisbon',
      'Pastelaria:lisbon',
      'Tram 28:lisbon',
    ]);
  });

  test('what is no trip is refused', async () => {
    const wrong = await owner.ok('POST', '/api/trips', { name: 'Rome', startsOn: day(5), endsOn: day(3) }, 400);
    assert.equal(wrong.field, 'endsOn');
    await owner.ok('POST', '/api/trips', { name: 'Rome', startsOn: day(0), endsOn: day(200) }, 400);
    await owner.ok('POST', '/api/trips', { name: 'Rome!', startsOn: day(0), endsOn: day(2) }, 400);
    await owner.ok('POST', '/api/trips', { name: 'LISBON', startsOn: day(10), endsOn: day(12) }, 409);
  });

  test('another user cannot see, change or remove it, and can have a trip of the same name', async () => {
    await other.ok('GET', `/api/trips/${trip.id}`, undefined, 404);
    await other.ok('PUT', `/api/trips/${trip.id}`, { name: 'Mine', startsOn: day(-3), endsOn: day(2) }, 404);
    await other.ok('DELETE', `/api/trips/${trip.id}`, undefined, 404);
    assert.deepEqual(await other.get('/api/trips'), []);
    const theirs = (await other.ok(
      'POST',
      '/api/trips',
      { name: 'Lisbon', startsOn: day(-3), endsOn: day(2) },
      201,
    )) as Trip;
    assert.equal(theirs.total, 4000);
    assert.deepEqual(await tagged(other), ['Elsewhere:lisbon']);
    assert.equal(((await owner.get(`/api/trips/${trip.id}`)) as TripSummary).trip.count, 4);
  });

  test('a trip removed takes its tag with it', async () => {
    await owner.ok('DELETE', `/api/trips/${trip.id}`);
    assert.deepEqual(await tagged(), []);
    assert.deepEqual(await owner.get('/api/trips'), []);
    await owner.ok('GET', `/api/trips/${trip.id}`, undefined, 404);
    // The other user's trip of the same name is still theirs.
    assert.deepEqual(await tagged(other), ['Elsewhere:lisbon']);
  });
});
