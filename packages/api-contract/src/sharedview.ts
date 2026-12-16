import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

const Owner = () =>
  Type.Enum(['me', 'them', 'both'], {
    description: "Whose account it is: yours, the other one's, or a joint account both of you show",
  });

export const ShareLink = Answer({
  id: Id(),
  status: Type.Enum(['invited', 'active'], { description: 'invited: asked and not answered yet' }),
  invitedByMe: Type.Boolean(),
  with: Type.String({ description: 'The name of the other one' }),
  myAccounts: Type.Array(Id(), { description: 'Your accounts you show in it' }),
  theirAccounts: Type.Integer({ description: 'How many accounts the other one shows' }),
});
export type ShareLink = Static<typeof ShareLink>;

export const SharesAnswer = Answer({
  links: Type.Array(ShareLink),
  accounts: Type.Array(Answer({ id: Id(), name: Type.String(), type: Type.String() }), {
    description: 'Your active accounts, to choose from',
  }),
});
export type SharesAnswer = Static<typeof SharesAnswer>;

const By = { me: Cents(), them: Cents(), both: Cents() };
export const SharedView = Answer({
  id: Id(),
  with: Type.String(),
  month: Day({ description: 'The first day of the month the spending is of' }),
  accounts: Type.Array(Answer({ name: Type.String(), type: Type.String(), balance: Cents(), owner: Owner() })),
  balance: Cents({ description: 'What is in the accounts together; a joint account counts once' }),
  spent: Cents({ description: 'What went out of them in the month, without money moved between own accounts' }),
  paid: Answer(
    {
      ...By,
      myShare: OrNull(Type.Integer(), {
        description: 'Your part, in percent, of what the two of you paid from accounts of your own',
      }),
    },
    'Who paid: from your accounts, from theirs, from a joint account',
  ),
  spending: Type.Array(
    Answer({
      categoryId: OrNull(Id()),
      name: Type.String(),
      icon: Type.String(),
      amount: Cents(),
      ...By,
    }),
    { description: 'Per main category, the largest first' },
  ),
  upcoming: Type.Array(
    Answer({ date: Day(), name: Type.String(), amount: Cents(), icon: Type.String(), owner: Owner() }),
    { description: 'The bills expected in the coming 31 days, 40 at most' },
  ),
  upcomingTotal: Cents(),
});
export type SharedView = Static<typeof SharedView>;

const accountIds = Type.Array(Id({ errorMessage: 'Choose from your own accounts' }), {
  maxItems: 50,
  errorMessage: 'Choose from your own accounts',
  description: 'Your accounts to show; an empty list shows none',
});

export const Shared = {
  list: route('GET', '/api/shared', { response: { 200: SharesAnswer } }),
  invite: route('POST', '/api/shared', {
    body: Body({
      name: Type.String({
        minLength: 1,
        maxLength: 80,
        pattern: '\\S',
        errorMessage: 'Fill in the name the other one signs in with',
      }),
      accountIds: Type.Optional(accountIds),
    }),
    response: { 201: SharesAnswer, 400: Problem, 404: Problem, 409: Problem },
  }),
  accept: route('POST', '/api/shared/:id/accept', {
    params: IdParams,
    body: Body({ accountIds }),
    response: { 200: SharesAnswer, 400: Problem, 404: Problem },
  }),
  choose: route('PUT', '/api/shared/:id/accounts', {
    params: IdParams,
    body: Body({ accountIds }),
    response: { 200: SharesAnswer, 400: Problem, 404: Problem },
  }),
  stop: route('DELETE', '/api/shared/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
  view: route('GET', '/api/shared/:id/view', {
    params: IdParams,
    querystring: Type.Object({
      month: Type.Optional(
        Day({ errorMessage: 'month is the first day of a month', description: 'Default: this month' }),
      ),
    }),
    response: { 200: SharedView, 400: Problem, 404: Problem },
  }),
};
