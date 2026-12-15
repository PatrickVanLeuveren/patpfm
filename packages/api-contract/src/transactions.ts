import { Type, type Static } from 'typebox';
import { Answer, Body, Day, OrNull, Problem, route } from './route.js';

const Incoming = Type.Object({
  externalId: Type.String({
    minLength: 1,
    description: 'Id at the source; the same id twice is stored once',
    errorMessage: 'Every transaction needs an externalId',
  }),
  accountRef: Type.String({
    minLength: 1,
    description: 'The account number; an unknown one creates a current account',
    errorMessage: 'Every transaction needs an accountRef',
  }),
  bookingDate: Day({ errorMessage: 'Every transaction needs a bookingDate (YYYY-MM-DD)' }),
  amount: Type.Integer({
    description: 'In cents; negative for a payment',
    errorMessage: 'Every transaction needs an amount in whole cents',
  }),
  description: Type.String({ errorMessage: 'Every transaction needs a description' }),
  currency: Type.Optional(Type.String({ errorMessage: 'currency is a three-letter code' })),
  counterpartyName: Type.Optional(OrNull(Type.String(), { errorMessage: 'counterpartyName is text' })),
  counterpartyAccount: Type.Optional(
    OrNull(Type.String(), {
      description: 'One of your own accounts makes it a transfer between your accounts',
      errorMessage: 'counterpartyAccount is text',
    }),
  ),
  status: Type.Optional(Type.Enum(['pending', 'booked'], { errorMessage: 'status is pending or booked' })),
});

export const BatchAnswer = Answer({
  received: Type.Integer(),
  inserted: Type.Integer(),
  duplicates: Type.Integer(),
  unknownAccount: Type.Integer(),
  booked: Type.Integer({ description: 'Reservations that became final bookings' }),
  freeToSpend: OrNull(Type.Number(), {
    description:
      'Free to spend in cents: worked out with these transactions, or (with `pending`) as it was before them; null before it was ever worked out',
  }),
  pending: Type.Boolean({
    description:
      'True when the user is queued to be brought up to date: patterns, the outlook, free to spend and nudges follow within a few seconds',
  }),
});
export type BatchAnswer = Static<typeof BatchAnswer>;

export const Transactions = {
  batch: route('POST', '/api/transactions/batch', {
    body: Body({
      source: Type.Optional(Type.String({ maxLength: 40, errorMessage: 'source is a short name' })),
      historical: Type.Optional(
        Type.Boolean({
          description: 'A load of past transactions: no nudges',
          errorMessage: 'historical is true or false',
        }),
      ),
      transactions: Type.Array(Incoming, {
        maxItems: 50_000,
        errorMessage: 'transactions must be an array of at most 50000 items',
      }),
    }),
    response: { 200: BatchAnswer, 400: Problem },
  }),
};
