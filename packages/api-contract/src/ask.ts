import { Type, type Static } from 'typebox';
import { Answer, Body, route } from './route.js';

export const AskAnswer = Answer({
  question: Type.String(),
  understood: Type.Boolean({
    description: 'False when the question was not recognised and nothing was found for its words',
  }),
  text: Type.String({ description: 'The answer, in sentences' }),
  facts: Type.Array(Answer({ label: Type.String(), value: Type.String() }), {
    description: 'Figures behind the answer, ready to show',
  }),
  links: Type.Array(
    Answer({
      label: Type.String(),
      href: Type.String({ description: 'A place in the web app, such as #transactions?q=…' }),
    }),
  ),
  more: Type.Array(Type.String(), { description: 'Other questions to try' }),
});
export type AskAnswer = Static<typeof AskAnswer>;

export const AskExamples = Answer({ examples: Type.Array(Type.String()) });
export type AskExamples = Static<typeof AskExamples>;

export const Term = Answer({
  id: Type.String({ description: 'How a screen names the term, such as direct-debit' }),
  name: Type.String(),
  text: Type.String({ description: 'What it means, in a few sentences' }),
  link: Type.Union([Answer({ label: Type.String(), href: Type.String() }), Type.Null()], {
    description: 'The screen that shows the user’s own, when there is one',
  }),
});
export type Term = Static<typeof Term>;
export const Terms = Answer({ terms: Type.Array(Term) });
export type Terms = Static<typeof Terms>;

export const Ask = {
  terms: route('GET', '/api/terms', { response: { 200: Terms } }),
  examples: route('GET', '/api/ask', { response: { 200: AskExamples } }),
  ask: route('POST', '/api/ask', {
    body: Body({
      question: Type.String({
        minLength: 1,
        maxLength: 200,
        errorMessage: 'Type a question of at most 200 characters',
      }),
    }),
    response: { 200: AskAnswer },
  }),
};
