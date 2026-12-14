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
export interface LifePlan {
  icon: string;
  /** Said of a planned event, and of one that happened. */
  planned: string;
  happened: string;
  goals: PlanGoal[];
  checks: PlanCheck[];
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
  },
};

/** When to have saved for an event: the day itself when it is at least a month away, otherwise a year from today. */
export function goalDate(on: Day, today: Day): Day {
  return on >= addMonths(today, 1) ? on : addMonths(today, 12);
}
