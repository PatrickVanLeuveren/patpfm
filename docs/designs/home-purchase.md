# Buying a home, worked out

The third step of [life events with a plan](life-events-plan.md). Someone planning to buy a home wants
to know three things before they start looking: how much they can borrow, how much of their own money
they need, and what the home will cost every month. A mortgage also comes with a term life insurance,
so the mortgage can still be paid if one of the buyers dies.

This step works those out. After buying, the mortgage and the insurance are filled in in the app from
the same figures (see *After buying* below).

## The three options

### A. A calculator in the plan of *Buying a home* (chosen)

*What you can borrow* is the first part of the plan. The user fills in the price, their gross income
(and their partner's), the rate, how long it is fixed, the energy label and whether they are starters.
The app shows:
- what they can borrow, and whether the income or the price sets the limit;
- the costs of buying and the own money needed;
- the payment a month before and after the interest back;
- a term life insurance for the mortgage.

The rest of the plan follows: the goal for the costs of buying takes the own money needed, and the
mortgage and the insurance under *Every month* (and so in the year ahead) take the monthly costs.

- For: one place for the whole plan; the figures feed what was built in the earlier steps, and they
  are kept for after the purchase.
- Against: only for someone who added the life event.

### B. A separate *What can I borrow* screen

A calculator of its own, under Mortgage or Picture, as lenders have on their websites.

- For: anyone can try it, without a life event.
- Against: it stands alone: nothing in the plan, the goals or the year ahead changes with it. And the
  Mortgage tab only shows once there is a mortgage.

### C. Send the user to a mortgage adviser

The plan only says to get advice, with a link to book it.

- For: the real figures, from someone who may give advice.
- Against: the app has no lenders or advisers, and the user leaves the app before knowing whether
  buying is within reach.

## Why A

Buying a home is already planned under Goals, with what to save for and what changes every month.
The calculator fills in the example amounts there with the user's own situation, and keeps them for
when the mortgage starts. Someone without a planned purchase gets to it by adding the life event, which
takes one click.

## How it works

`apps/backend/src/homebuy.ts` works it out; the figures are in `NORMS`. It is an indication by the
lending norms of 2026, simplified, not advice.

- **By income**:
  - A share of the gross yearly income may go to the mortgage. The share depends on the income: from
    13.5% at €20,000 to 27.5% from €125,000, at a test rate of 4%, interpolated in between.
  - The share is a point higher per percent of test rate.
  - The test rate is the rate, but at least 5% when the rate is fixed for less than ten years.
  - Two incomes count together.
  - The monthly amount this allows, as an annuity at the test rate over 30 years, is the loan.
  - An energy-efficient home allows more: €5,000 (C, D), €10,000 (A, B), €20,000 (A+, A++), €25,000
    (A+++) or €30,000 (A++++).
- **By value**: at most the price of the home.
- **The mortgage** is the lower of the two, rounded down to hundreds of euros. It fits the National
  Mortgage Guarantee up to €470,000.
- **The costs of buying**:
  - transfer tax: 2% of the price, none when every buyer is from 18 to 35 and buys a first home of up
    to €555,000;
  - the guarantee: 0.4% of the loan;
  - example costs for the notary (€1,500), the valuation (€800) and the advice (€3,000).
- **Own money** is the part of the price above the mortgage plus the costs.
- **A month**:
  - the annuity at the rate over 30 years;
  - minus the interest back: 37.56% of the interest above the notional rental value of 0.35% of the
    price a year;
  - plus the premium of a term life insurance for the loan, falling with it over 30 years. The
    premium comes from the user's quote, or is an example of €20.

The user's inputs are kept in `life_event.purchase` and worked out when read, so a change in the norms
shows at once.

The sources for the 2026 figures were the government, NHG and Nibud announcements, and the 2026 tables
as published by mortgage advisers. The official tables could not be fetched from here. The share of the
income is therefore simplified to a curve that matches published examples: €50,000 at 4% gives 22.6%
and about €197,000. Replacing `NORMS.housingShare` with the official table is a contained change.

## As built

| The form | Worked out | On a phone |
|---|---|---|
| ![Form](home-purchase/form-desktop.png) | ![Outcome](home-purchase/outcome-desktop.png) | ![Phone](home-purchase/outcome-mobile.png) |

| The plan follows it | On a phone |
|---|---|
| ![Plan](home-purchase/plan-desktop.png) | ![Phone](home-purchase/plan-mobile.png) |

## After buying

Once the day of buying has come, the mortgage and the term life insurance belong in the app. Bank data
shows the payment to the lender and the premium to the insurer, not the contracts, and a product in the
app hangs on the pattern of its payment. Three ways were considered:

- **A. Fill in the usual ways to add them (chosen).** *Now that you bought it* in the plan leads to
  adding the mortgage and the term life insurance as before: pick the payment, check the facts, save.
  The facts come from *What you can borrow*: the loan after the payments made since the day of buying
  (an annuity), the rate, fixed until the day of buying plus the fixed years, and the price as the value
  of the home. The insurance question names the insurance of the calculation, and one button ticks
  *life*. Payments that started since buying are listed first.
- **B. Make them by themselves on the day of buying.** Fewer clicks, but the app would invent a contract:
  the real loan, rate and premium are often different from the indication, and until the first payment
  there is no pattern to hang it on. Facts the user never saw would feed the outlook.
- **C. Only a reminder under Arrange.** Simple, but the user types everything again that the app
  already worked out.

A keeps the user in charge of the facts (they check them against the lender's statement) and saves the
typing. The two points under *Arrange* are ticked off by themselves once the app has a mortgage and an
insurance that covers life.

| Now that you bought it | On a phone |
|---|---|
| ![After buying](home-purchase/after-desktop.png) | ![Phone](home-purchase/after-mobile.png) |

| The mortgage filled in | On a phone |
|---|---|
| ![Mortgage](home-purchase/mortgage-form-desktop.png) | ![Phone](home-purchase/mortgage-form-mobile.png) |

| The insurance question | On a phone |
|---|---|
| ![Insurance](home-purchase/insurance-ask-desktop.png) | ![Phone](home-purchase/insurance-ask-mobile.png) |
