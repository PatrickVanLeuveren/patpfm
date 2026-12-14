import { Type, type Static } from 'typebox';
import { Answer, Day, Id, OrNull, Problem, route } from './route.js';

const START_KINDS = ['mortgage', 'investment'] as const;

/** A payment going out that a mortgage or an investment plan can be added to. */
export const StartPayment = Answer(
  {
    id: Id({ description: 'The recurring pattern' }),
    name: Type.String(),
    cadence: Type.String(),
    purpose: OrNull(Type.String()),
    amount: Type.Number({ description: 'The expected amount, positive' }),
    lastSeen: OrNull(Day()),
    category: OrNull(Type.String()),
  },
  'A payment going out that a mortgage or investment plan can be added to',
);
export type StartPayment = Static<typeof StartPayment>;

export const StartChoice = Answer({
  kind: Type.Enum(START_KINDS),
  homeBought: OrNull(
    Day({
      description:
        'For a mortgage: the day you said you bought a home. A monthly payment that started from a month before it counts as likely',
    }),
  ),
  likely: Type.Array(StartPayment, { description: 'The ones that look like it: a lender or an investment provider' }),
  others: Type.Array(StartPayment, { description: 'Every other payment going out, largest first' }),
});
export type StartChoice = Static<typeof StartChoice>;

export const Products = {
  /** To add a mortgage or an investment plan: the payments it can be behind. */
  start: route('GET', '/api/products/start', {
    querystring: Type.Object({
      kind: Type.Enum(START_KINDS, { errorMessage: 'Choose mortgage or investment' }),
    }),
    response: { 200: StartChoice, 400: Problem },
  }),
};
