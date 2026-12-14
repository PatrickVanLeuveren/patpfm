import { Type, type Static } from 'typebox';
import { Answer, Cents, Id, IdParams, Moment, Ok, Problem, route } from './route.js';

// ---- Nudges --------------------------------------------------------------------------------------

/** The screens a nudge can open. */
export const NUDGE_SCREENS = [
  'home',
  'pay',
  'recurring',
  'goals',
  'preferences',
  'insights',
  'outlook',
  'mortgage',
  'free-to-spend',
  'picture',
  'investments',
] as const;
export type NudgeScreen = (typeof NUDGE_SCREENS)[number];

export const NudgePayment = Answer(
  {
    from: Type.Optional(Id({ description: 'The account to pay from' })),
    iban: Type.Optional(Type.String({ description: 'The account number to pay to: one of your own, or someone else' })),
    name: Type.Optional(Type.String({ description: 'Who is paid' })),
    amount: Type.Optional(Cents({ minimum: 1 })),
    description: Type.Optional(Type.String()),
  },
  "A payment to fill in on Pay, taken from the nudge's own numbers; the user still checks and confirms it",
);
export type NudgePayment = Static<typeof NudgePayment>;

export const NudgeAction = Answer(
  {
    label: Type.String({ description: 'The text of the button' }),
    screen: Type.Enum(NUDGE_SCREENS),
    item: Type.Optional(
      Type.String({
        description:
          'What to open on that screen: the id of a recurring payment, or a part of the screen (Pay: scheduled, asked, owed; Goals: payday; Preferences: accounts, cover, your-financial-month)',
      }),
    ),
    payment: Type.Optional(NudgePayment),
  },
  'Something the user can do about a nudge',
);
export type NudgeAction = Static<typeof NudgeAction>;

export const NUDGE_STATES = ['created', 'held', 'delivered', 'seen', 'acted', 'dismissed', 'expired'] as const;

export const NudgeView = Answer({
  id: Id(),
  title: Type.String(),
  body: Type.String(),
  state: Type.Enum(NUDGE_STATES),
  createdAt: Moment(),
  reason: Answer({
    rule: Type.String({ description: 'The name of the rule that sent it' }),
    event: Type.String({ description: "What the rule reacts to, or 'schedule'" }),
  }),
  ruleId: Id(),
  channel: Type.Enum(['push', 'inbox', 'digest']),
  actions: Type.Array(NudgeAction, { maxItems: 2, description: 'What the user can do about it, the main one first' }),
});
export type NudgeView = Static<typeof NudgeView>;

export const NudgeInbox = Answer({
  unread: Type.Integer({ description: 'Nudges delivered and not seen yet' }),
  items: Type.Array(NudgeView, { description: 'Newest first, at most 50; dismissed ones are left out' }),
});
export type NudgeInbox = Static<typeof NudgeInbox>;

export const Nudges = {
  inbox: route('GET', '/api/nudges', { response: { 200: NudgeInbox } }),
  acted: route('POST', '/api/nudges/:id/acted', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};
