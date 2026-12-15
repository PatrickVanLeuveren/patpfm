import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

const Kind = (errorMessage?: string) =>
  Type.Enum(['goal', 'pot'], {
    description: 'goal: a savings goal kept in this account; pot: money set apart without a target',
    ...(errorMessage ? { errorMessage } : {}),
  });

export const PotView = Answer({
  kind: Kind(),
  id: Id(),
  name: Type.String(),
  balance: Cents({ description: 'What is in it' }),
  target: OrNull(Cents(), { description: 'What the goal saves towards; null for a pot without a target' }),
});
export type PotView = Static<typeof PotView>;

export const PotAccount = Answer({
  id: Id(),
  name: Type.String(),
  balance: Cents({ description: 'What is in the savings account' }),
  inPots: Cents({ description: 'What its pots hold together' }),
  free: Cents({ description: 'What is in the account and in no pot; 0 when the pots hold more than the account' }),
  short: Cents({ description: 'How much more the pots hold than the account has; 0 when it fits' }),
  pots: Type.Array(PotView, { description: 'The goals kept here first, then the pots, by name' }),
});
export type PotAccount = Static<typeof PotAccount>;

export const PotsAnswer = Answer({
  accounts: Type.Array(PotAccount, { description: 'The active savings accounts of the user' }),
  loose: Type.Array(PotView, { description: 'Goals that are not kept in an account' }),
});
export type PotsAnswer = Static<typeof PotsAnswer>;

const potName = Type.String({
  minLength: 1,
  maxLength: 40,
  pattern: '\\S',
  errorMessage: 'Give the pot a name (40 characters at most)',
});
const Ref = (errorMessage: string) =>
  OrNull(Type.Object({ kind: Kind(errorMessage), id: Id({ errorMessage }) }, { errorMessage }), {
    errorMessage,
    description: 'A pot or a goal in the account; null for the money that is in no pot',
  });

export const Pots = {
  list: route('GET', '/api/pots', { response: { 200: PotsAnswer } }),
  create: route('POST', '/api/pots', {
    body: Body({
      accountId: Id({ errorMessage: 'Choose a savings account' }),
      name: potName,
      amount: Type.Optional(
        Cents({
          minimum: 0,
          maximum: 1e12,
          errorMessage: 'Fill in an amount of 0 or more',
          description: 'What goes into it from the money that is in no pot. In cents; 0 when left out',
        }),
      ),
    }),
    response: { 201: PotsAnswer, 400: Problem, 404: Problem },
  }),
  rename: route('PATCH', '/api/pots/:id', {
    params: IdParams,
    body: Body({ name: potName }),
    response: { 200: Ok, 404: Problem },
  }),
  remove: route('DELETE', '/api/pots/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
  keepGoal: route('PUT', '/api/pots/goals/:id', {
    params: IdParams,
    body: Body({
      accountId: OrNull(Id({ errorMessage: 'Choose a savings account' }), {
        errorMessage: 'Choose a savings account',
        description: 'The savings account the goal is kept in; null to keep it in none',
      }),
    }),
    response: { 200: PotsAnswer, 404: Problem },
  }),
  move: route('POST', '/api/pots/move', {
    body: Body({
      accountId: Id({ errorMessage: 'Choose a savings account' }),
      from: Ref('Choose where the money comes from'),
      to: Ref('Choose where the money goes'),
      amount: Cents({ minimum: 1, maximum: 1e12, errorMessage: 'Fill in an amount above 0', description: 'In cents' }),
    }),
    response: {
      200: Answer({
        ...PotsAnswer.properties,
        nudges: Type.Integer({ description: 'Messages this gave, such as a goal reaching a milestone' }),
      }),
      400: Problem,
      404: Problem,
    },
  }),
};
