import { Type, type Static } from 'typebox';
import { Answer, Cents, Day, Id, OrNull, Problem, route } from './route.js';

const Period = Answer({
  id: Type.String({ description: 'A month as 2026-11, a year as 2026' }),
  kind: Type.Enum(['month', 'year']),
  label: Type.String({ description: 'November 2026, or 2026' }),
});

export const ReviewAnswer = Answer({
  period: Answer({
    id: Type.String(),
    kind: Type.Enum(['month', 'year']),
    label: Type.String(),
    from: Day(),
    to: Day({ description: 'The last day counted: the end of the period, or today when it is still running' }),
    complete: Type.Boolean({ description: 'False while the period is still running' }),
  }),
  periods: Type.Array(Period, {
    description: 'The months and years there is something to say about, the latest first',
  }),
  income: Cents({ description: 'What came in, without money between own accounts' }),
  spent: Cents({ description: 'What went out, without money between own accounts and without what others pay back' }),
  kept: Cents({ description: 'income minus spent; below 0 when more went out' }),
  keptPct: OrNull(Type.Integer(), { description: 'kept as a percentage of income; null without income' }),
  previous: OrNull(
    Answer({
      label: Type.String(),
      spent: Cents(),
      changePct: OrNull(Type.Integer(), { description: 'How much more (above 0) or less was spent than then' }),
    }),
    { description: 'The period before, of the same length; null when there are no payments in it' },
  ),
  payments: Type.Integer({ description: 'How many payments went out' }),
  noSpendDays: Type.Integer({ description: 'Days in the period on which nothing was paid apart from fixed costs' }),
  fixedPct: OrNull(Type.Integer(), {
    description: 'The part of spending that belongs to a recurring pattern, as a percentage; null without spending',
  }),
  categories: Type.Array(
    Answer({ name: Type.String(), icon: Type.String(), amount: Cents(), sharePct: Type.Integer() }),
    { description: 'Spending per main category, the five largest' },
  ),
  merchants: Type.Array(Answer({ name: Type.String(), amount: Cents(), count: Type.Integer() }), {
    description: 'Where most was spent, the five largest; without fixed costs',
  }),
  biggest: OrNull(Answer({ id: Id(), name: Type.String(), day: Day(), amount: Cents() }), {
    description: 'The largest payment that is not a fixed cost',
  }),
  busiestDay: OrNull(Answer({ day: Day(), amount: Cents() }), {
    description: 'The day most was spent, without fixed costs',
  }),
  months: Type.Array(Answer({ month: Day(), income: Cents(), spent: Cents() }), {
    description: 'With a year: per month; empty with a month',
  }),
  trips: Type.Array(Answer({ id: Id(), name: Type.String(), total: Cents() }), {
    description: 'Trips that started in the period',
  }),
  highlights: Type.Array(Type.String(), { description: 'What stands out, in sentences with amounts' }),
  share: Type.Array(Type.String(), {
    description: 'The same, written to show to others: shares and names, no amounts',
  }),
});
export type ReviewAnswer = Static<typeof ReviewAnswer>;

export const Review = {
  get: route('GET', '/api/review', {
    querystring: Type.Object({
      period: Type.Optional(
        Type.String({
          pattern: '^\\d{4}(-\\d{2})?$',
          errorMessage: 'Give a month as 2026-11 or a year as 2026',
        }),
      ),
    }),
    response: { 200: ReviewAnswer, 400: Problem },
  }),
};
