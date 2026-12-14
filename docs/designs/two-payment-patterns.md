# Patterns after two payments: fixed costs, salary and benefits

A monthly pattern was only found after three payments. With two months of bank data, the rent,
the mortgage, insurance, a loan and subscriptions were no pattern yet: since
[fixed-costs-before-patterns.md](fixed-costs-before-patterns.md) they no longer counted as
everyday spending, but they were not in *Bills on the way* either. The question was how reliably
the next payment can be told from two.

## How reliable two payments are

A backtest on the seven example households with two years of bank data. Every two payments in a row
to one counterparty, 26 to 34 days apart, with amounts within a tenth of each other, predict a third
a month after the second. Did it come within 5 days, at an amount within a tenth?

| Payments | Predictions | Came as predicted | On the day, other amount | More than 5 days off | Never came |
|---|---:|---:|---:|---:|---:|
| Fixed costs going out | 1,252 | 1,215 (97%) | 27 | 10 | 0 |
| Benefits coming in | 95 | 95 (100%) | 0 | 0 | 0 |
| Salary coming in | 135 | 108 (80%) | 18 | 9 | 0 |
| Other income | 19 | 17 | 0 | 2 | 0 |
| Other payments going out | 123 | 60 (49%) | 3 | 50 | 10 |

The salaries that missed are jobs with changing hours (delivery, a café), the month with holiday
pay, and small expense claims paid by the same employer. Other payments are often two visits to the
same shop that happened to be a month apart. Caveat: example data never ends a contract, so the
real share of thirds that never come is higher than 0.

## Options

**A. Every payment after two.** Half of the other payments would be predicted wrongly, and each
wrong one would also be a *payment didn't come in* nudge. Not chosen.

**B. Fixed costs only, going out** (what was asked first). Built and measured first. The bills up to
the end of the period now count, but the salary that pays them is still no pattern, so free to spend
has no payday and runs to the 1st of next month. It went down for everyone with two months of bank
data:

| Free to spend, two months of bank data | Before | B: fixed costs | C: fixed costs, salary and benefits | Same day, six months of bank data |
|---|---:|---:|---:|---:|
| Working, living with parents | €376.63 | −€5.07 | €316.50 | €88.01 |
| Student, renting a room | −€123.06 | −€295.86 | €172.34 | €572.19 |
| Married, a baby, own house | −€872.98 | −€2,390.92 | €94.06 | −€69.37 |
| Single, saving | −€1,003.13 | −€1,192.13 | €587.19 | €637.06 |

**C. Fixed costs going out, and salary and benefits coming in (chosen).** With the salary found, the
period ends on payday and only the bills before it count, as for someone with more history. The
values come close to what the same households show with six months of bank data, the nearest thing
to the right answer on the same day. The risk is an income predicted too high (a job with changing
hours); the 10% rule and the quiet stop keep it to the months where two payments really were alike.
Other income (a sale, a refund) still needs three.

**D. Leave it.** Bills and income stay out of the forecast for the first two months.

## As built

- `detectSeries(input, today, { twoAreEnough, confirmed })` in `apps/backend/src/recurring.ts`: two
  payments are enough when `twoAreEnough` (the payments are a fixed cost going out or a salary or
  benefit coming in, `TWO_ARE_ENOUGH_SQL`, never a transfer between own accounts), they are 26 to 34
  days apart (monthly, also across February, which on its own looks four-weekly), all go the same
  way, and their amounts are within a tenth. The next date is a month after the second, on its day.
- Such a pattern is `seenTwice` (`SEEN_TWICE_SQL`: monthly, fewer than three payments, not added or
  confirmed by the user). The forecast writes no `missed` item for it, so there is no
  *payment didn't come in* nudge. It ends without a word when its third payment is more than 5 days
  late, or when its payments no longer make a monthly rhythm (otherwise the stored prediction would
  stay). Confirmed by the user, it follows the ordinary rules.
- Shown as *seen twice so far* under Coming up, *seen twice, waiting for the third* under Recurring,
  *predicted from two payments so far* on *How free to spend is calculated*, and explained under
  *How sure* on the prediction.
- When a salary seen twice stops, the financial month can no longer follow it, and the existing
  *Your income pattern changed* nudge says so. That is not a missed payment, but it does tell.
- Tests: `apps/backend/test/core.test.ts` (the rule) and
  `apps/backend/test/integration/twopayments.test.ts` (through the API: patterns, Coming up, payday,
  a third that breaks the rhythm, a late third without a nudge next to a three-payment pattern that
  does get one).

## Screenshots

*Married, a baby, own house* with two months of bank data.

| Before | After |
|---|---|
| ![Home before](two-payment-patterns/before-home.png) | ![Home after](two-payment-patterns/after-home.png) |

| Recurring | The salary, seen twice |
|---|---|
| ![Recurring](two-payment-patterns/after-recurring.png) | ![Prediction](two-payment-patterns/after-prediction.png) |

| How free to spend is calculated | Phone |
|---|---|
| ![Explained](two-payment-patterns/after-explain.png) | ![Home on a phone](two-payment-patterns/after-home-mobile.png) |
