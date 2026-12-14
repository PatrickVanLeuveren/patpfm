import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  annuityFactor,
  housingShare,
  mortgageFromPurchase,
  NORMS,
  workOutPurchase,
  type PurchaseInput,
} from '../src/homebuy.js';

const base: PurchaseInput = {
  price: 30_000_000,
  income: 5_000_000,
  partnerIncome: null,
  ratePct: 4,
  fixedYears: 10,
  label: 'unknown',
  starter: false,
  premium: null,
};

test('buying a home: the share of the income for the mortgage, by income and test rate', () => {
  assert.equal(housingShare(5_000_000, 4), 22.6);
  assert.equal(housingShare(5_000_000, 5), 23.6);
  // In between two incomes of the table it is interpolated; past the ends it stays.
  assert.equal(housingShare(4_500_000, 4), 22.1);
  assert.equal(housingShare(50_000_000, 4), 27.5);
  assert.equal(housingShare(1_000_000, 4), 0);
  // An annuity of €100,000 at 4% over 30 years is about €477 a month.
  assert.equal(Math.round(10_000_000 * annuityFactor(4, 360)), 47_742);
});

test('buying a home: what you can borrow, the costs, the own money and the monthly costs', () => {
  const r = workOutPurchase(base);
  // €50,000 a year at 4%: 22.6% of the income, about €942 a month, so about €197,000.
  assert.equal(r.testRatePct, 4);
  assert.equal(r.byIncome, 19_720_000);
  assert.equal(r.byValue, 30_000_000);
  assert.deepEqual([r.loan, r.limitedBy, r.nhg], [19_720_000, 'income', true]);
  assert.deepEqual(r.costs, {
    transferTax: 600_000,
    nhgFee: 78_880,
    notary: NORMS.notary,
    valuation: NORMS.valuation,
    advice: NORMS.advice,
    total: 600_000 + 78_880 + 150_000 + 80_000 + 300_000,
  });
  assert.equal(r.priceAboveLoan, 30_000_000 - 19_720_000);
  assert.equal(r.ownMoney, r.priceAboveLoan + r.costs.total);
  // The payment, the interest in it, and the interest back after the notional rental value.
  assert.equal(r.monthly.gross, Math.round(19_720_000 * annuityFactor(4, 360)));
  assert.equal(r.monthly.interest, Math.round((19_720_000 * 0.04) / 12));
  assert.equal(r.monthly.deduction, Math.round((r.monthly.interest - (30_000_000 * 0.0035) / 12) * 0.3756));
  assert.equal(r.monthly.net, r.monthly.gross - r.monthly.deduction);
  assert.deepEqual(r.lifeInsurance, { insured: r.loan, years: 30, premium: NORMS.lifePremium, example: true });
  assert.equal(r.monthlyTotal, r.monthly.net + NORMS.lifePremium);
});

test('buying a home: a short fixed rate, two incomes, the energy label, starters and the value of the home', () => {
  // Fixed for five years: tested at 5% at least, so less to borrow.
  const short = workOutPurchase({ ...base, fixedYears: 5 });
  assert.equal(short.testRatePct, 5);
  assert.ok(short.byIncome < workOutPurchase(base).byIncome);
  // Two incomes count together; an A++++ home allows €30,000 more.
  const two = workOutPurchase({ ...base, partnerIncome: 7_000_000, label: 'a4', price: 80_000_000 });
  assert.equal(two.testIncome, 12_000_000);
  assert.equal(two.labelExtra, 3_000_000);
  const twoPlain = workOutPurchase({ ...base, partnerIncome: 7_000_000, price: 80_000_000 });
  assert.equal(two.byIncome - twoPlain.byIncome, 3_000_000);
  // Above the limit of the guarantee: no NHG and no fee.
  assert.ok(two.loan > NORMS.nhgLimit);
  assert.deepEqual([two.nhg, two.costs.nhgFee], [false, 0]);
  // Starters pay no transfer tax up to the limit, and all of it above.
  assert.equal(workOutPurchase({ ...base, starter: true }).costs.transferTax, 0);
  assert.equal(workOutPurchase({ ...base, starter: true, price: 60_000_000 }).costs.transferTax, 1_200_000);
  // A cheap home: the value limits the loan, and only the costs are own money.
  const cheap = workOutPurchase({ ...base, price: 15_000_000, premium: 1_200 });
  assert.deepEqual([cheap.loan, cheap.limitedBy, cheap.priceAboveLoan], [15_000_000, 'value', 0]);
  assert.equal(cheap.ownMoney, cheap.costs.total);
  assert.deepEqual([cheap.lifeInsurance.premium, cheap.lifeInsurance.example], [1_200, false]);
  // No income to count: nothing to borrow, no insurance, the whole price is own money.
  const none = workOutPurchase({ ...base, income: 0 });
  assert.deepEqual([none.loan, none.monthly.net, none.lifeInsurance.premium], [0, 0, 0]);
  assert.equal(none.ownMoney, 30_000_000 + none.costs.total);
});

test('after buying: the mortgage worked out, with what is left after the payments since the day', () => {
  const loan = workOutPurchase(base).loan;
  assert.deepEqual(mortgageFromPurchase(base, '2026-01-15', '2026-01-20'), {
    type: 'annuity',
    balance: loan,
    ratePct: 4,
    fixedUntil: '2036-01-15',
    homeValue: 30_000_000,
  });
  // Four payments later: the loan grown by the interest, minus the payments.
  const i = 0.04 / 12,
    pay = workOutPurchase(base).monthly.gross;
  const left = Math.round(loan * (1 + i) ** 4 - pay * (((1 + i) ** 4 - 1) / i));
  assert.equal(mortgageFromPurchase(base, '2026-01-15', '2026-05-20')!.balance, left);
  assert.ok(left < loan);
  assert.equal(mortgageFromPurchase({ ...base, income: 0 }, '2026-01-15', '2026-05-20'), null);
});
