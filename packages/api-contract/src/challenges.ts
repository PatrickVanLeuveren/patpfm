import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

const KINDS = ['no_spend_weekend', 'week_under_usual', 'save_more_each_week'] as const;
const Kind = (errorMessage?: string) =>
  Type.Enum(KINDS, {
    description:
      'no_spend_weekend: nothing spent on a Saturday and Sunday apart from fixed costs; week_under_usual: seven days of spending under the usual week; save_more_each_week: four weeks, each with a euro more to savings than the week before',
    ...(errorMessage ? { errorMessage } : {}),
  });

export const Challenge = Answer({
  id: Id(),
  kind: Kind(),
  title: Type.String(),
  startsOn: Day(),
  endsOn: Day(),
  status: Type.Enum(['active', 'won', 'lost', 'stopped'], {
    description: 'active: it runs or has not started; won, lost: how it ended; stopped: the user ended it',
  }),
  target: OrNull(Cents(), {
    description:
      'week_under_usual: what may be spent; save_more_each_week: what goes to savings in the first week; null for a no-spend weekend',
  }),
  progress: Type.String({ description: 'Where it stands, in a sentence' }),
  daysLeft: Type.Integer({ description: 'Days still to go, today included; 0 once it has ended' }),
  donePct: Type.Integer({ description: 'How much of its days have passed, 0 to 100' }),
});
export type Challenge = Static<typeof Challenge>;

export const ChallengeOffer = Answer({
  kind: Kind(),
  title: Type.String(),
  what: Type.String({ description: 'What it asks, with the days and the amount it would have when started today' }),
  startsOn: Day(),
  endsOn: Day(),
  target: OrNull(Cents()),
});
export type ChallengeOffer = Static<typeof ChallengeOffer>;

export const ChallengesAnswer = Answer({
  active: Type.Array(Challenge),
  offers: Type.Array(ChallengeOffer, { description: 'What can be started now: the kinds that are not running' }),
  past: Type.Array(Challenge, { description: 'The last ten that ended, the latest first' }),
  streak: Type.Integer({ description: 'How many were won in a row, up to the last one that ended' }),
  won: Type.Integer({ description: 'How many were won in all' }),
});
export type ChallengesAnswer = Static<typeof ChallengesAnswer>;

export const Challenges = {
  list: route('GET', '/api/challenges', { response: { 200: ChallengesAnswer } }),
  start: route('POST', '/api/challenges', {
    body: Body({ kind: Kind('Choose a challenge') }),
    response: { 201: ChallengesAnswer, 409: Problem },
  }),
  stop: route('DELETE', '/api/challenges/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};
