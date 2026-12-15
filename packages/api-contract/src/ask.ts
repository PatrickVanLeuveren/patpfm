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

export const Ask = {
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
