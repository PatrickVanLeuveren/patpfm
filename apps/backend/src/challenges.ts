/**
 * Challenges: something short to try with your money. A weekend without spending, a week under
 * your usual, four weeks with each a euro more to savings. Each has its days and, where it needs
 * one, an amount fixed at the start; how it stands follows from the transactions, so a challenge is
 * lost the moment a payment breaks it and won the day after its last day.
 */
import { addDays, diffDays, toDate, type Day } from './dates.js';
import type { Client } from './db.js';
import { msg, plural, t } from './i18n.js';
import { locale } from './language.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { ensureRule } from './subscriptions.js';
import { money0 } from './values.js';

type Db = Pick<Client, 'query'>;
export const KINDS = ['no_spend_weekend', 'week_under_usual', 'save_more_each_week'] as const;
export type Kind = (typeof KINDS)[number];
export type Status = 'active' | 'won' | 'lost' | 'stopped';

/** In English; `t(TITLES[kind])` where it is answered or written into a nudge. */
export const TITLES: Record<Kind, string> = {
  no_spend_weekend: msg('A no-spend weekend'),
  week_under_usual: msg('A week under your usual'),
  save_more_each_week: msg('A euro more each week'),
};
/** The weeks a usual week is taken from, and how many of them there must at least be payments in. */
const USUAL_WEEKS = 8;
const USUAL_AT_LEAST = 4;
/** Saving a euro more each week: four weeks, the first with this much, unless more was usual. */
export const SAVE_WEEKS = 4;
export const SAVE_START = 5_00;
const SAVE_STEP = 1_00;

export interface ChallengeRow {
  id: string;
  kind: Kind;
  startsOn: Day;
  endsOn: Day;
  status: Status;
  target: number | null;
}
/** What the transactions say about the days of a challenge. */
export interface Seen {
  /** Spent apart from fixed costs, from the first day up to today. */
  spent: number;
  /** save_more_each_week: what went to savings in each of its weeks. */
  savedPerWeek: number[];
}

/** The Saturday and Sunday to try it on: this weekend while it is Saturday or earlier, else the next. */
export function weekend(today: Day): { startsOn: Day; endsOn: Day } {
  const weekday = toDate(today).getUTCDay(); // 0 is Sunday, 6 is Saturday
  const startsOn = addDays(today, weekday === 0 ? 6 : 6 - weekday);
  return { startsOn, endsOn: addDays(startsOn, 1) };
}

/** The days of a challenge started today. */
export function daysOf(kind: Kind, today: Day): { startsOn: Day; endsOn: Day } {
  if (kind === 'no_spend_weekend') return weekend(today);
  return { startsOn: today, endsOn: addDays(today, (kind === 'week_under_usual' ? 7 : SAVE_WEEKS * 7) - 1) };
}

/** What a week of save_more_each_week asks: a euro more than the week before. */
export const needInWeek = (target: number, week: number) => target + week * SAVE_STEP;

/**
 * Where a challenge stands: pure, so it can be tested without a database. It is never judged on
 * the future: a week still running cannot be lost for what has not been saved yet.
 */
export function judge(c: ChallengeRow, seen: Seen, today: Day): { status: Status; progress: string } {
  if (c.status === 'stopped') return { status: 'stopped', progress: t('You stopped it.') };
  const over = today > c.endsOn;
  const ahead = today < c.startsOn;
  const left = diffDays(c.endsOn, today) + 1;
  const days = (n: number) => plural(n, '{n} day', '{n} days');
  if (c.kind === 'no_spend_weekend') {
    if (seen.spent > 0)
      return { status: 'lost', progress: t('You spent {amount} this weekend.', { amount: money0(seen.spent) }) };
    if (over) return { status: 'won', progress: t('A whole weekend without spending.') };
    return {
      status: 'active',
      progress: ahead
        ? t('Starts on Saturday, in {days}.', { days: days(diffDays(c.startsOn, today)) })
        : t('Nothing spent so far. {days} to go.', { days: days(left) }),
    };
  }
  if (c.kind === 'week_under_usual') {
    const target = c.target ?? 0;
    if (seen.spent > target)
      return {
        status: 'lost',
        progress: t('You spent {amount}, over your usual {usual}.', {
          amount: money0(seen.spent),
          usual: money0(target),
        }),
      };
    if (over)
      return {
        status: 'won',
        progress: t('You spent {amount}, {less} under your usual.', {
          amount: money0(seen.spent),
          less: money0(target - seen.spent),
        }),
      };
    return {
      status: 'active',
      progress: t('{amount} of {usual} spent, {left} left for {days}.', {
        amount: money0(seen.spent),
        usual: money0(target),
        left: money0(target - seen.spent),
        days: days(left),
      }),
    };
  }
  const target = c.target ?? SAVE_START;
  const passed = Math.min(SAVE_WEEKS, Math.max(0, Math.floor(diffDays(today, c.startsOn) / 7)));
  for (let w = 0; w < passed; w++)
    if ((seen.savedPerWeek[w] ?? 0) < needInWeek(target, w))
      return {
        status: 'lost',
        progress: t('Week {week} asked for {asked} to savings; {saved} went.', {
          week: w + 1,
          asked: money0(needInWeek(target, w)),
          saved: money0(seen.savedPerWeek[w] ?? 0),
        }),
      };
  if (over) return { status: 'won', progress: t('Four weeks, each with a euro more to savings.') };
  const need = needInWeek(target, passed);
  const saved = seen.savedPerWeek[passed] ?? 0;
  return {
    status: 'active',
    progress:
      saved >= need
        ? t('Week {week} of {weeks}: {saved} to savings, done for this week.', {
            week: passed + 1,
            weeks: SAVE_WEEKS,
            saved: money0(saved),
          })
        : t('Week {week} of {weeks}: {saved} of {asked} to savings.', {
            week: passed + 1,
            weeks: SAVE_WEEKS,
            saved: money0(saved),
            asked: money0(need),
          }),
  };
}

/** Spending someone chooses: money going out that is not a fixed cost and not between own accounts. */
const CHOSEN = `amount < 0 AND NOT is_internal_transfer AND recurring_series_id IS NULL AND status <> 'reversed'`;

async function seen(c: Db, userId: string, x: ChallengeRow, today: Day): Promise<Seen> {
  const to = today < x.endsOn ? today : x.endsOn;
  const spent = (
    await c.query<{ spent: number }>(
      `SELECT coalesce(sum(-amount - shared_out), 0)::bigint AS spent FROM transaction
        WHERE user_id = $1 AND booking_date BETWEEN $2 AND $3 AND ${CHOSEN}`,
      [userId, x.startsOn, to],
    )
  ).rows[0].spent;
  if (x.kind !== 'save_more_each_week') return { spent, savedPerWeek: [] };
  const { rows } = await c.query<{ week: number; saved: number }>(
    `SELECT ((t.booking_date - $2::date) / 7)::int AS week, sum(t.amount)::bigint AS saved
       FROM transaction t JOIN account a ON a.id = t.account_id AND a.user_id = t.user_id AND a.type = 'savings'
      WHERE t.user_id = $1 AND t.booking_date BETWEEN $2 AND $3 AND t.amount > 0 AND t.status <> 'reversed' GROUP BY 1`,
    [userId, x.startsOn, to],
  );
  const savedPerWeek = Array.from({ length: SAVE_WEEKS }, () => 0);
  for (const r of rows) savedPerWeek[r.week] = r.saved;
  return { spent, savedPerWeek };
}

/** What a usual week costs: chosen spending per week over the eight weeks before; null with too little to go on. */
async function usualWeek(c: Db, userId: string, today: Day) {
  const { rows } = await c.query<{ spent: number; weeks: number }>(
    `SELECT coalesce(sum(-amount - shared_out), 0)::bigint AS spent, count(DISTINCT (($3::date - booking_date - 1) / 7))::int AS weeks
       FROM transaction WHERE user_id = $1 AND booking_date >= $2 AND booking_date < $3 AND ${CHOSEN}`,
    [userId, addDays(today, -USUAL_WEEKS * 7), today],
  );
  return rows[0].weeks >= USUAL_AT_LEAST ? Math.round(rows[0].spent / USUAL_WEEKS) : null;
}

const hasSavings = async (c: Db, userId: string) =>
  !!(
    await c.query(`SELECT 1 FROM account WHERE user_id = $1 AND type = 'savings' AND status = 'active' LIMIT 1`, [
      userId,
    ])
  ).rowCount;

const COLUMNS = `id, kind, starts_on AS "startsOn", ends_on AS "endsOn", status, target`;
const dayName = (d: Day) =>
  toDate(d).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

const view = (x: ChallengeRow, s: Seen, today: Day) => {
  const j =
    x.status === 'active'
      ? judge(x, s, today)
      : { status: x.status, progress: judge({ ...x, status: 'active' }, s, addDays(x.endsOn, 1)).progress };
  const length = diffDays(x.endsOn, x.startsOn) + 1;
  const daysLeft = Math.max(0, Math.min(length, diffDays(x.endsOn, today) + 1));
  return {
    ...x,
    title: t(TITLES[x.kind]),
    status: x.status === 'stopped' ? ('stopped' as const) : j.status,
    progress: x.status === 'stopped' ? t('You stopped it.') : j.progress,
    daysLeft,
    donePct: Math.round(((length - daysLeft) / length) * 100),
  };
};

/** What can be started today, with its days and amount. A kind that cannot be judged for this user is not offered. */
async function offer(c: Db, userId: string, kind: Kind, today: Day) {
  const days = daysOf(kind, today);
  if (kind === 'no_spend_weekend')
    return {
      kind,
      title: t(TITLES[kind]),
      ...days,
      target: null,
      what: t(
        'Spend nothing on {day} and the Sunday after it. Rent, subscriptions and other fixed costs do not count.',
        { day: dayName(days.startsOn) },
      ),
    };
  if (kind === 'week_under_usual') {
    const usual = await usualWeek(c, userId, today);
    return usual && usual > 0
      ? {
          kind,
          title: t(TITLES[kind]),
          ...days,
          target: usual,
          what: t(
            'Seven days, from today, in which you spend less than the {amount} a week costs you on average. Fixed costs do not count.',
            { amount: money0(usual) },
          ),
        }
      : null;
  }
  return (await hasSavings(c, userId))
    ? {
        kind,
        title: t(TITLES[kind]),
        ...days,
        target: SAVE_START,
        what: t(
          'Four weeks, from today: {amount} to your savings account in the first week, and each week a euro more than the week before.',
          { amount: money0(SAVE_START) },
        ),
      }
    : null;
}

export async function challenges(c: Db, userId: string, today: Day) {
  const { rows } = await c.query<ChallengeRow>(
    `SELECT ${COLUMNS} FROM challenge WHERE user_id = $1 ORDER BY coalesce(ended_at, created_at) DESC, id`,
    [userId],
  );
  const active = [];
  for (const x of rows.filter((r) => r.status === 'active'))
    active.push(view(x, await seen(c, userId, x, today), today));
  const ended = rows.filter((r) => r.status !== 'active');
  const past = [];
  for (const x of ended.slice(0, 10)) past.push(view(x, await seen(c, userId, x, today), today));
  const judged = ended.filter((r) => r.status !== 'stopped');
  const firstLost = judged.findIndex((r) => r.status === 'lost');
  const offers = [];
  for (const kind of KINDS)
    if (!active.some((a) => a.kind === kind)) {
      const o = await offer(c, userId, kind, today);
      if (o) offers.push(o);
    }
  return {
    active: active.sort((a, b) => a.endsOn.localeCompare(b.endsOn)),
    offers,
    past,
    streak: firstLost < 0 ? judged.length : firstLost,
    won: judged.filter((r) => r.status === 'won').length,
  };
}

export class ChallengeError extends Error {}

/** Starts a challenge of a kind that is offered now; the amount it has is fixed here. */
export async function startChallenge(c: Db, userId: string, today: Day, kind: Kind) {
  if (
    (await c.query(`SELECT 1 FROM challenge WHERE user_id = $1 AND kind = $2 AND status = 'active'`, [userId, kind]))
      .rowCount
  )
    throw new ChallengeError(t('This challenge is already running'));
  const o = await offer(c, userId, kind, today);
  if (!o) throw new ChallengeError(t('This challenge cannot be started yet'));
  await c.query(`INSERT INTO challenge (user_id, kind, starts_on, ends_on, target) VALUES ($1, $2, $3, $4, $5)`, [
    userId,
    kind,
    o.startsOn,
    o.endsOn,
    o.target,
  ]);
}

export const stopChallenge = async (c: Db, userId: string, id: string) =>
  !!(
    await c.query(
      `UPDATE challenge SET status = 'stopped', ended_at = now() WHERE user_id = $1 AND id = $2 AND status = 'active'`,
      [userId, id],
    )
  ).rowCount;

export const CHALLENGE_RULE: RuleInput = {
  name: 'A challenge ended',
  trigger: { type: 'event', event: 'challenge_done' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: '{{headline_text}}', body: '{{why_text}}' },
};

/**
 * A step of bringing a user up to date: the challenges that run are judged on the fresh
 * transactions, and one that ended is kept as won or lost. Returns those that ended now, for the nudge.
 */
export async function settleChallenges(c: Db, userId: string, today: Day) {
  const { rows } = await c.query<ChallengeRow>(
    `SELECT ${COLUMNS} FROM challenge WHERE user_id = $1 AND status = 'active'`,
    [userId],
  );
  const ended = [];
  for (const x of rows) {
    const j = judge(x, await seen(c, userId, x, today), today);
    if (j.status === 'active') continue;
    await c.query(`UPDATE challenge SET status = $3, ended_at = now() WHERE user_id = $1 AND id = $2`, [
      userId,
      x.id,
      j.status,
    ]);
    ended.push({ ...x, status: j.status, title: t(TITLES[x.kind]), progress: j.progress });
  }
  return ended;
}

/** The step: settles the challenges and tells the user about each one that ended, once. A historical load tells nothing. */
export async function checkChallenges(c: Client, userId: string, today: Day, historical: boolean) {
  const ended = await settleChallenges(c, userId, today);
  if (!ended.length || historical) return;
  await ensureRule(c, userId, 'challenge_done', CHALLENGE_RULE);
  await evaluateRules(
    c,
    userId,
    today,
    'challenge_done',
    ended.map((x) => ({
      id: x.id,
      name: x.title,
      amount: x.target ?? 0,
      date: x.endsOn,
      key: `challenge-${x.id}`,
      vars: {
        headline_text:
          x.status === 'won'
            ? t('You made it: {challenge}', { challenge: x.title.toLowerCase() })
            : t('Not this time: {challenge}', { challenge: x.title.toLowerCase() }),
        why_text:
          x.status === 'won'
            ? t('{progress} Ready for the next one?', { progress: x.progress })
            : t('{progress} You can start it again whenever you like.', { progress: x.progress }),
      },
    })),
  );
}
