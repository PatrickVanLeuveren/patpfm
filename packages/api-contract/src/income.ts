import { Type, type Static } from 'typebox';
import { Answer, Cents, Day, OrNull, route } from './route.js';

export const IncomeRhythm = Answer({
  months: Type.Array(Answer({ month: Day({ description: 'The first day of the month' }), income: Cents() }), {
    description: 'The full months with bank data, oldest first, six at most',
  }),
  average: OrNull(Cents()),
  lowest: OrNull(Cents()),
  highest: OrNull(Cents()),
  careful: OrNull(Cents(), {
    description: 'What to count on in a month: the lowest of the months. Null with fewer than three months',
  }),
  varies: Type.Boolean({ description: 'The lowest month is more than a fifth below the average' }),
  monthlyCosts: Cents({ description: 'Fixed costs and usual day-to-day spending per month' }),
  carefulLeaves: OrNull(Cents(), { description: 'A careful month minus the monthly costs; negative is short' }),
  buffer: Cents({ description: 'The safety buffer set now' }),
  suggestedBuffer: OrNull(Cents(), {
    description: 'What a careful month is short, rounded up to €50, when that is more than the buffer set now',
  }),
});
export type IncomeRhythm = Static<typeof IncomeRhythm>;

export const Income = {
  rhythm: route('GET', '/api/income/rhythm', { response: { 200: IncomeRhythm } }),
};
