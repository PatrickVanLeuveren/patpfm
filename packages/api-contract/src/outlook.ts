import { Type, type Static } from 'typebox';
import { Answer, Cents, Day, Id, OrNull, route } from './route.js';

export const PlanInMonth = Answer({
  eventId: Id(),
  icon: Type.String(),
  key: Type.String(),
  name: Type.String(),
  amount: Cents({ description: 'Negative is more going out, positive is more left' }),
});
export type PlanInMonth = Static<typeof PlanInMonth>;

export const MonthAhead = Answer({
  month: Day({ description: 'The first day of the month' }),
  income: Cents({ description: 'Regular income per month' }),
  fixedCosts: Cents({ description: 'Recurring payments per month, transfers to your own accounts left out' }),
  dayToDay: Cents({ description: 'The usual day-to-day spending for the days of this month' }),
  plans: Type.Array(PlanInMonth, { description: 'The changes of your life events counted in this month' }),
  usual: Cents({ description: 'Left over in a usual month: income minus fixed costs and day-to-day spending' }),
  leftOver: Cents({ description: 'Left over with the plans' }),
});
export type MonthAhead = Static<typeof MonthAhead>;

export const ChangeAhead = Answer({
  eventId: Id(),
  icon: Type.String(),
  event: Type.String({ description: 'The life event, e.g. A baby on the way' }),
  key: Type.String(),
  name: Type.String(),
  amount: Cents({ description: 'Per time it comes: negative is more going out, positive is more left' }),
  from: Day({ description: 'The first day it counts' }),
  every: Type.Union([Type.Literal(1), Type.Literal(3)], { description: 'Every month (1) or every quarter (3)' }),
  way: Type.Enum(['out', 'in'], { description: 'out: it costs money; in: it leaves more' }),
  why: Type.String(),
  own: Type.Boolean({ description: 'The user set the amount' }),
});
export type ChangeAhead = Static<typeof ChangeAhead>;

export const YearAhead = Answer({
  months: Type.Array(MonthAhead, { description: 'Twelve months, this one first' }),
  changes: Type.Array(ChangeAhead, {
    description: 'The monthly changes of your confirmed life events whose first day is still to come',
  }),
});
export type YearAhead = Static<typeof YearAhead>;

export const Outlook = {
  /** The year ahead per month: what a usual month leaves over, and what your life events change from their day on. */
  year: route('GET', '/api/outlook/year', { response: { 200: YearAhead } }),
};

export const NextStep = Type.Union(
  [
    Answer({
      kind: Type.Literal('budget'),
      categoryId: Id(),
      name: Type.String(),
      icon: Type.String(),
      now: Cents({ description: 'What went out in this category in the last 30 days' }),
      usual: Cents({ description: 'A usual 30 days: the 90 days before, divided by three' }),
      amount: Cents({ description: 'The budget to set: the usual amount, rounded up to €10' }),
      saves: Cents({ description: 'What it saves a month when spending goes back to usual' }),
    }),
    Answer({
      kind: Type.Literal('subscriptions'),
      count: Type.Integer(),
      perMonth: Cents({ description: 'What the subscriptions cost together per month' }),
    }),
  ],
  { description: 'One thing to do about a falling balance' },
);
export type NextStep = Static<typeof NextStep>;

export const StepAhead = Answer({
  perMonth: OrNull(Cents(), {
    description: 'How the level of the balance changed per month; null without a month of history',
  }),
  falling: Type.Boolean({ description: 'The level fell by €20 a month or more' }),
  step: OrNull(NextStep, { description: 'Null when the balance is not falling, or when nothing stands out' }),
});
export type StepAhead = Static<typeof StepAhead>;

export const OutlookStep = {
  /** One step when the balance is sliding: a budget on the category that grew most, or a look at the subscriptions. */
  get: route('GET', '/api/outlook/step', { response: { 200: StepAhead } }),
};
