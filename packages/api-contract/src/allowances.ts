import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Ok, OrNull, Problem, route } from './route.js';

const Kind = (errorMessage?: string) =>
  Type.Enum(['care', 'rent', 'childcare', 'student_travel', 'tax_return'], {
    description:
      'care: care allowance (zorgtoeslag); rent: rent allowance (huurtoeslag); childcare: childcare allowance; student_travel: the student travel product; tax_return: the tax return over last year',
    ...(errorMessage ? { errorMessage } : {}),
  });
const Said = Type.Enum(['applied', 'not_for_me']);

export const AllowanceItem = Answer({
  kind: Kind(),
  name: Type.String(),
  status: Type.Enum(['received', 'possible', 'check', 'unlikely', 'not_applicable'], {
    description:
      'received: it came in during the last three months; possible: the cost is paid, no allowance comes in and income and savings look well within the limits; check: it depends on the income before tax; unlikely: income or savings look too high; not_applicable: the cost it is for is not seen',
  }),
  label: OrNull(Type.String(), {
    description: 'What the status means for this line, where the usual words of the status do not fit',
  }),
  why: Type.String({ description: 'What the app sees and what follows from it' }),
  receivedPerMonth: OrNull(Cents(), { description: 'With received: the last amount' }),
  maxPerMonth: OrNull(Cents(), { description: 'The most it can be per month, where that is one figure' }),
  conditions: Type.String({ description: 'What it depends on that the app cannot see' }),
  url: Type.String({ description: 'Where it is arranged' }),
  actionLabel: Type.String({ description: 'What the button to there says' }),
  doneLabel: Type.String({ description: 'What the button says that closes it for this year' }),
  answer: OrNull(Said, { description: 'What the user said about it for this year' }),
});
export type AllowanceItem = Static<typeof AllowanceItem>;

export const AllowanceCheck = Answer({
  year: Type.Integer({ description: 'The year of the limits used: the latest year the app has final figures for' }),
  partner: Type.Boolean({ description: 'The user told the app they live together or are married' }),
  incomePerYear: OrNull(Cents(), {
    description:
      'What came in per year after tax, without allowances, from the last six full months; null without a full month',
  }),
  assets: Cents({ description: 'What is on the accounts together' }),
  items: Type.Array(AllowanceItem),
  open: Type.Integer({ description: 'How many are possible or to check and not answered' }),
  url: Type.String({ description: 'Where the official test calculation is' }),
});
export type AllowanceCheck = Static<typeof AllowanceCheck>;

export const Allowances = {
  get: route('GET', '/api/allowances', { response: { 200: AllowanceCheck } }),
  answer: route('POST', '/api/allowances/answer', {
    body: Body({
      kind: Kind('Choose which line of the check it is about'),
      answer: OrNull(Said, {
        description: 'applied or not_for_me; null takes the answer back',
        errorMessage: 'Choose applied or not for me',
      }),
    }),
    response: { 200: Ok, 400: Problem },
  }),
};
