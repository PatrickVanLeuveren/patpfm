import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

const Side = (errorMessage?: string) =>
  Type.Enum(['asset', 'debt'], {
    description: 'asset: something you own; debt: something you owe',
    ...(errorMessage ? { errorMessage } : {}),
  });

export const WorthLine = Answer({
  id: OrNull(Id(), {
    description: 'Of something the user added: its id, to change or remove it. Null for what the app sees itself',
  }),
  source: Type.Enum(['accounts', 'investments', 'home', 'mortgage', 'loans', 'own'], {
    description:
      "Where the figure comes from: the accounts, an investment plan, the home, the mortgage, a loan, or the user's own entry",
  }),
  type: Type.String({ description: 'What kind of thing it is, such as savings, crypto, home, mortgage or study' }),
  name: Type.String(),
  amount: Cents({ description: 'What it is worth, or what is owed: always above 0' }),
  note: OrNull(Type.String(), { description: 'How the figure was arrived at, where that is not obvious' }),
  valuedOn: OrNull(Day(), { description: 'The day of the figure, where it is not today' }),
  link: OrNull(Type.String(), { description: 'The page of the app that shows it, as the part of the address after #' }),
});
export type WorthLine = Static<typeof WorthLine>;

export const NetWorthAnswer = Answer({
  assets: Type.Array(WorthLine, { description: 'What you own, largest first' }),
  debts: Type.Array(WorthLine, { description: 'What you owe, largest first' }),
  totalAssets: Cents(),
  totalDebts: Cents(),
  net: Cents({ description: 'What you own minus what you owe; below 0 when you owe more' }),
  types: Answer(
    {
      asset: Type.Array(Answer({ type: Type.String(), label: Type.String() })),
      debt: Type.Array(Answer({ type: Type.String(), label: Type.String() })),
    },
    'The kinds of things a user can add',
  ),
});
export type NetWorthAnswer = Static<typeof NetWorthAnswer>;

const ItemBody = Body({
  side: Side('Choose whether it is something you own or something you owe'),
  type: Type.String({ minLength: 1, maxLength: 20, errorMessage: 'Choose what kind of thing it is' }),
  name: Type.String({ minLength: 1, maxLength: 60, errorMessage: 'Give it a name of at most 60 characters' }),
  amount: Type.Integer({
    minimum: 1,
    maximum: 100_000_000_00,
    errorMessage: 'Give an amount above 0, in cents',
  }),
});

export const NetWorth = {
  get: route('GET', '/api/net-worth', { response: { 200: NetWorthAnswer } }),
  add: route('POST', '/api/net-worth/items', { body: ItemBody, response: { 201: NetWorthAnswer, 400: Problem } }),
  change: route('PUT', '/api/net-worth/items/:id', {
    params: IdParams,
    body: ItemBody,
    response: { 200: NetWorthAnswer, 400: Problem, 404: Problem },
  }),
  remove: route('DELETE', '/api/net-worth/items/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};
