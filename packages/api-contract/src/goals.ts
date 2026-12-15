import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Moment, Ok, OrNull, Problem, route } from './route.js';

// ---- Savings goals -------------------------------------------------------------------------------

export const GOAL_STATES = ['reached', 'overdue', 'not_started', 'ahead', 'on_track', 'behind'] as const;

export const GoalView = Answer({
  id: Id(),
  name: Type.String(),
  categoryId: OrNull(Id()),
  target: Cents(),
  balance: Cents(),
  startBalance: Cents({ description: 'What was already saved on the start date' }),
  startDate: Day(),
  targetDate: Day(),
  monthlyReservation: Cents(),
  category: OrNull(Type.String()),
  icon: Type.String(),
  progress: Type.Number({ description: 'Percent of the target that is saved, one decimal' }),
  remaining: Cents(),
  expectedByNow: Cents({ description: 'What a steady saver would have by today' }),
  pace: OrNull(
    Type.Integer({ description: 'Saved as a percentage of expectedByNow; null while nothing is expected yet' }),
  ),
  neededPerMonth: Cents(),
  daysLeft: Type.Integer(),
  milestone: Type.Integer({ description: 'The highest milestone reached, 0 when none' }),
  state: Type.Enum(GOAL_STATES),
  nextMilestone: OrNull(Type.Integer()),
  lifeEventId: OrNull(Id({ description: 'The life event this goal saves for' })),
  laterDate: OrNull(Day(), {
    description:
      'For a goal that is behind: the day the target is reached when saving goes on as it did so far. Null when not behind or when there is no pace to go by',
  }),
});
export type GoalView = Static<typeof GoalView>;

export const GoalList = Answer({
  goals: Type.Array(GoalView),
  milestones: Type.Array(Type.Integer()),
  onTrackFrom: Type.Integer({ description: 'The pace from which a goal is on track' }),
});
export type GoalList = Static<typeof GoalList>;

/** The fields of a goal as they are sent; each says what the user sees when it is wrong. */
const goalFields = {
  name: Type.String({
    minLength: 1,
    maxLength: 80,
    pattern: '\\S',
    errorMessage: 'Give the goal a name (80 characters at most)',
  }),
  categoryId: OrNull(Id({ errorMessage: 'Unknown category' }), { errorMessage: 'Unknown category' }),
  targetAmount: Cents({
    minimum: 1,
    maximum: 1e12,
    errorMessage: 'Fill in the amount you want to save',
    description: 'Target. In cents.',
  }),
  targetDate: Day({ errorMessage: 'Choose the date you want to have it by' }),
  startDate: Day({ errorMessage: 'Choose the date you start saving' }),
  balance: Cents({
    minimum: 0,
    maximum: 1e12,
    errorMessage: 'Fill in what you have saved so far (0 or more)',
    description: 'What is saved. In cents.',
  }),
  monthlyReservation: Cents({
    minimum: 0,
    maximum: 1e12,
    errorMessage: 'Fill in what to set aside each month (0 or more)',
    description: 'Set aside per month. In cents.',
  }),
};

export const NewGoal = Body({
  name: goalFields.name,
  categoryId: Type.Optional(goalFields.categoryId),
  targetAmount: goalFields.targetAmount,
  targetDate: goalFields.targetDate,
  startDate: Type.Optional(goalFields.startDate),
  balance: Type.Optional(goalFields.balance),
  monthlyReservation: Type.Optional(goalFields.monthlyReservation),
  lifeEventId: Type.Optional(
    Id({ errorMessage: 'Unknown life event', description: 'Saves for this life event (see /api/life-events)' }),
  ),
  planKey: Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 40,
      errorMessage: 'Unknown point of the plan',
      description: "The point of the life event's plan this goal is for",
    }),
  ),
});
export type NewGoal = Static<typeof NewGoal>;

export const GoalChange = Body({
  name: Type.Optional(goalFields.name),
  categoryId: Type.Optional(goalFields.categoryId),
  targetAmount: Type.Optional(goalFields.targetAmount),
  targetDate: Type.Optional(goalFields.targetDate),
  startDate: Type.Optional(goalFields.startDate),
  balance: Type.Optional(goalFields.balance),
  monthlyReservation: Type.Optional(goalFields.monthlyReservation),
  deposit: Type.Optional(
    Cents({
      minimum: -1e12,
      maximum: 1e12,
      not: { const: 0 },
      errorMessage: 'Fill in an amount to add or take out',
      description: 'Add to what is saved; negative takes out. In cents. Not together with `balance`',
    }),
  ),
});
export type GoalChange = Static<typeof GoalChange>;

const Milestones = Answer({
  ok: Type.Literal(true),
  nudges: Type.Integer({ description: 'How many milestone messages this sent' }),
});

export const Goals = {
  list: route('GET', '/api/goals', { response: { 200: GoalList } }),
  create: route('POST', '/api/goals', { body: NewGoal, response: { 201: Answer({ id: Id() }), 400: Problem } }),
  /** Changes any field; `balance` sets what is saved, `deposit` adds to it (or takes out, when negative). */
  change: route('PATCH', '/api/goals/:id', {
    params: IdParams,
    body: GoalChange,
    response: { 200: Milestones, 400: Problem, 404: Problem },
  }),
  remove: route('DELETE', '/api/goals/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};

// ---- Setting aside: payday and bill smoothing ----------------------------------------------------

export const PlanLine = Answer({ goalId: Id(), name: Type.String(), amount: Cents() });
export type PlanLine = Static<typeof PlanLine>;

export const Payday = Answer({
  id: Id(),
  payDate: Day(),
  income: Cents(),
  status: Type.Enum(['open', 'done', 'skipped']),
  plan: Type.Array(PlanLine),
  total: Cents(),
  decidedAt: OrNull(Moment()),
  decidedBy: OrNull(Type.Enum(['you', 'transfer', 'next payday'])),
});
export type Payday = Static<typeof Payday>;

export const TRANSFER_STATUSES = ['requested', 'accepted', 'executed', 'rejected', 'failed', 'expired'] as const;

/** A request to the bank to move money, and how far it got. */
export const TransferView = Answer({
  id: Id(),
  purpose: Type.String({ description: 'What asked for it: pay_yourself_first, bill_cover, scheduled, payment, …' }),
  amount: Cents(),
  currency: Type.String(),
  status: Type.Enum(TRANSFER_STATUSES),
  reason: OrNull(Type.String()),
  confirmedBy: OrNull(Type.String()),
  description: OrNull(Type.String()),
  requestedAt: Moment(),
  updatedAt: Moment(),
  expiresOn: Day(),
  paydayId: OrNull(Id()),
  fromAccount: Type.String(),
  toAccount: OrNull(Type.String()),
  toRef: OrNull(Type.String()),
  toSomeoneElse: Type.Boolean(),
  nameCheck: OrNull(Type.Enum(['match', 'close_match', 'no_match', 'not_possible'])),
  bankReference: OrNull(Type.String()),
  scheduledId: OrNull(Id()),
  dueOn: OrNull(Day()),
  publishedAt: OrNull(Moment()),
  processInstanceKey: OrNull(Type.String()),
  processOutcome: OrNull(Type.String()),
});
export type TransferView = Static<typeof TransferView>;

export const SmoothedBill = Answer({
  id: Id(),
  name: Type.String(),
  amount: Cents(),
  cadence: Type.String(),
  next: OrNull(Day()),
  monthly: Cents({ description: 'The share of the bill per month' }),
  reserve: Cents({ description: 'What should be put by today' }),
  dueThisPeriod: Type.Boolean({
    description: 'Due before the next income: free to spend already counts the whole bill',
  }),
  daysToNext: OrNull(Type.Integer()),
});
export type SmoothedBill = Static<typeof SmoothedBill>;

export const SetAsideView = Answer({
  payday: OrNull(Payday),
  transfer: OrNull(TransferView),
  transferFrom: OrNull(Type.String()),
  transferTo: OrNull(Type.String()),
  nextIncome: Day(),
  plan: Type.Array(PlanLine),
  planTotal: Cents(),
  goals: Type.Array(Answer({ id: Id(), name: Type.String(), monthly: Cents(), neededPerMonth: Cents() })),
  bills: Answer({
    smoothing: Type.Boolean(),
    items: Type.Array(SmoothedBill),
    monthly: Cents(),
    shouldHold: Cents(),
    reserved: Cents(),
  }),
});
export type SetAsideView = Static<typeof SetAsideView>;

export const Smoothing = Body({ smoothBills: Type.Boolean({ errorMessage: 'smoothBills must be true or false' }) });

export const PaydayAnswer = Body({
  action: Type.Enum(['done', 'skip', 'transfer'], { errorMessage: 'Choose done, skip or transfer' }),
  amounts: Type.Optional(
    Type.Record(
      Type.String(),
      Cents({ minimum: 0, maximum: 1e12, errorMessage: 'Fill in an amount of 0 or more for each goal' }),
      {
        description: 'Cents per goal id, to change what was proposed',
      },
    ),
  ),
});
export type PaydayAnswer = Static<typeof PaydayAnswer>;

const FreeToSpend = Cents({ description: 'Free to spend after the change' });

export const SetAside = {
  /** Everything the "set aside" part of the Goals screen shows. */
  overview: route('GET', '/api/set-aside', { response: { 200: SetAsideView } }),
  /** Switches bill smoothing on or off. */
  smoothing: route('PATCH', '/api/set-aside', {
    body: Smoothing,
    response: { 200: Answer({ ok: Type.Literal(true), freeToSpend: FreeToSpend }), 400: Problem },
  }),
  /** Answers an open payday: `done` adds the amounts to the goals, `skip` lets this month pass, `transfer` asks the bank to move it. */
  payday: route('POST', '/api/set-aside/payday/:id', {
    params: IdParams,
    body: PaydayAnswer,
    response: {
      200: Answer({ ok: Type.Literal(true), nudges: Type.Integer(), freeToSpend: FreeToSpend }),
      202: Answer(
        { ok: Type.Literal(true), transferId: Id(), status: Type.Literal('requested') },
        'The bank is asked; the payday stays open until it answers',
      ),
      400: Problem,
      404: Problem,
      409: Problem,
    },
  }),
};
