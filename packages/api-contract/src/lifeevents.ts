import { Type, type Static } from 'typebox';
import { Answer, Body, Cents, Day, Id, IdParams, Ok, OrNull, Problem, route } from './route.js';

export const LIFE_EVENT_KINDS = ['living_together', 'home_bought', 'wedding', 'baby'] as const;
export type LifeEventKind = (typeof LIFE_EVENT_KINDS)[number];

export const LifeKind = Answer({
  kind: Type.Enum(LIFE_EVENT_KINDS),
  icon: Type.String(),
  planned: Type.String({ description: 'Said of a planned event, e.g. Buying a home' }),
  happened: Type.String({ description: 'Said of one that happened, e.g. Bought a home' }),
});
export type LifeKind = Static<typeof LifeKind>;

export const PlanGoalView = Answer({
  key: Type.String(),
  name: Type.String(),
  amount: Cents({ description: 'An example amount to save, to change before saving for it' }),
  categoryId: OrNull(Id()),
  targetDate: Day({
    description: 'When to have it: the day of the event, or a year from today when that is close or past',
  }),
  why: Type.String(),
  goal: OrNull(
    Answer({
      id: Id(),
      target: Cents(),
      balance: Cents(),
      progress: Type.Number({ description: 'Percent saved, one decimal' }),
    }),
  ),
});
export type PlanGoalView = Static<typeof PlanGoalView>;

export const PlanCheckView = Answer({
  key: Type.String(),
  text: Type.String(),
  href: OrNull(Type.String({ description: 'Where in the app it is done, as a screen hash' })),
  done: Type.Boolean(),
});
export type PlanCheckView = Static<typeof PlanCheckView>;

export const PlanChangeView = Answer({
  key: Type.String(),
  name: Type.String(),
  amount: Cents({
    description: 'Per time it comes (every month or every quarter): negative is more going out, positive is more left',
  }),
  from: Day({ description: 'The first day it counts: the day of the event plus the months it waits' }),
  every: Type.Union([Type.Literal(1), Type.Literal(3)], { description: 'Every month (1) or every quarter (3)' }),
  way: Type.Enum(['out', 'in'], {
    description: 'out: it costs money (the amount is 0 or less); in: it leaves more (0 or more)',
  }),
  why: Type.String(),
  own: Type.Boolean({ description: 'The user set the amount; otherwise an example or worked out from their payments' }),
  ahead: Type.Boolean({
    description: 'Its first day is still to come, so it counts in the year ahead (GET /api/outlook/year)',
  }),
});
export type PlanChangeView = Static<typeof PlanChangeView>;

export const ENERGY_LABELS = ['unknown', 'e_g', 'c_d', 'a_b', 'a1_a2', 'a3', 'a4'] as const;
export type EnergyLabel = (typeof ENERGY_LABELS)[number];
export const FIXED_YEARS = [1, 5, 10, 15, 20, 30] as const;

const labelText =
  'The energy label of the home: unknown, e_g (E, F or G), c_d (C or D), a_b (A or B), a1_a2 (A+ or A++), a3 (A+++) or a4 (A++++)';

/** What the user fills in to work out buying a home. */
export const PurchaseInput = Body({
  price: Cents({
    minimum: 1_000_000,
    maximum: 500_000_000,
    errorMessage: 'Fill in the price of the home, from €10,000 to €5,000,000',
  }),
  income: Cents({
    minimum: 0,
    maximum: 100_000_000,
    errorMessage: 'Fill in your gross income a year, up to €1,000,000',
    description: 'Gross income a year, in cents',
  }),
  partnerIncome: OrNull(
    Cents({ minimum: 0, maximum: 100_000_000, errorMessage: 'Fill in the gross income a year of your partner' }),
    { errorMessage: 'Fill in the gross income a year of your partner, or leave it empty' },
  ),
  ratePct: Type.Number({
    minimum: 0,
    maximum: 15,
    errorMessage: 'Fill in an interest rate from 0 to 15%',
    description: 'The interest rate, in percent a year',
  }),
  fixedYears: Type.Enum(FIXED_YEARS, {
    errorMessage: 'Choose how long the rate is fixed',
    description: 'Years the rate is fixed: 1, 5, 10, 15, 20 or 30',
  }),
  label: Type.Enum(ENERGY_LABELS, { errorMessage: 'Choose the energy label', description: labelText }),
  starter: Type.Boolean({
    errorMessage: 'Say whether you are all from 18 to 35 and buy a first home',
    description: 'Every buyer is from 18 to 35 and buys a first home to live in: no transfer tax up to the limit',
  }),
  premium: OrNull(
    Cents({ minimum: 0, maximum: 100_000, errorMessage: 'Fill in a premium of at most €1,000 a month' }),
    {
      errorMessage: 'Fill in a premium of at most €1,000 a month, or leave it empty',
      description: 'The premium a month of a term life insurance from a quote; null for the example',
    },
  ),
});
export type PurchaseInput = Static<typeof PurchaseInput>;

export const PurchaseResult = Answer(
  {
    testRatePct: Type.Number({
      description: 'The rate the lender tests with: the rate, and at least 5% when fixed for less than ten years',
    }),
    housingSharePct: Type.Number({ description: 'The share of the income that may go to the mortgage, in percent' }),
    testIncome: Cents({ description: 'Both incomes together' }),
    byIncome: Cents({ description: 'What the income allows, with the extra for the energy label' }),
    labelExtra: Cents({ description: 'The extra for an energy-efficient home' }),
    byValue: Cents({ description: 'What the value of the home allows: 100% of it' }),
    loan: Cents({ description: 'The mortgage: the lower of the two' }),
    limitedBy: Type.Enum(['income', 'value']),
    nhg: Type.Boolean({ description: 'The loan fits the National Mortgage Guarantee' }),
    costs: Answer({
      transferTax: Cents({ description: '2% of the price, none for starters up to the limit' }),
      nhgFee: Cents({ description: 'The fee for the National Mortgage Guarantee' }),
      notary: Cents({ description: 'An example' }),
      valuation: Cents({ description: 'An example' }),
      advice: Cents({ description: 'An example' }),
      total: Cents(),
    }),
    priceAboveLoan: Cents({ description: 'The part of the price above the mortgage' }),
    ownMoney: Cents({ description: 'The price above the mortgage plus the costs' }),
    monthly: Answer({
      gross: Cents({ description: 'The payment a month (annuity over 30 years)' }),
      interest: Cents({ description: 'The interest in the first payment' }),
      deduction: Cents({
        description: 'The interest back from the tax office a month, after the notional rental value',
      }),
      net: Cents({ description: 'The payment minus the interest back' }),
    }),
    lifeInsurance: Answer({
      insured: Cents({ description: 'The amount insured: the mortgage, falling with it' }),
      years: Type.Integer(),
      premium: Cents({ description: 'A month' }),
      example: Type.Boolean({ description: 'The premium is an example, not from a quote' }),
    }),
    monthlyTotal: Cents({ description: 'The net payment plus the premium' }),
  },
  'Buying a home worked out: an indication by the lending norms of 2026, simplified',
);
export type PurchaseResult = Static<typeof PurchaseResult>;

export const PurchaseView = Answer(
  {
    price: Cents(),
    income: Cents(),
    partnerIncome: OrNull(Cents()),
    ratePct: Type.Number(),
    fixedYears: Type.Enum(FIXED_YEARS),
    label: Type.Enum(ENERGY_LABELS),
    starter: Type.Boolean(),
    premium: OrNull(Cents()),
    result: PurchaseResult,
  },
  'What the user filled in under What you can borrow, and what it comes to',
);
export type PurchaseView = Static<typeof PurchaseView>;

export const LifeEventView = Answer({
  id: Id(),
  kind: Type.Enum(LIFE_EVENT_KINDS),
  icon: Type.String(),
  label: Type.String({ description: 'Buying a home while planned, Bought a home once it happened' }),
  on: Day({ description: 'When it happened or is planned, or when the app first saw a sign of it' }),
  planned: Type.Boolean({ description: 'The day is still to come' }),
  source: Type.Enum(['told', 'detected'], { description: 'Told by the user, or seen in the bank data' }),
  state: Type.Enum(['asked', 'confirmed'], {
    description: 'asked: seen in the bank data and not answered yet; confirmed: told or answered with yes',
  }),
  evidence: OrNull(Type.String({ description: 'What the app saw, as a sentence' })),
  goals: Type.Array(PlanGoalView, { description: 'What to save for; empty while asked' }),
  checks: Type.Array(PlanCheckView, { description: 'What to arrange; empty while asked' }),
  changes: Type.Array(PlanChangeView, { description: 'What changes every month from the event on; empty while asked' }),
  purchase: OrNull(PurchaseView, {
    description:
      'Buying a home: what you can borrow, worked out from what the user filled in; null until then and for other events',
  }),
});
export type LifeEventView = Static<typeof LifeEventView>;

export const LifeEventList = Answer({
  events: Type.Array(LifeEventView, {
    description: 'The questions first, then the planned ones (soonest first), then what happened (newest first)',
  }),
  kinds: Type.Array(LifeKind, { description: 'The life events there are, to add one' }),
});
export type LifeEventList = Static<typeof LifeEventList>;

const onError = 'Fill in the day: at most five years ago, or up to ten years ahead';

export const NewLifeEvent = Body({
  kind: Type.Enum(LIFE_EVENT_KINDS, { errorMessage: 'Choose a life event' }),
  on: Day({ errorMessage: onError }),
});
export type NewLifeEvent = Static<typeof NewLifeEvent>;

export const LifeEventChange = Body({
  state: Type.Optional(Type.Enum(['confirmed', 'dismissed'], { errorMessage: 'Answer with confirmed or dismissed' })),
  on: Type.Optional(Day({ errorMessage: onError })),
  done: Type.Optional(
    Type.Array(Type.String({ maxLength: 40 }), {
      maxItems: 20,
      errorMessage: 'done is the list of points ticked off',
      description: 'The keys of the points of the plan that are done',
    }),
  ),
  changes: Type.Optional(
    Type.Record(
      Type.String({ maxLength: 40 }),
      Cents({
        minimum: -2_000_000,
        maximum: 2_000_000,
        errorMessage: 'Fill in an amount per month of at most €20,000',
      }),
      {
        maxProperties: 10,
        errorMessage: 'Fill in an amount per month of at most €20,000',
        description:
          'Your own amounts for monthly changes of the plan, by key, in cents. The sign follows the change (`way`): a cost is always more going out. 0 switches a change off; keys left out keep what they had.',
      },
    ),
  ),
});
export type LifeEventChange = Static<typeof LifeEventChange>;

export const LifeEvents = {
  /** Your life events with a plan for each, and the kinds there are. */
  list: route('GET', '/api/life-events', { response: { 200: LifeEventList } }),
  /** Adds a life event that happened or is planned. The same kind on the same day again confirms it. */
  create: route('POST', '/api/life-events', {
    body: NewLifeEvent,
    response: { 201: Answer({ id: Id() }), 400: Problem },
  }),
  /** Answers the app's question, moves the day, ticks off points of the plan, or sets amounts of its monthly changes. */
  change: route('PATCH', '/api/life-events/:id', {
    params: IdParams,
    body: LifeEventChange,
    response: { 200: Ok, 400: Problem, 404: Problem },
  }),
  /**
   * Buying a home: works out what you can borrow, the costs, the own money and the monthly costs, and
   * keeps what was filled in. The goal for the costs of buying and the mortgage and term life insurance
   * every month follow it.
   */
  purchase: route('PUT', '/api/life-events/:id/purchase', {
    params: IdParams,
    body: PurchaseInput,
    response: { 200: PurchaseView, 400: Problem, 404: Problem },
  }),
  /** Clears what was filled in under What you can borrow; the plan goes back to its examples. */
  clearPurchase: route('DELETE', '/api/life-events/:id/purchase', {
    params: IdParams,
    response: { 200: Ok, 404: Problem },
  }),
  /** Removes a life event; goals saved for it stay. */
  remove: route('DELETE', '/api/life-events/:id', { params: IdParams, response: { 200: Ok, 404: Problem } }),
};
