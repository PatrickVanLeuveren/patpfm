import { Type, type Static } from 'typebox';
import { Answer, Cents, Day, Id, IdParams, OrNull, Problem, route } from './route.js';

export const MerchantOverview = Answer({
  merchant: Answer({
    id: Id(),
    name: Type.String(),
    logoUrl: OrNull(Type.String()),
    website: OrNull(Type.String()),
    address: OrNull(Type.String()),
    city: OrNull(Type.String()),
    latitude: OrNull(Type.Number()),
    longitude: OrNull(Type.Number()),
    category: OrNull(Type.String(), { description: 'The category its payments usually get, as the app shows it' }),
    icon: OrNull(Type.String()),
  }),
  count: Type.Integer({ description: 'How many payments you made there, over all the time the app knows' }),
  first: OrNull(Day(), { description: 'The day of your first payment there' }),
  last: OrNull(Day(), { description: 'The day of your latest payment there' }),
  year: Type.Integer({ description: 'The calendar year of today' }),
  thisMonth: Cents({ description: 'What you paid there this calendar month, without what others pay back' }),
  thisYear: Cents({ description: 'The same, this calendar year so far' }),
  lastYear: Cents({ description: 'The same, over the whole year before' }),
  average: OrNull(Cents(), { description: 'An average payment over the last twelve months; null without one' }),
  received: Cents({ description: 'What came back from it in the last twelve months, such as a refund' }),
  months: Type.Array(
    Answer({
      month: Type.String({ description: 'The calendar month, as `YYYY-MM`' }),
      amount: Cents(),
      count: Type.Integer(),
    }),
    { description: 'The last twelve calendar months, oldest first, this month last' },
  ),
  recurring: Type.Array(
    Answer({
      id: Id(),
      name: Type.String(),
      cadence: Type.String({ description: 'How often it comes, such as `monthly`' }),
      amount: Cents({ description: 'What the app expects each time' }),
      next: OrNull(Day(), { description: 'The day the app expects the next one' }),
    }),
    { description: 'The recurring payments the app follows at this merchant' },
  ),
  payments: Type.Array(Answer({ id: Id(), day: Day(), amount: Cents(), description: Type.String() }), {
    description: 'Your ten latest transactions there, newest first; a payment is negative',
  }),
});
export type MerchantOverview = Static<typeof MerchantOverview>;

export const Merchants = {
  /** What you paid at one merchant: totals, per month, its recurring payments and the latest payments. */
  overview: route('GET', '/api/merchants/:id/overview', {
    params: IdParams,
    response: { 200: MerchantOverview, 404: Problem },
  }),
};
