import { Type, type Static } from 'typebox';
import { Answer, Day, Id, OrNull, route } from './route.js';

const Score = (description: string) => OrNull(Type.Integer({ minimum: 0, maximum: 100 }), { description });
const NOT_COUNTED = 'null when nothing of it can be judged for this user';

export const CareIndicator = Answer({
  label: Type.String(),
  value: Type.String({ description: 'What was found, in words' }),
  points: Score(`0 to 100; ${NOT_COUNTED}`),
  side: Type.Enum(['answer', 'outcome'], {
    description: 'answer: the app has an answer and it reaches the user; outcome: the user is better off',
  }),
});
export type CareIndicator = Static<typeof CareIndicator>;

export const CarePart = Answer({
  key: Type.String({ description: 'The question, by its key' }),
  score: Score(`All indicators of the question together; ${NOT_COUNTED}`),
  answer: Score(`The indicators about the app's answer; ${NOT_COUNTED}`),
  outcome: Score(`The indicators about how the user fares; ${NOT_COUNTED}`),
  indicators: Type.Array(CareIndicator),
});
export type CarePart = Static<typeof CarePart>;

const Traits = Type.Record(Type.String(), Type.String(), {
  description: 'Characteristics read from the data, by key: kind of income, housing, fixed costs and so on',
});

export const CareUser = Answer({
  id: Id(),
  name: Type.String(),
  total: Type.Integer({ minimum: 0, maximum: 100, description: 'The questions weighted together' }),
  answer: Score('The total of the answer side alone'),
  outcome: Score('The total of the outcome side alone'),
  label: Type.String({ description: 'Well arranged, Partly arranged or Needs attention' }),
  parts: Type.Array(CarePart, { description: 'One per question, in the order of the questions' }),
  traits: Traits,
});
export type CareUser = Static<typeof CareUser>;

export const CareQuestion = Answer({
  key: Type.String(),
  question: Type.String(),
  answer: Type.String({ description: 'How the app answers the question' }),
  where: Type.Array(Type.String(), { description: 'The screens and parts that answer it' }),
  weight: Type.Integer({ description: 'Its share of the total, in percent; all questions add up to 100' }),
  stress: Type.String({ description: 'What the answer does for peace of mind' }),
  score: Score('The average over the users it counts for'),
  scoreAnswer: Score('The average of the answer side'),
  scoreOutcome: Score('The average of the outcome side'),
  users: Type.Integer({ description: 'For how many users the question has a score' }),
  low: Type.Integer({ description: 'How many of them score under 50' }),
});
export type CareQuestion = Static<typeof CareQuestion>;

export const CareBucket = Answer({
  trait: Type.String(),
  traitName: Type.String(),
  value: Type.String(),
  users: Type.Integer(),
  share: Type.Integer({ description: 'Percent of all users' }),
  score: Type.Integer(),
  difference: Type.Integer({ description: 'Against the average of all users' }),
  weakest: OrNull(Type.String(), { description: 'The question on which the group trails all users most' }),
  strongest: OrNull(Type.String()),
});
export type CareBucket = Static<typeof CareBucket>;

export const CareOverview = Answer({
  today: Day(),
  users: Type.Array(CareUser),
  questions: Type.Array(CareQuestion),
  calm: Type.Array(Answer({ title: Type.String(), how: Type.String(), where: Type.String() }), {
    description: 'How the app is built to take financial stress away',
  }),
  average: Type.Integer({ description: 'The average total of all users' }),
  answer: Score('The average of the answer side'),
  outcome: Score('The average of the outcome side'),
  label: Type.String(),
  bands: Type.Array(Answer({ label: Type.String(), users: Type.Integer(), share: Type.Integer() })),
  well: Type.Array(CareBucket, { description: 'Groups three points or more above the average' }),
  improve: Type.Array(CareBucket, { description: 'Groups three points or more below the average' }),
  buckets: Type.Array(CareBucket),
  history: Type.Array(Answer({ day: Day(), score: Type.Integer(), users: Type.Integer() }), {
    description: 'The average per day over the last 90 days',
  }),
  traits: Type.Record(Type.String(), Type.String(), { description: 'The name of each characteristic, by key' }),
});
export type CareOverview = Static<typeof CareOverview>;

export const Care = {
  /** The questions, the score per user and per group, as kept for today. */
  overview: route('GET', '/api/care', { response: { 200: CareOverview } }),
  /** Works every user's score out again and answers the same overview. */
  refresh: route('POST', '/api/care/refresh', { response: { 200: CareOverview } }),
};
