import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

export const SubscriptionView = Answer({
  id: Id({ description: 'The recurring pattern behind it' }),
  name: Type.String(),
  icon: Type.String(),
  category: Type.String(),
  cadence: Type.String(),
  amount: Cents({ description: 'What it costs each time; after a price rise the new price' }),
  perMonth: Cents(),
  perYear: Cents(),
  since: Day(),
  lastPaid: Day(),
  nextExpected: OrNull(Day()),
  payments: Type.Integer(),
  price: OrNull(Answer({ from: Cents(), to: Cents(), pct: Type.Number(), date: Day() }), {
    description: 'A price rise: the latest payment against the steady price before it',
  }),
  used: OrNull(Type.Enum(['yes', 'no']), { description: 'What the user said about still using it' }),
  ask: Type.Boolean({ description: 'The question is open: never answered, or longer than half a year ago' }),
  cancelledOn: OrNull(Day(), { description: 'The day the user said they cancelled it' }),
  paidAfterCancel: OrNull(Answer({ date: Day(), amount: Cents() }), {
    description: 'A payment more than five weeks after that day',
  }),
  cancel: Type.Array(Type.String(), { description: 'How to cancel one of this kind, step by step' }),
});
export type SubscriptionView = Static<typeof SubscriptionView>;

export const TrialView = Answer({
  id: Id(),
  name: Type.String(),
  endsOn: Day(),
  amount: Cents({ description: 'What it costs each month or year after the trial' }),
  cadence: Type.Enum(['monthly', 'yearly']),
  perYear: Cents(),
  daysLeft: Type.Integer({ description: 'Days until it ends; 0 on the day, negative after it' }),
});
export type TrialView = Static<typeof TrialView>;

export const SubscriptionsAnswer = Answer({
  subscriptions: Type.Array(SubscriptionView, { description: 'Most expensive per year first' }),
  perMonth: Cents(),
  perYear: Cents(),
  shareOfIncome: OrNull(Type.Number(), { description: 'Percent of the monthly income of the last 90 days' }),
  risen: Type.Integer({ description: 'How many raised their price' }),
  unused: Answer(
    { count: Type.Integer(), perYear: Cents() },
    'Those the user said they do not use and has not cancelled, and what they cost a year together',
  ),
  trials: Type.Array(TrialView, { description: 'Free trials, the first to end first; gone a week after the end' }),
});
export type SubscriptionsAnswer = Static<typeof SubscriptionsAnswer>;

export const Subscriptions = {
  list: route('GET', '/api/subscriptions', { response: { 200: SubscriptionsAnswer } }),
  answer: route('PUT', '/api/subscriptions/:id', {
    params: IdParams,
    body: Body({
      used: Type.Optional(
        Type.Enum(['yes', 'no'], { errorMessage: 'Say yes or no', description: 'Do you still use it?' }),
      ),
      cancelled: Type.Optional(
        Type.Boolean({
          errorMessage: 'Say whether you cancelled it',
          description: 'true: cancelled today; false: not cancelled after all',
        }),
      ),
    }),
    response: { 200: SubscriptionsAnswer, 404: Problem },
  }),
  addTrial: route('POST', '/api/subscriptions/trials', {
    body: Body({
      name: Type.String({
        minLength: 1,
        maxLength: 40,
        pattern: '\\S',
        errorMessage: 'Give the trial a name (40 characters at most)',
      }),
      endsOn: Day({ errorMessage: 'Fill in the day the trial ends' }),
      amount: Cents({
        minimum: 1,
        maximum: 1e8,
        errorMessage: 'Fill in what it costs after the trial',
        description: 'In cents, each month or year',
      }),
      cadence: Type.Optional(Type.Enum(['monthly', 'yearly'], { errorMessage: 'Choose a month or a year' })),
    }),
    response: { 201: SubscriptionsAnswer, 400: Problem },
  }),
  removeTrial: route('DELETE', '/api/subscriptions/trials/:id', {
    params: IdParams,
    response: { 200: Ok, 404: Problem },
  }),
};
