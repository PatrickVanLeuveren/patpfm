# Usual spending per day: the month the bank data starts in

Trying a calculation on an example person ([design](try-calculation-on-examples.md)) showed that
**Usual spending per day** counted the month the bank data starts in as a whole month. Someone
whose data starts on 24 November had seven days of spending in November, divided by 30 days. That
made a typical day look far cheaper (€8.92 instead of about €38), and free to spend used that
number. The app promised *No value* until there is a full month of bank data, but the first part
of a month got through.

## Options

**A. Leave out a month the bank data covers less than nine tenths of (chosen).** This is the same
rule as for the periods of the other blocks. A month that starts a day or two late still counts,
divided by the days it covers. Until there is such a month the block has no value, with the
reason, and free to spend counts €0 for everyday spending, as the app already says.

**B. Count the first month by its own days.** Seven days of spending divided by seven days gives
a realistic number sooner. A few days are a noisy sample, though, and this goes against what the
app promised users when blocks became honest about too little data.

**Choice: A.** It keeps one rule for every block and keeps the promise made to users.

## As built

- `dayToDayMonths` in `apps/backend/src/forecast.ts` reads where the bank data of the accounts in
  free to spend starts. A month counts when that data covers at least nine tenths of it:
  - `days` is the days it covers;
  - the month the data starts in is `partial` and left out when it starts later than that.
- The block says *Needs a full month of bank data; it starts on …* when only part of a month is
  there.
- *How free to spend is calculated* marks such a month: *only part of this month is in your bank
  data*.

With *Working, living with parents* and three weeks of bank data the block now gives no value. With
two months it uses November only.

## Still open

With fewer than three months of data, no patterns are found yet, so rent, insurance and loans count
as everyday spending. With two months of data that gives €53 a day instead of about €38 for
*Working, living with parents*, and €170 instead of €62 for *Married, a baby, own house*, because
of the mortgage. That is a separate choice, not part of this fix.

Since done: [fixed costs before they are a pattern](fixed-costs-before-patterns.md).

## Screenshots

| How free to spend is calculated | On a phone |
|---|---|
| ![](usual-spending-first-month/explain-desktop.png) | ![](usual-spending-first-month/explain-mobile.png) |
