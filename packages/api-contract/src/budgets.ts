import { Type, type Static } from 'typebox';
import { Answer, Cents, Id, route } from './route.js';

export const ProposedBudget = Answer({
  categoryId: Id(),
  name: Type.String(),
  icon: Type.String(),
  usual: Cents({ description: 'What went out here per month, over the last 90 days' }),
  amount: Cents({ description: 'The budget proposed: the usual amount, rounded up to €10' }),
});
export type ProposedBudget = Static<typeof ProposedBudget>;

export const BudgetProposal = Answer({
  budgets: Type.Array(ProposedBudget, {
    description:
      'At most four categories of everyday spending without a budget, most spent first; empty with less than two months of spending',
  }),
});
export type BudgetProposal = Static<typeof BudgetProposal>;

export const Budgets = {
  proposal: route('GET', '/api/budgets/proposal', { response: { 200: BudgetProposal } }),
  /** Sets the budgets of the proposal as it is now. */
  acceptProposal: route('POST', '/api/budgets/proposal', {
    response: {
      200: Answer({ ok: Type.Literal(true), set: Type.Integer({ description: 'How many budgets were set' }) }),
    },
  }),
};
