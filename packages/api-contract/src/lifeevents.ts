import { Type, type Static } from 'typebox';
import { Answer, Body, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

export const LIFE_EVENT_KINDS = ['home_bought'] as const;

export const LifeEventView = Answer({
  id: Id(),
  kind: Type.Enum(LIFE_EVENT_KINDS),
  label: Type.String({ description: 'What happened, e.g. Bought a home' }),
  on: Day({ description: 'When it happened, or when the app first saw a sign of it' }),
  source: Type.Enum(['told', 'detected'], { description: 'Told by the user, or seen in the bank data' }),
  state: Type.Enum(['asked', 'confirmed'], {
    description: 'asked: seen in the bank data and not answered yet; confirmed: it happened',
  }),
  evidence: OrNull(Type.String({ description: 'What the app saw, as a sentence' })),
});
export type LifeEventView = Static<typeof LifeEventView>;

export const NewLifeEvent = Body({
  kind: Type.Enum(LIFE_EVENT_KINDS, { errorMessage: 'Choose what happened' }),
  on: Day({ errorMessage: 'Fill in the day it happened, at most five years ago and not in the future' }),
});
export type NewLifeEvent = Static<typeof NewLifeEvent>;

export const LifeEventAnswer = Body({
  state: Type.Enum(['confirmed', 'dismissed'], { errorMessage: 'Answer with confirmed or dismissed' }),
});

export const LifeEvents = {
  /** What changed in your life: the ones the app asks about first, then what happened, newest first. */
  list: route('GET', '/api/life-events', { response: { 200: Answer({ events: Type.Array(LifeEventView) }) } }),
  /** Says something happened, such as buying a home. Telling it again for the same day confirms it. */
  create: route('POST', '/api/life-events', {
    body: NewLifeEvent,
    response: { 201: Answer({ id: Id() }), 400: Problem },
  }),
  /** Answers the app's question: it happened (confirmed) or it did not (dismissed, and the app stops asking). */
  answer: route('PATCH', '/api/life-events/:id', {
    params: IdParams,
    body: LifeEventAnswer,
    response: { 200: Ok, 400: Problem, 404: Problem },
  }),
};
