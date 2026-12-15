/** Challenges as pure logic: the days of each kind, and where one stands on what was spent and saved. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ChallengeRow, daysOf, judge, needInWeek, type Seen, weekend } from '../src/challenges.js';

const nothing: Seen = { spent: 0, savedPerWeek: [] };
const row = (kind: ChallengeRow['kind'], startsOn: string, endsOn: string, target: number | null): ChallengeRow => ({
  id: 'x',
  kind,
  startsOn,
  endsOn,
  status: 'active',
  target,
});

test('the weekend to try it on', () => {
  // 15 December 2026 is a Tuesday.
  assert.deepEqual(weekend('2026-12-15'), { startsOn: '2026-12-19', endsOn: '2026-12-20' });
  assert.deepEqual(weekend('2026-12-19'), { startsOn: '2026-12-19', endsOn: '2026-12-20' }, 'on Saturday: today');
  assert.deepEqual(weekend('2026-12-20'), { startsOn: '2026-12-26', endsOn: '2026-12-27' }, 'on Sunday: the next');
  assert.deepEqual(daysOf('week_under_usual', '2026-12-15'), { startsOn: '2026-12-15', endsOn: '2026-12-21' });
  assert.deepEqual(daysOf('save_more_each_week', '2026-12-15'), { startsOn: '2026-12-15', endsOn: '2027-01-11' });
});

test('a no-spend weekend is lost on the first payment and won the day after', () => {
  const c = row('no_spend_weekend', '2026-12-19', '2026-12-20', null);
  assert.equal(judge(c, nothing, '2026-12-16').status, 'active');
  assert.match(judge(c, nothing, '2026-12-16').progress, /in 3 days/);
  assert.match(judge(c, nothing, '2026-12-19').progress, /2 days to go/);
  assert.equal(judge(c, nothing, '2026-12-20').status, 'active', 'not won while the Sunday runs');
  assert.equal(judge(c, nothing, '2026-12-21').status, 'won');
  assert.deepEqual(judge(c, { spent: 450, savedPerWeek: [] }, '2026-12-19'), {
    status: 'lost',
    progress: 'You spent €5 this weekend.',
  });
});

test('a week under your usual', () => {
  const c = row('week_under_usual', '2026-12-15', '2026-12-21', 150_00);
  const at = (spent: number, today: string) => judge(c, { spent, savedPerWeek: [] }, today);
  assert.deepEqual(at(60_00, '2026-12-17'), { status: 'active', progress: '€60 of €150 spent, €90 left for 5 days.' });
  assert.equal(at(150_00, '2026-12-21').status, 'active', 'exactly the usual is not over it');
  assert.equal(at(150_01, '2026-12-17').status, 'lost');
  assert.deepEqual(at(120_00, '2026-12-22'), { status: 'won', progress: 'You spent €120, €30 under your usual.' });
});

test('a euro more each week: a week is judged when it is over', () => {
  const c = row('save_more_each_week', '2026-12-01', '2026-12-28', 5_00);
  assert.deepEqual(
    [0, 1, 2, 3].map((w) => needInWeek(5_00, w)),
    [5_00, 6_00, 7_00, 8_00],
  );
  const at = (savedPerWeek: number[], today: string) => judge(c, { spent: 0, savedPerWeek }, today);
  assert.equal(at([0], '2026-12-07').status, 'active', 'the first week still runs');
  assert.equal(at([0], '2026-12-08').status, 'lost');
  assert.match(at([5_00, 2_00], '2026-12-10').progress, /Week 2 of 4: €2 of €6/);
  assert.match(at([5_00, 6_00], '2026-12-10').progress, /done for this week/);
  assert.equal(at([5_00, 5_00], '2026-12-15').status, 'lost', 'the same as the week before is not a euro more');
  assert.equal(at([5_00, 6_00, 7_00, 8_00], '2026-12-28').status, 'active');
  assert.equal(at([5_00, 6_00, 7_00, 8_00], '2026-12-29').status, 'won');
  assert.equal(at([5_00, 6_00, 7_00, 7_99], '2026-12-29').status, 'lost');
});

test('a stopped challenge stays stopped', () => {
  const c = { ...row('no_spend_weekend', '2026-12-19', '2026-12-20', null), status: 'stopped' as const };
  assert.equal(judge(c, { spent: 999, savedPerWeek: [] }, '2026-12-25').status, 'stopped');
});
