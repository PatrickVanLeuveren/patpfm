import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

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

export const PartsAnswer = Answer({
  parts: Type.Array(
    Answer({
      categoryId: Id(),
      category: Type.String({ description: 'The category as the app shows it' }),
      icon: Type.String(),
      amount: Cents(),
      note: OrNull(Type.String()),
    }),
  ),
  rest: Cents({ description: 'What stays in the category of the payment itself' }),
});
export type PartsAnswer = Static<typeof PartsAnswer>;

export const Receipt = Answer({
  image: Type.String({ description: 'The photo as a `data:` address (JPEG, PNG or WebP), to show as it is' }),
  bytes: Type.Integer({ description: 'How large the photo is' }),
  addedAt: Type.String({ format: 'date-time' }),
});
export type Receipt = Static<typeof Receipt>;

export const Transactions = {
  /** The photo of the receipt with a transaction; 404 without one. */
  receipt: route('GET', '/api/transactions/:id/receipt', {
    params: IdParams,
    response: { 200: Receipt, 404: Problem },
  }),
  /** Keeps a photo of the receipt with a transaction, in place of one that was there. */
  setReceipt: route('PUT', '/api/transactions/:id/receipt', {
    params: IdParams,
    body: Body({
      image: Type.String({
        maxLength: 1_100_000,
        description: 'The photo as a `data:` address with base64: JPEG, PNG or WebP, at most 800 KB',
        errorMessage: 'Send the photo as a picture of at most 800 KB',
      }),
    }),
    response: { 200: Receipt, 400: Problem, 404: Problem },
  }),
  removeReceipt: route('DELETE', '/api/transactions/:id/receipt', {
    params: IdParams,
    response: { 200: Ok, 404: Problem },
  }),
  /** Divides a payment over categories. What gets no part stays in the payment's own category. */
  setParts: route('PUT', '/api/transactions/:id/parts', {
    params: IdParams,
    body: Body({
      parts: Type.Array(
        Type.Object({
          categoryId: Id({ errorMessage: 'Choose a category for every part' }),
          amount: Cents({ minimum: 1, description: 'In cents', errorMessage: 'Fill in an amount for every part' }),
          note: Type.Optional(
            OrNull(Type.String({ maxLength: 80 }), { errorMessage: 'A note is at most 80 characters' }),
          ),
        }),
        {
          minItems: 1,
          maxItems: 10,
          description: 'Each a category once; together at most the payment minus what others pay back',
          errorMessage: 'Send one to ten parts, each with a category and an amount',
        },
      ),
    }),
    response: { 200: PartsAnswer, 400: Problem, 404: Problem, 409: Problem },
  }),
  /** Makes a divided payment whole again: everything counts in its own category. */
  removeParts: route('DELETE', '/api/transactions/:id/parts', {
    params: IdParams,
    response: { 200: PartsAnswer, 404: Problem },
  }),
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
