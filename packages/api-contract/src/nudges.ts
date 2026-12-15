import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Id, IdParams, Moment, Ok, OrNull, Problem, route } from './route.js';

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
          'What to open on that screen: what the nudge is about (Recurring: the id of the recurring payment; Goals: of the goal or life event; Mortgage: of the loan part), or a part of the screen (Pay: scheduled, asked, owed; Goals: payday; Preferences: accounts, cover, your-financial-month). The app shows the screen at the element with the id `<screen>-<item>`, or opens the payment on Recurring',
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
  helpful: OrNull(Type.Boolean(), {
    description: 'What the user answered to "Did this help?"; null when not answered',
  }),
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
  /** Everything delivered counts as seen: the badge clears. */
  seen: route('POST', '/api/nudges/seen', { response: { 200: Ok } }),
  acted: route('POST', '/api/nudges/:id/acted', { params: IdParams, response: { 200: Ok, 404: Problem } }),
  /** The answer to "Did this help?" under a nudge; it can be changed. */
  helpful: route('POST', '/api/nudges/:id/helpful', {
    params: IdParams,
    body: Body({ helpful: Type.Boolean({ errorMessage: 'Say whether it helped: true or false' }) }),
    response: { 200: Ok, 400: Problem, 404: Problem },
  }),
  dismiss: route('DELETE', '/api/nudges/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};

// ---- Nudge rules ---------------------------------------------------------------------------------

/** How a condition compares a calculation: the names are in `GET /api/nudge-rules/options`. */
export const RULE_OPERATORS = ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'] as const;

const COMPLETE = 'Complete every condition: a comparison with a value or with another calculation';
const WHEN = 'Choose when the rule is checked';
const TITLE = 'Write a title (120 characters at most)';

/**
 * The fields of a rule, once for what is sent and once for what is answered. Only the fields of a
 * schedule carry their own sentence: in a choice between shapes the first sentence found is the one
 * shown, and the event shape is tried first.
 */
const checkFields = {
  calculation: Id({ errorMessage: 'Choose a calculation for every condition' }),
  op: Type.Optional(
    Type.Enum(RULE_OPERATORS, { errorMessage: COMPLETE, description: 'Left out for a yes/no calculation' }),
  ),
  value: Type.Optional(Type.Number({ errorMessage: COMPLETE, description: 'Euros, percent or a plain number' })),
  compareTo: Type.Optional(Id({ errorMessage: COMPLETE, description: 'Another calculation, instead of a value' })),
};
const eventFields = {
  type: Type.Literal('event'),
  event: Type.String({ description: 'One of the events in `GET /api/nudge-rules/options`' }),
};
const scheduleFields = {
  type: Type.Literal('schedule'),
  every: Type.Enum(['day', 'week', 'month'], { errorMessage: WHEN }),
  weekday: Type.Optional(
    Type.Integer({ minimum: 1, maximum: 7, errorMessage: 'Choose a day of the week', description: '1 is Monday' }),
  ),
  dayOfMonth: Type.Optional(
    Type.Integer({ minimum: 1, maximum: 28, errorMessage: 'Choose a day of the month (1 to 28)' }),
  ),
};
const ruleFields = {
  name: Type.String({
    minLength: 1,
    maxLength: 80,
    pattern: '\\S',
    errorMessage: 'Give the rule a name (80 characters at most)',
  }),
  title: Type.String({
    minLength: 1,
    maxLength: 120,
    pattern: '\\S',
    errorMessage: TITLE,
    description: 'Can hold {{placeholders}}',
  }),
  body: Type.String({ maxLength: 500, errorMessage: 'The text is too long (500 characters at most)' }),
  match: Type.Enum(['all', 'any'], { errorMessage: COMPLETE }),
  firingMode: Type.Enum(['edge', 'level'], {
    errorMessage: 'Choose when the rule may repeat',
    description: 'edge: only when the condition becomes true; level: every time it is checked and true',
  }),
  cooldownDays: Type.Integer({
    minimum: 0,
    maximum: 365,
    errorMessage: 'Quiet period must be 0 to 365 days',
    description: 'Days the rule stays quiet after it sent a nudge',
  }),
};

const BUTTON = 'Write the text of the button (40 characters at most)';
const label = (description: string) =>
  Type.String({ minLength: 1, maxLength: 40, pattern: '\\S', errorMessage: BUTTON, description });
/**
 * What the nudges of a rule offer to do. One object for the three choices, so each field has its
 * own sentence; that a screen needs a text and a screen is checked by the backend.
 */
const offerFields = {
  offer: Type.Enum(['event', 'screen', 'none'], {
    errorMessage: 'Choose what the nudge offers',
    description:
      'event: what the event offers (the default); screen: a button that opens a screen of your choice; none: no button',
  }),
  label: Type.Optional(
    label('The text of the button; with `event`, another text for its main button. Can hold {{placeholders}}'),
  ),
  screen: Type.Optional(
    Type.Enum(NUDGE_SCREENS, { errorMessage: 'Choose the screen the button opens', description: 'With `screen`' }),
  ),
  item: Type.Optional(
    Type.String({
      pattern: '^[A-Za-z0-9-]{1,64}$',
      errorMessage: 'Choose a part of that screen',
      description: 'With `screen`: a part of it, from `screens` in `GET /api/nudge-rules/options`',
    }),
  ),
};

export const RuleCheck = Answer(checkFields, 'One condition: a calculation, compared with a value or another one');
export type RuleCheck = Static<typeof RuleCheck>;
export const RuleTrigger = Type.Union([Answer(eventFields), Answer(scheduleFields)], {
  description: 'When the rule is checked: when an event happens, or on a schedule',
});
export type RuleTrigger = Static<typeof RuleTrigger>;
export const RuleCondition = Answer({ match: ruleFields.match, checks: Type.Array(RuleCheck) });
export type RuleCondition = Static<typeof RuleCondition>;
export const RuleOffer = Answer(
  offerFields,
  'The button the nudges of this rule get: what the event offers, a screen of your choice, or none',
);
export type RuleOffer = Static<typeof RuleOffer>;

/** A rule as it is sent to be tried or saved. */
export const RuleInput = Body({
  name: ruleFields.name,
  trigger: Type.Union([Body(eventFields), Body(scheduleFields)], { errorMessage: WHEN }),
  condition: Type.Optional(
    OrNull(
      Body({
        match: ruleFields.match,
        checks: Type.Array(Body(checkFields), {
          minItems: 1,
          maxItems: 5,
          errorMessage: 'A rule has one to five conditions',
        }),
      }),
      { errorMessage: COMPLETE, description: 'Left out or null: the rule fires every time it is checked' },
    ),
  ),
  message: Type.Object({ title: ruleFields.title, body: ruleFields.body }, { errorMessage: TITLE }),
  firingMode: ruleFields.firingMode,
  cooldownDays: ruleFields.cooldownDays,
  offer: Type.Optional(
    Type.Object(offerFields, {
      errorMessage: 'Choose what the nudge offers',
      description: 'Left out: what the event offers',
    }),
  ),
});
export type RuleInput = Static<typeof RuleInput>;

export const RuleView = Answer({
  id: Id(),
  name: Type.String(),
  enabled: Type.Boolean(),
  version: Type.Integer({ description: 'Every save makes a new version' }),
  trigger: RuleTrigger,
  condition: OrNull(RuleCondition, { description: 'null: always' }),
  message: Answer({ title: Type.String(), body: Type.String() }),
  firingMode: ruleFields.firingMode,
  cooldownDays: ruleFields.cooldownDays,
  offer: RuleOffer,
  fired: Type.Integer({ description: 'How many nudges the rule sent' }),
  acted: Type.Integer({ description: 'How many of them were followed: one of their buttons was used' }),
  lastFiredAt: OrNull(Moment()),
});
export type RuleView = Static<typeof RuleView>;

/** A map of names to the text the form shows for them. */
const Names = (description: string) =>
  Type.Unsafe<Record<string, string>>({ type: 'object', additionalProperties: { type: 'string' }, description });

export const RuleOptions = Answer({
  events: Names('What a rule can react to, and how the form names it'),
  operators: Names('The comparisons, and how the form names them'),
  placeholders: Names('What a message can insert as {{name}}, and what it is'),
  goalEvents: Type.Array(Type.String(), { description: 'The events a rule runs for per savings goal' }),
  screens: Type.Array(
    Answer({
      screen: Type.Enum(NUDGE_SCREENS),
      name: Type.String(),
      parts: Type.Array(Answer({ item: Type.String(), name: Type.String() }), {
        description: 'The parts of the screen a button can open at',
      }),
    }),
    { description: 'The screens a rule can choose for its button' },
  ),
});
export type RuleOptions = Static<typeof RuleOptions>;

export const RuleTry = Answer(
  {
    outcome: Type.Boolean({ description: 'Would the rule send a nudge right now' }),
    error: OrNull(Type.String({ description: 'Why the condition could not be worked out' })),
    values: Type.Array(Type.String(), { description: "Today's value of each condition, as the user reads it" }),
    title: Type.String(),
    body: Type.String(),
    actions: Type.Array(NudgeAction, { maxItems: 2, description: 'Its buttons, as the nudge would get them' }),
    filled: Type.Boolean({
      description: 'The event brings a payment of its own, which the button fills in on Pay when the nudge is sent',
    }),
  },
  "The rule tried on today's numbers; placeholders without a value today are filled with an example",
);
export type RuleTry = Static<typeof RuleTry>;

const Saved = Answer({ id: Id(), version: Type.Integer() });

export const NudgeRules = {
  list: route('GET', '/api/nudge-rules', { response: { 200: Type.Array(RuleView) } }),
  options: route('GET', '/api/nudge-rules/options', { response: { 200: RuleOptions } }),
  get: route('GET', '/api/nudge-rules/:id', { params: IdParams, response: { 200: RuleView, 404: Problem } }),
  /** Nothing is stored. */
  test: route('POST', '/api/nudge-rules/test', { body: RuleInput, response: { 200: RuleTry, 400: Problem } }),
  create: route('POST', '/api/nudge-rules', { body: RuleInput, response: { 201: Saved, 400: Problem } }),
  /** Saves a new version of the rule. */
  change: route('PUT', '/api/nudge-rules/:id', {
    params: IdParams,
    body: RuleInput,
    response: { 200: Saved, 400: Problem, 404: Problem },
  }),
  /** Switches a rule on or off without changing it. */
  enable: route('PATCH', '/api/nudge-rules/:id', {
    params: IdParams,
    body: Body({ enabled: Type.Boolean({ errorMessage: 'enabled must be true or false' }) }),
    response: { 200: Ok, 400: Problem, 404: Problem },
  }),
  remove: route('DELETE', '/api/nudge-rules/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};
