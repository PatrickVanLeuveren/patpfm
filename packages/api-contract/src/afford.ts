import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, OrNull, Problem, route } from './route.js';

const BalanceOn = Answer({ date: Day(), balance: Cents() });

export const AffordAnswer = Answer({
  amount: Cents(),
  on: Day(),
  verdict: Type.Enum(['yes', 'tight', 'no'], {
    description:
      'yes: the lowest balance from that day on stays at or above the safety buffer; tight: above zero but below the buffer; no: below zero',
  }),
  lowest: BalanceOn,
  lowestWithout: BalanceOn,
  buffer: Cents(),
  room: Cents({
    description: 'The most that could be paid on that day with the balance staying at or above the buffer',
  }),
  until: Day({ description: 'The last day looked at' }),
  freeToSpend: OrNull(Cents(), { description: 'Free to spend now, when the day is before the next income' }),
  withinFreeToSpend: OrNull(Type.Boolean(), {
    description: 'Whether the amount fits free to spend; null when the day is after the next income',
  }),
  dayToDayPerDay: Cents({ description: 'The usual day-to-day spending counted for every day' }),
});
export type AffordAnswer = Static<typeof AffordAnswer>;

export const Afford = {
  check: route('POST', '/api/afford', {
    body: Body({
      amount: Cents({
        minimum: 1,
        maximum: 99_999_999_99,
        description: 'What it costs, in cents',
        errorMessage: 'Fill in what it costs',
      }),
      on: Day({ description: 'The day you would pay, today or later', errorMessage: 'Choose the day you would pay' }),
    }),
    response: { 200: AffordAnswer, 400: Problem },
  }),
};
