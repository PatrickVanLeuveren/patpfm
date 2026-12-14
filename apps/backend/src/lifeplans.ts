/**
 * What to plan for, per life event: what to save for (with an example amount the user changes) and
 * what to arrange. General points that hold for most people in the Netherlands, not advice.
 */
import { addMonths, type Day } from './dates.js';

export const LIFE_EVENT_KINDS = ['living_together', 'home_bought', 'wedding', 'baby'] as const;
export type LifeEventKind = (typeof LIFE_EVENT_KINDS)[number];

export interface PlanGoal {
  key: string;
  name: string;
  /** An example amount in cents; the user changes it before saving for it. */
  amount: number;
  /** A category for the goal, as in the category list. */
  category: string | null;
  why: string;
}
export interface PlanCheck {
  key: string;
  text: string;
  /** Where in the app this is done, as a screen hash, when it is. */
  href?: string;
}
/**
 * What changes every month from an event on: an example amount per month (negative: more goes out,
 * positive: more is left), or one worked out from the user's own housing payments.
 */
export interface PlanChange {
  key: string;
  name: string;
  /** Cents per time it comes; used when there is no `from`, and when the user's own payments give nothing. */
  amount: number;
  /** Worked out from the user's housing payments: all of them, or the rent only, times `share`. */
  from?: { housing: 'all' | 'rent'; share: number };
  /** Months after the day of the event it starts. */
  after: number;
  /** Every month, or every quarter. */
  every: 1 | 3;
  why: string;
}
export interface LifePlan {
  icon: string;
  /** Said of a planned event, and of one that happened. */
  planned: string;
  happened: string;
  goals: PlanGoal[];
  checks: PlanCheck[];
  changes: PlanChange[];
}

export const LIFE_PLANS: Record<LifeEventKind, LifePlan> = {
  living_together: {
    icon: '🏠',
    planned: 'Moving in together',
    happened: 'Moved in together',
    goals: [
      {
        key: 'moving',
        name: 'Moving costs',
        amount: 150_000,
        category: null,
        why: 'A van, boxes, the deposit for the new place and a few weeks of paying two rents.',
      },
      {
        key: 'furnishing',
        name: 'Furnishing together',
        amount: 250_000,
        category: 'shopping.home',
        why: 'What one of you does not have yet: a bigger bed, a sofa, kitchen things.',
      },
    ],
    checks: [
      { key: 'shared', text: 'Agree who pays what, for example with a joint account for the shared costs.' },
      {
        key: 'contract',
        text: 'Think about a cohabitation agreement at a notary: it settles what belongs to whom, and pension funds often ask for it for a partner pension.',
      },
      { key: 'insurance', text: 'Combine your insurance: one liability and one contents policy for the household.' },
      { key: 'allowances', text: "Check your allowances: they count your partner's income too." },
      { key: 'notice', text: 'Give notice on the old home in time, so you do not pay two rents for long.' },
    ],
    changes: [
      {
        key: 'shared_housing',
        name: 'Sharing the costs of the home',
        amount: 0,
        from: { housing: 'all', share: 0.5 },
        after: 0,
        every: 1,
        why: 'Together you pay for one home instead of two, so your share of the rent, energy, water and internet is about half of what you pay now. Worked out from your own housing payments.',
      },
      {
        key: 'shared_bills',
        name: 'Combined insurance and subscriptions',
        amount: 3_000,
        after: 1,
        every: 1,
        why: 'One liability and one contents policy for the household, and subscriptions you no longer both pay. An example: set your own amount.',
      },
    ],
  },
  home_bought: {
    icon: '🏡',
    planned: 'Buying a home',
    happened: 'Bought a home',
    goals: [
      {
        key: 'buying_costs',
        name: 'Costs of buying a home',
        amount: 1_500_000,
        category: 'living.housing',
        why: 'The costs a mortgage does not cover: transfer tax (none for most first buyers under 35), the notary, a valuation and the mortgage advice. Often a few percent of the price.',
      },
      {
        key: 'moving',
        name: 'Moving and furnishing',
        amount: 500_000,
        category: 'shopping.home',
        why: 'Moving, a floor, curtains and the first jobs in the new home.',
      },
    ],
    checks: [
      {
        key: 'borrow',
        text: 'Find out what you can borrow: it depends on your income, the interest rate and the energy label of the home.',
      },
      { key: 'advice', text: 'Get mortgage advice and compare offers from several lenders.' },
      {
        key: 'life_insurance',
        text: 'Take out a term life insurance, so the mortgage can still be paid if one of you dies.',
      },
      { key: 'home_insurance', text: 'Insure the building from the day you get the keys.' },
      { key: 'mortgage', text: 'Once you have the keys, add your mortgage in the app.', href: '#mortgage' },
    ],
    changes: [
      {
        key: 'mortgage',
        name: 'Mortgage',
        amount: -130_000,
        after: 0,
        every: 1,
        why: 'An example for a mortgage of about €300,000 at 4% over 30 years, with part of the interest back from the tax office. Set the amount from your mortgage offer.',
      },
      {
        key: 'rent',
        name: 'No more rent',
        amount: 0,
        from: { housing: 'rent', share: 1 },
        after: 1,
        every: 1,
        why: 'The rent you pay now stops, often a month after you get the keys. Worked out from your own rent payments.',
      },
      {
        key: 'owner_costs',
        name: 'Building insurance, property tax and upkeep',
        amount: -25_000,
        after: 0,
        every: 1,
        why: 'As an owner you insure the building, pay property tax and the water board, and put money aside for upkeep. An example: set your own amount.',
      },
      {
        key: 'life_insurance',
        name: 'Term life insurance',
        amount: -2_000,
        after: 0,
        every: 1,
        why: 'Pays off the mortgage, or part of it, if one of you dies. The premium depends on your age, your health and the amount: an example, fill in a quote.',
      },
    ],
  },
  wedding: {
    icon: '💍',
    planned: 'Getting married',
    happened: 'Got married',
    goals: [
      {
        key: 'wedding',
        name: 'Wedding',
        amount: 1_200_000,
        category: 'leisure',
        why: 'The venue, food and drinks, clothes, rings and photos. It can be much less, or more: set your own budget.',
      },
    ],
    checks: [
      {
        key: 'terms',
        text: 'Decide whether you want prenuptial terms: they are made at a notary before the wedding.',
      },
      { key: 'will', text: 'Make or update your wills.' },
      { key: 'pension', text: 'Check the partner pension and who benefits from your insurance policies.' },
      { key: 'allowances', text: 'Check your allowances: as partners you count as one household.' },
    ],
    changes: [],
  },
  baby: {
    icon: '👶',
    planned: 'A baby on the way',
    happened: 'A baby was born',
    goals: [
      {
        key: 'baby_things',
        name: 'Baby things',
        amount: 250_000,
        category: null,
        why: 'A cot, a pram, a car seat, clothes and nappies for the first months.',
      },
      {
        key: 'leave',
        name: 'Buffer for parental leave',
        amount: 300_000,
        category: null,
        why: 'Part of parental leave is paid and part is not, so for a while less may come in.',
      },
    ],
    checks: [
      { key: 'health', text: 'Add the baby to your health insurance: it is free for children.' },
      { key: 'child_benefit', text: 'Child benefit comes every quarter from the SVB once the baby is registered.' },
      { key: 'childcare', text: 'If you both work, arrange childcare and apply for the childcare allowance in time.' },
      { key: 'leave_plan', text: 'Plan your parental leave together, and what it means for your income.' },
      { key: 'life_insurance', text: 'Think about a term life insurance and a will that names a guardian.' },
    ],
    changes: [
      {
        key: 'baby_costs',
        name: 'Nappies, food and clothes',
        amount: -25_000,
        after: 0,
        every: 1,
        why: 'A young child costs about €200 to €300 a month in nappies, food, clothes and care products.',
      },
      {
        key: 'child_benefit',
        name: 'Child benefit',
        amount: 28_000,
        after: 3,
        every: 3,
        why: 'The SVB pays it every quarter, from the quarter after the birth: about €280 a quarter for a child under six.',
      },
      {
        key: 'childcare',
        name: 'Childcare, after the allowance',
        amount: -60_000,
        after: 4,
        every: 1,
        why: 'If you both work: daycare a few days a week, from when the leave ends. The childcare allowance pays back most of it, depending on your income. An example: set your own amount.',
      },
    ],
  },
};

/** When to have saved for an event: the day itself when it is at least a month away, otherwise a year from today. */
export function goalDate(on: Day, today: Day): Day {
  return on >= addMonths(today, 1) ? on : addMonths(today, 12);
}

/** A monthly change of a life event's plan, worked out for one user. */
export interface ResolvedChange {
  key: string;
  name: string;
  /** Cents per time it comes: negative is more going out, positive is more left. */
  amount: number;
  /** The first day it counts. */
  from: Day;
  every: 1 | 3;
  /** It costs money, or leaves more. */
  way: 'out' | 'in';
  why: string;
  /** The user set the amount. */
  own: boolean;
}

/**
 * The monthly changes of a plan for one event: from the day of the event plus the months the change
 * waits, with the user's own amount when they set one, otherwise what was worked out for the event (the
 * mortgage of a home worked out), the example, or what their own housing payments (per month) give.
 */
export function resolveChanges(
  kind: LifeEventKind,
  on: Day,
  own: Record<string, number>,
  housing: { all: number; rent: number },
  workedOut: Record<string, { amount: number; why: string }> = {},
): ResolvedChange[] {
  return LIFE_PLANS[kind].changes.map((c) => {
    const way = c.from || c.amount > 0 ? 'in' : 'out';
    const w = workedOut[c.key];
    const worked = w ? w.amount : c.from ? Math.round(housing[c.from.housing] * c.from.share) : c.amount;
    // An own amount is taken by its size: the change decides whether it costs or leaves more.
    const mine = typeof own[c.key] === 'number' ? Math.abs(own[c.key]) * (way === 'out' ? -1 : 1) || 0 : null;
    return {
      key: c.key,
      name: c.name,
      amount: mine ?? worked,
      from: addMonths(on, c.after),
      every: c.every,
      way,
      // What was worked out explains its own amount; an own amount takes the plan's general text.
      why: (mine === null && w?.why) || c.why,
      own: mine !== null,
    };
  });
}
