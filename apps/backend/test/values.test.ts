/** The shared checks and formats of src/values.ts. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDay, isUuid, money, money0 } from '../src/values.js';

test('isDay takes a day on the calendar, written YYYY-MM-DD', () => {
  for (const d of ['2026-12-13', '2028-02-29', '2026-01-01']) assert.equal(isDay(d), true, d);
  for (const d of [
    '2026-02-30',
    '2027-02-29',
    '2026-13-01',
    '2026-12-32',
    '2026-1-01',
    '13-12-2026',
    '2026-12-13T10:00',
    '',
    null,
    20261213,
  ])
    assert.equal(isDay(d), false, String(d));
});

test('isUuid takes an id in the form the database makes them', () => {
  assert.equal(isUuid('64a4fb93-beeb-4f96-baaa-c88b3a305b1d'), true);
  assert.equal(isUuid('64A4FB93-BEEB-4F96-BAAA-C88B3A305B1D'), true);
  for (const v of ['64a4fb93', 'not-a-uuid-but-thirty-six-characters', 42, undefined])
    assert.equal(isUuid(v), false, String(v));
});

test('money shows cents as euros; money0 rounds to whole euros', () => {
  assert.equal(money(123450), '€1,234.50');
  assert.equal(money(-995), '-€9.95');
  assert.equal(money0(123450), '€1,235');
  assert.equal(money0(123449), '€1,234');
});
