# Fixed costs before they are a pattern

*Usual spending per day* is the spending that is not a fixed cost, in a typical month. Until now a
fixed cost was a payment that belongs to a recurring pattern. A monthly pattern is only found after
three payments, so in the first months of bank data the rent, mortgage, insurance and loans of a
user counted as everyday spending, and free to spend came out far too low.

Measured on the example persons of the calculation editor, with two months of bank data (usual
spending per day, before → after; with two years of data for comparison):

| Example person | Before | After | Two years of data |
|---|---|---|---|
| Working, living with parents | €53.49 | €24.11 | €38.58 |
| Student in a room | €49.23 | €23.05 | €17.97 |
| Married, a baby, own house | €169.82 | €49.61 | €61.71 |
| Single, saving | €92.14 | €36.28 | €38.52 |

With two months of data, only one month is full (the first one is only partly in the bank data), so
the number after is one month's spending; the two-year number is the median of six. The differences
left are what a single month is like, and payments such as tuition or fuel that become a pattern
later.

## Options

**A. Categories of fixed costs (chosen).** A payment in a category of fixed costs is a fixed cost,
pattern or not: housing (rent, mortgage, energy, water, internet and TV, board), phone, health
insurance, childcare, car insurance and road tax, subscriptions, and everything under Finance
(loans, taxes, insurance). So is a payment to a merchant marked as a subscription, such as the gym
or a bike plan. The categories are already on every payment, so this works from the first one.

- *A1, always (chosen)*: the rule holds for everyone, also with years of data. One rule that can be
  explained in a sentence, and it also catches a fixed cost that never becomes a pattern (rent paid
  on a different day each month, a yearly insurance in its first year). A one-off bill in such a
  category, such as the deductible of the health insurance, no longer counts as everyday spending
  either; as the typical month is a median, one such bill hardly moved it anyway.
- *A2, only while patterns cannot be found yet* (the first three months of bank data): keeps
  one-off bills in those categories in everyday spending for users with a longer history, but makes
  what counts depend on how old the data is, which is harder to explain and to test, and misses the
  fixed costs that never become a pattern.

**B. Find a monthly pattern after two payments.** Would also put the rent in *Bills on the way*,
but two payments of the same amount are often not a rhythm (two payments to the same shop), so
patterns, their nudges and the forecast would get less reliable for everyone. Not chosen; see
below for a narrower form.

**C. Leave it.** Users in their first months see free to spend far below what they have, which is
what made them doubt the number.

## What it does not do

A fixed cost that is no pattern yet is left out of everyday spending, but it is not predicted
either: it is not in *Bills on the way* until the third payment. Before, it was spread over the
days as everyday spending, which made free to spend far too low inside the period, but by chance
roughly right over a longer horizon such as the projected balance. A next step could be option B
only for the categories of fixed costs: two monthly payments of about the same amount in such a
category make a pattern, so they are predicted as well. Built since, together with salary and
benefits: [two-payment-patterns.md](two-payment-patterns.md).

## Where

- `apps/backend/src/forecast.ts`: `FIXED_COST_CATEGORIES` and the condition for `day_to_day` and
  `fixed` in `dayToDayMonths`. Free to spend, the year ahead, the projected balance and the
  *Usual spending per day* block all use it.
- `apps/web/src/explain.tsx`: the sentence under *Everyday spending*.
- Test: `apps/backend/test/integration/fixedcosts.test.ts`.

## Screenshots

*Married, a baby, own house* with two months of bank data, on *How free to spend is calculated*.

| Before | After |
|---|---|
| ![](fixed-costs-before-patterns/before-desktop.png) | ![](fixed-costs-before-patterns/after-desktop.png) |

| On a phone |
|---|
| ![](fixed-costs-before-patterns/after-mobile.png) |
