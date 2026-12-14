import { Type, type Static } from 'typebox';
import { Answer, Day, Id, OrNull, Problem, route } from './route.js';

const START_KINDS = ['mortgage', 'investment', 'insurance'] as const;

/** A payment going out that a mortgage, an investment plan or an insurance can be added to. */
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
  'A payment going out that a mortgage, investment plan or insurance can be added to',
);
export type StartPayment = Static<typeof StartPayment>;

export const StartChoice = Answer({
  kind: Type.Enum(START_KINDS),
  homeBought: OrNull(
    Day({
      description:
        'For a mortgage or an insurance: the day you said you bought a home. A payment that started from a month before it counts as likely',
    }),
  ),
  likely: Type.Array(StartPayment, {
    description: 'The ones that look like it: a lender, an investment provider or an insurer',
  }),
  others: Type.Array(StartPayment, { description: 'Every other payment going out, largest first' }),
});
export type StartChoice = Static<typeof StartChoice>;

const ROOM_REASONS = ['history', 'debt', 'room', 'kept'] as const;

/** Whether there is money in savings to start investing with, and the sums behind it. */
export const InvestRoom = Answer(
  {
    savings: Type.Integer({ description: 'What is on the savings accounts, in cents' }),
    goals: Type.Integer({ description: 'What is put aside for active goals, in cents' }),
    monthlySpending: Type.Integer({ description: 'Average spending a month over the last six full months, in cents' }),
    keptPerMonth: Type.Integer({ description: 'Average income minus spending a month, in cents' }),
    months: Type.Integer({ description: 'How many of the last six full months have bank data' }),
    debts: Type.Array(Type.String(), {
      description: 'Expensive loans (personal, revolving credit, other) still running',
    }),
    investing: Type.Boolean({ description: 'There is an investment plan already' }),
    bufferMonths: Type.Integer({ description: 'Months of spending kept as a buffer' }),
    buffer: Type.Integer({ description: 'The buffer, in cents' }),
    room: Type.Integer({ description: 'Savings minus goals minus the buffer, in cents; can be below zero' }),
    reasons: Type.Array(Type.Enum(ROOM_REASONS), {
      description:
        'Why it is not time yet: history (under three months of data), debt (expensive loans), room (under €1,000 left), kept (spending more than comes in)',
    }),
    ready: Type.Boolean({ description: 'No reasons and no investment plan yet: the nudge can come' }),
  },
  'Room to invest',
);
export type InvestRoom = Static<typeof InvestRoom>;

export const Products = {
  /** Whether there is room in savings to start investing. */
  investRoom: route('GET', '/api/investments/room', {
    response: { 200: InvestRoom },
  }),
  /** To add a mortgage or an investment plan: the payments it can be behind. */
  start: route('GET', '/api/products/start', {
    querystring: Type.Object({
      kind: Type.Enum(START_KINDS, { errorMessage: 'Choose mortgage, investment or insurance' }),
    }),
    response: { 200: StartChoice, 400: Problem },
  }),
};
