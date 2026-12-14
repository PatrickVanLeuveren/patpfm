# Try a calculation on someone else

The calculation editor worked a calculation out on the data of whoever was building it. A
calculation, or the rule built on it, is meant for every user, also someone who connected their
bank three weeks ago or has no regular income. With your own two years of data you never saw what
those users would get: *No value* with a reason, a guard that is not met, or a number that looks
odd.

## Options

**A. An example person, made up for each try (chosen).** Above the result, choose an example person
(the seven households of the example data) instead of your own data, and how much bank data they
have: two years, six months, two months, three weeks or none yet. For each try the backend makes
that person up inside a transaction: the example data cut to that start, loaded and worked out
like a real user (patterns, outlook, free to spend). It evaluates the graph for them and rolls
everything back. Every block, the result and the guard read them as they would read someone in
that situation, also blocks that will be added later. It takes 0.7 to 2 seconds a try, so the
editor sends one at a time and shows that it is busy.

**B. Your own data, as if it started later.** Pretend your bank data starts three weeks ago.
This is quick, but only the checks on how far the data goes back would follow. Patterns, the
outlook, budgets and bills come from all of your history, because they are worked out beforehand.
A block like *Fixed costs per month* would still know your rent after "three weeks", which no new
user would. The picture would be partly new and partly old, and misleading.

**C. "What if" per block.** Give a block in the preview a value of your choosing, or no value. Any
case can be set up and it is instant, but you type the numbers yourself. You do not see how the
real blocks behave with little data, which is what was asked. It may still be useful next to A,
for edge cases no example person has, such as a negative balance.

**D. Other users' data.** It is real, but their data belongs to them. Not an option.

**Choice: A.** It shows the real behaviour for a realistic situation without touching anyone's
data, and it stays right when blocks are added. The time a try takes is acceptable for a tool used
while building a calculation.

## As built

- `POST /api/calculations/preview` takes `example: { person, data }`
  ([API](../api.md#trying-a-calculation-on-an-example-person)).
  - `onExample` in `apps/backend/src/examples.ts` makes the person in a transaction of its own,
    behind a savepoint, and rolls back to it afterwards: nothing is committed.
  - It is worked out as after a change, not as a new day, so the once-a-day work that only sends
    nudges or asks the bank is left out.
  - One try at a time per user (429 otherwise).
- `loadPrototype` takes a start day, or `'none'` for no accounts and no bank data. Calculation
  blocks use the calculations of the user who tries (`calculationsOf` in the resolver's context).
- `GET /api/prototypes` is now in the API contract, so the web app reads the persons with their
  type.
- In the editor:
  - the choice sits in the result card: *Result for*, the person, and how much bank data they have;
  - the card and the canvas get a dashed edge while an example person is shown, and the card says
    *Made up for this try: your own data is not used*;
  - *What it needs* says *Not for the example person: …* or *The example person has what it needs*.

## What it showed straight away

With *Working, living with parents*, **Usual spending per day** gives €38.58 with two years of
bank data, €56.02 with two months and €8.92 with three weeks:

- With two months no patterns are found yet, so rent and other fixed costs count as day-to-day.
- With three weeks the few days of the first month are counted as a whole month, which makes it
  far too low.

Free to spend uses the same number. The partial first month is now left out
([fix](usual-spending-first-month.md)); fixed costs before patterns are found are still open.

## Screenshots

| Your own data | Example person, two years of bank data |
|---|---|
| ![](try-calculation-on-examples/own-data.png) | ![](try-calculation-on-examples/example-two-years.png) |

| Two months of bank data: the guard is not met | No bank data yet |
|---|---|
| ![](try-calculation-on-examples/example-two-months.png) | ![](try-calculation-on-examples/example-no-data.png) |
