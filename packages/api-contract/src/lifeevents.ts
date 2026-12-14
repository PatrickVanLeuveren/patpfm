import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

export const LIFE_EVENT_KINDS = ['living_together', 'home_bought', 'wedding', 'baby'] as const;
export type LifeEventKind = (typeof LIFE_EVENT_KINDS)[number];

export const LifeKind = Answer({
  kind: Type.Enum(LIFE_EVENT_KINDS),
  icon: Type.String(),
  planned: Type.String({ description: 'Said of a planned event, e.g. Buying a home' }),
  happened: Type.String({ description: 'Said of one that happened, e.g. Bought a home' }),
});
export type LifeKind = Static<typeof LifeKind>;

export const PlanGoalView = Answer({
  key: Type.String(),
  name: Type.String(),
  amount: Cents({ description: 'An example amount to save, to change before saving for it' }),
  categoryId: OrNull(Id()),
  targetDate: Day({
    description: 'When to have it: the day of the event, or a year from today when that is close or past',
  }),
  why: Type.String(),
  goal: OrNull(
    Answer({
      id: Id(),
      target: Cents(),
      balance: Cents(),
      progress: Type.Number({ description: 'Percent saved, one decimal' }),
    }),
  ),
});
export type PlanGoalView = Static<typeof PlanGoalView>;

export const PlanCheckView = Answer({
  key: Type.String(),
  text: Type.String(),
  href: OrNull(Type.String({ description: 'Where in the app it is done, as a screen hash' })),
  done: Type.Boolean(),
});
export type PlanCheckView = Static<typeof PlanCheckView>;

export const PlanChangeView = Answer({
  key: Type.String(),
  name: Type.String(),
  amount: Cents({
    description: 'Per time it comes (every month or every quarter): negative is more going out, positive is more left',
  }),
  from: Day({ description: 'The first day it counts: the day of the event plus the months it waits' }),
  every: Type.Union([Type.Literal(1), Type.Literal(3)], { description: 'Every month (1) or every quarter (3)' }),
  way: Type.Enum(['out', 'in'], {
    description: 'out: it costs money (the amount is 0 or less); in: it leaves more (0 or more)',
  }),
  why: Type.String(),
  own: Type.Boolean({ description: 'The user set the amount; otherwise an example or worked out from their payments' }),
  ahead: Type.Boolean({
    description: 'Its first day is still to come, so it counts in the year ahead (GET /api/outlook/year)',
  }),
});
export type PlanChangeView = Static<typeof PlanChangeView>;

export const LifeEventView = Answer({
  id: Id(),
  kind: Type.Enum(LIFE_EVENT_KINDS),
  icon: Type.String(),
  label: Type.String({ description: 'Buying a home while planned, Bought a home once it happened' }),
  on: Day({ description: 'When it happened or is planned, or when the app first saw a sign of it' }),
  planned: Type.Boolean({ description: 'The day is still to come' }),
  source: Type.Enum(['told', 'detected'], { description: 'Told by the user, or seen in the bank data' }),
  state: Type.Enum(['asked', 'confirmed'], {
    description: 'asked: seen in the bank data and not answered yet; confirmed: told or answered with yes',
  }),
  evidence: OrNull(Type.String({ description: 'What the app saw, as a sentence' })),
  goals: Type.Array(PlanGoalView, { description: 'What to save for; empty while asked' }),
  checks: Type.Array(PlanCheckView, { description: 'What to arrange; empty while asked' }),
  changes: Type.Array(PlanChangeView, { description: 'What changes every month from the event on; empty while asked' }),
});
export type LifeEventView = Static<typeof LifeEventView>;

export const LifeEventList = Answer({
  events: Type.Array(LifeEventView, {
    description: 'The questions first, then the planned ones (soonest first), then what happened (newest first)',
  }),
  kinds: Type.Array(LifeKind, { description: 'The life events there are, to add one' }),
});
export type LifeEventList = Static<typeof LifeEventList>;

const onError = 'Fill in the day: at most five years ago, or up to ten years ahead';

export const NewLifeEvent = Body({
  kind: Type.Enum(LIFE_EVENT_KINDS, { errorMessage: 'Choose a life event' }),
  on: Day({ errorMessage: onError }),
});
export type NewLifeEvent = Static<typeof NewLifeEvent>;

export const LifeEventChange = Body({
  state: Type.Optional(Type.Enum(['confirmed', 'dismissed'], { errorMessage: 'Answer with confirmed or dismissed' })),
  on: Type.Optional(Day({ errorMessage: onError })),
  done: Type.Optional(
    Type.Array(Type.String({ maxLength: 40 }), {
      maxItems: 20,
      errorMessage: 'done is the list of points ticked off',
      description: 'The keys of the points of the plan that are done',
    }),
  ),
  changes: Type.Optional(
    Type.Record(
      Type.String({ maxLength: 40 }),
      Cents({
        minimum: -2_000_000,
        maximum: 2_000_000,
        errorMessage: 'Fill in an amount per month of at most €20,000',
      }),
      {
        maxProperties: 10,
        errorMessage: 'Fill in an amount per month of at most €20,000',
        description:
          'Your own amounts for monthly changes of the plan, by key, in cents. The sign follows the change (`way`): a cost is always more going out. 0 switches a change off; keys left out keep what they had.',
      },
    ),
  ),
});
export type LifeEventChange = Static<typeof LifeEventChange>;

export const LifeEvents = {
  /** Your life events with a plan for each, and the kinds there are. */
  list: route('GET', '/api/life-events', { response: { 200: LifeEventList } }),
  /** Adds a life event that happened or is planned. The same kind on the same day again confirms it. */
  create: route('POST', '/api/life-events', {
    body: NewLifeEvent,
    response: { 201: Answer({ id: Id() }), 400: Problem },
  }),
  /** Answers the app's question, moves the day, ticks off points of the plan, or sets amounts of its monthly changes. */
  change: route('PATCH', '/api/life-events/:id', {
    params: IdParams,
    body: LifeEventChange,
    response: { 200: Ok, 400: Problem, 404: Problem },
  }),
  /** Removes a life event; goals saved for it stay. */
  remove: route('DELETE', '/api/life-events/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};
