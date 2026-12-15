import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

export const Trip = Answer({
  id: Id(),
  name: Type.String(),
  tag: Type.String({ description: 'The tag the payments of the trip carry: the name in lower case' }),
  startsOn: Day(),
  endsOn: Day(),
  days: Type.Integer({ description: 'How many days it lasts, first and last day included' }),
  state: Type.Enum(['upcoming', 'now', 'over'], {
    description: 'upcoming: it has not started; now: today is one of its days; over: it has ended',
  }),
  total: Cents({ description: 'What the payments with the tag cost you together, without what others pay back' }),
  count: Type.Integer({ description: 'How many payments carry the tag' }),
});
export type Trip = Static<typeof Trip>;

export const TripSummary = Answer({
  trip: Trip,
  before: Cents({ description: 'Of the total: paid before the first day, such as tickets booked ahead' }),
  during: Cents({ description: 'Of the total: paid on the days of the trip' }),
  after: Cents({ description: 'Of the total: paid after the last day' }),
  perDay: OrNull(Cents(), {
    description: 'What was paid on the days of the trip, per day that has passed; null before it starts',
  }),
  usualPerDay: OrNull(Cents(), {
    description:
      'What you spend on a day at home: payments that are not fixed costs, per day over the twelve weeks before the trip; null with less than four weeks of payments before it',
  }),
  categories: Type.Array(
    Answer({
      categoryId: Id(),
      category: Type.String({ description: 'The category as the app shows it' }),
      icon: Type.String(),
      amount: Cents(),
    }),
    { description: 'The total per category, largest first' },
  ),
  byDay: Type.Array(Answer({ day: Day(), amount: Cents() }), {
    description: 'What was paid on each day of the trip, up to today',
  }),
  payments: Type.Array(Answer({ id: Id(), day: Day(), name: Type.String(), amount: Cents() }), {
    description: 'The five largest payments',
  }),
});
export type TripSummary = Static<typeof TripSummary>;

const TripBody = Body({
  name: Type.String({
    minLength: 1,
    maxLength: 30,
    errorMessage: 'Give the trip a name of at most 30 letters, digits, spaces or dashes',
  }),
  startsOn: Day({ errorMessage: 'Choose the first day of the trip' }),
  endsOn: Day({ errorMessage: 'Choose the last day of the trip' }),
});

export const Trips = {
  list: route('GET', '/api/trips', { response: { 200: Type.Array(Trip) } }),
  get: route('GET', '/api/trips/:id', { params: IdParams, response: { 200: TripSummary, 404: Problem } }),
  add: route('POST', '/api/trips', { body: TripBody, response: { 201: Trip, 400: Problem, 409: Problem } }),
  change: route('PUT', '/api/trips/:id', {
    params: IdParams,
    body: TripBody,
    response: { 200: Trip, 400: Problem, 404: Problem, 409: Problem },
  }),
  remove: route('DELETE', '/api/trips/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};
