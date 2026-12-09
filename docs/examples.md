# Worked examples

Two complete examples built with the blocks and rule options of the
[configuration reference](configuration-reference.md). Sample figures are made up.

Building them exposed a few more gaps, listed at the [end](#gaps-found-while-building-these-examples)
and added to the specifications.

---

## Example 1 – Did spending rise or fall significantly per category?

**Question:** for one or more categories, was last period's spending significantly higher or
lower than what is usual for me?

"Significant" needs two tests together, otherwise small categories produce noise:

- a **relative** change of at least 25% compared with usual, **and**
- an **absolute** change of at least € 25.

"Usual" is the average of the six periods before the last one.

### Calculation A – *Spending change per category* (table)

```mermaid
flowchart LR
    T["Transactions<br/>spending"] --> C["Category filter<br/>categories = parameter<br/>incl. sub-categories"]
    C --> P1["Period<br/>previous month, whole"]
    C --> P2["Rolling window<br/>6 months before that"]
    P1 --> S1["Sum<br/>group by category level 2"]
    P2 --> S2["Average per month<br/>group by category level 2"]
    S1 --> D["Subtract<br/>last − usual"]
    S2 --> D
    S1 --> PC["Percentage change<br/>usual → last"]
    S2 --> PC
    D --> K["Keep rows where<br/>|difference| ≥ min amount<br/>and |change| ≥ min percentage"]
    PC --> K
    K --> R(["Result: table<br/>category · last · usual · difference · change"])
```

| Setting | Value |
|---|---|
| Parameters | `categories` (default: all spending categories) · `level` (default 2) · `min percentage` (default 25%) · `min amount` (default € 25) · `direction` (increase / decrease / both, default both) |
| Period unit | Month; can be switched to pay period |
| Result | Table with one row per category that changed significantly |
| Track history | Off |

Math blocks work row by row when both inputs are tables grouped the same way, so *Subtract* and
*Percentage change* give a value per category. A category that is new (no usual value) has no
percentage and is kept only if the absolute test passes.

Sample result for November:

| Category | Last period | Usual | Difference | Change |
|---|---|---|---|---|
| Leisure › Eating out | € 231.75 | € 141.20 | + € 90.55 | + 64% |
| Transport › Fuel | € 96.10 | € 148.30 | − € 52.20 | − 35% |
| Living › Groceries | € 498.40 | € 452.10 | + € 46.30 | + 10% → *not listed: below 25%* |
| Leisure › Books | € 18.00 | € 6.50 | + € 11.50 | + 177% → *not listed: below € 25* |

### Rule 1a – *Spending went up*

| Part | Setting |
|---|---|
| Kind | Spending |
| Trigger | Schedule: monthly, day 1 at 09:00 (for pay periods: 1 day after the main income) |
| Condition | **Calculation** *Spending change per category* (`direction = increase`) → number of rows **is more than** 0 |
| For each row | Bundle into one message, at most 3 rows, largest difference first |
| Message | "Last month you spent noticeably more on: {list: category, + difference (change)}." |
| Action | Open Insights, comparison view for last month |
| Delivery | Inbox and push, normal priority, expires after 7 days |
| Repeat limit | Once per period |

Rendered: *"Last month you spent noticeably more on: Eating out, + € 90.55 (+ 64%)."*

### Rule 1b – *Spending went down*

Same calculation with `direction = decrease`, kind *Positive*, low priority, inbox and digest
only, message: "Nice: last month you spent less on: {list: category, difference (change)}."

Rendered: *"Nice: last month you spent less on: Fuel, − € 52.20 (− 35%)."*

Both rules share one calculation; only a parameter differs.

### Variant – a single category, checked during the month

For one category it is simpler to use a number instead of a table, and to check while the month
is still running, like-for-like:

| Block chain | Result |
|---|---|
| Transactions → Category = *Eating out* → Period *this month, to date* → Sum | spent so far |
| Same → Shift *previous month, same number of days* → Sum | spent at the same point last month |
| Percentage change | change |

Rule: trigger *transaction received* in that category; condition *change* is more than 25% and
difference more than € 25; firing mode *only when it becomes true*; repeat limit once per period.

### Refinement – "significant" relative to my own variation

A category that naturally swings (fuel, clothing) will often cross a fixed 25%. A statistical
test avoids that: last period differs from the average by more than 1.5 times the usual spread.
This needs one extra aggregate function, **standard deviation**, which is added to the catalogue.

---

## Example 2 – Free to spend, built from blocks and tracked over time

**Question:** how much can I still spend this period, given my own spending pattern, the
payments and incomes that are expected – and how does that number move when something happens?

### Calculation B – *Free to spend*

```mermaid
flowchart LR
    BAL["Account balance<br/>all counted accounts"] --> ADD["Add"]
    INC["Upcoming items<br/>income · until period end"] --> SI["Sum"] --> ADD
    ADD --> SUB["Subtract"]
    FIX["Upcoming items<br/>spending · until period end"] --> SF["Sum"] --> SUB

    T["Transactions<br/>spending"] --> NR["Recurring filter<br/>only non-recurring"]
    NR --> RW["Rolling window<br/>6 periods, excl. current"]
    RW --> SM["Sum<br/>group by period"]
    SM --> MED["Summarise<br/>median"]
    MED --> PD["Divide<br/>by days in period"]
    PD --> MUL["Multiply<br/>by days remaining"]
    MUL --> SUB

    GOAL["Reserved for goals"] --> SUB
    BUF["Parameter<br/>safety buffer"] --> SUB
    SUB --> R(["Result: amount"])
```

| Term | How it is derived | Sample |
|---|---|---|
| Balance | Current balance of the accounts that count for free to spend | € 1,842.15 |
| + Expected income | Recurring incomes still expected before the period ends | + € 120.00 |
| − Expected payments | Recurring payments still expected before the period ends; a range's expected value is used | − € 593.75 |
| − Expected day-to-day spending | **The spending pattern**: non-recurring spending per period over the last six periods, the median of those (robust against one expensive month), per day, times the days remaining | € 38.50 × 16 days = − € 616.00 |
| − Reserved for goals | Reservations for goals and yearly costs | − € 150.00 |
| − Safety buffer | Parameter | − € 100.00 |
| **= Free to spend** | | **€ 502.40** |

A second calculation, *Free to spend per day*, is *Free to spend* ÷ *days remaining* = **€ 31.40**.

| Setting | Value |
|---|---|
| Parameters | `safety buffer` (default € 100) · `pattern periods` (default 6) · `essentials only` (default off: when on, only essential categories are subtracted as expected day-to-day spending) |
| Period | Main income to main income |
| Track history | **On**, with cause |
| Pin to Home | On |

This calculation is delivered as the system template `sys.free_to_spend`, and it *is* the
definition behind the Free to spend number in the apps. A user who wants a different definition
duplicates it, adjusts it, and pins their own version instead.

### Tracking how it evolves

With *Track history* on, every change of the result is stored with its previous value, new value
and **cause**. That gives a timeline, a trend chart, and a history that other calculations and
rules can use ("change since yesterday", "lowest value this period").

![Free to spend history](mockups/calculation-history.png)

How each kind of event moves the number:

| Event | Effect on free to spend | Why |
|---|---|---|
| **Payment made – expected, as predicted** | No change | It was already reserved; balance and reservation drop together |
| **Payment made – expected, different amount** | Changes by the difference | Energy collected € 134.00 where € 128.00 was expected: − € 6.00 |
| **Payment made – day-to-day** | Drops by the amount | Balance drops; the expectation for the remaining days stays |
| **A day passes** | Rises by one day of expected spending | One day fewer to cover: + € 38.50 |
| **New pattern detected** (recurring payment) | Drops by its next occurrence in this period | A new subscription of € 13.99 due on the 21st |
| **Pattern changed** (price increase) | Changes by the difference for occurrences in this period | |
| **Pattern ended or rejected by the user** | Rises by the released reservation | |
| **Expected payment does not occur** | No change during the grace period (default 3 days); then rises by the released amount, and the item is marked *missed* | The money may still be collected; releasing it immediately would be unsafe |
| **Expected income does not occur** | No change during the grace period; then drops by the amount | Counted-on money that did not arrive |
| **Income received** | No change if as expected; otherwise the difference | |
| **Spending pattern shifts** | Small change at the start of each period | The median is recalculated when a period closes, not during it, so the number does not drift every day |
| **Goal or buffer changed by the user** | Changes by that amount | |

### Rules on top of it

| # | Rule | Trigger | Condition | Mode | Message |
|---|---|---|---|---|---|
| 2a | **Free to spend is getting low** | Calculation result changed: *Free to spend per day* | value **is less than** € 15 | Becomes true | "You have {value} per day left until {next income date}." |
| 2b | **New recurring payment** | Recurring payment detected | amount in this period **is more than** € 0 | Every time, once per series | "We noticed a new recurring payment: {merchant}, {amount} {cadence}. Free to spend is now {Free to spend}." – action: *Is this right? Confirm / Not recurring* |
| 2c | **Expected payment did not occur** | Expected item missed (after the grace period), direction spending | – | Every time, once per item | "{merchant} did not collect the {amount} we expected on {date}. We've released it: free to spend is now {Free to spend}." – action: *Still coming / Cancelled* |
| 2d | **Expected income did not arrive** | Expected item missed, direction income | – | Every time, once per item · high priority | "Your {merchant} income of {amount} hasn't arrived. Free to spend is now {Free to spend}." |
| 2e | **Large unplanned payment** | Transaction received, spending, non-recurring | event amount **is more than** 20% of *Free to spend* (previous value) **and** more than € 50 | Every time | "{merchant}: {amount}. That is {percentage} of what was free to spend; {Free to spend} is left." |
| 2f | **Going negative ahead** | Calculation result changed: *Free to spend* | value **is less than** € 0 | Becomes true · high priority | "At your usual pace you'd be {absolute value} short before {next income date}." |

Rules 2a and 2f use the firing mode *becomes true*, so they fire when the line is crossed and not
on every following payment. Rule 2e uses the *previous value* of the calculation, which the
"result changed" history makes available.

---

## Example 3 – Savings goals: milestones and a pace that is too low

*"Tell me when I pass 25, 50, 75 and 100% of a goal, and warn me when I am saving too slowly to make it."*

**The goal.** Goals → *New goal*: name *New laptop*, category *Shopping › Electronics* (optional), target
€1,400, start date 11 August, target date 8 May, saved so far €310.

**Calculation – *Savings pace*** (percentage). One block: *Goal pace* (group *Your goals*), goal left on
*All goals / the nudged goal*. It gives what is saved as a percentage of where a steady saver would be
today. On the Calculations screen it shows the pace of all goals together; inside a goal nudge it is
the pace of the goal the nudge is about.

**Rule – *Savings milestone reached***
- When: *A savings goal reaches a milestone (25, 50, 75 or 100%)*
- If: no condition
- Then: "{{goal}}: {{milestone}} saved 🎉" / "That's {{balance}} of your {{target}} target. Keep it up!"
- How often: every time (no quiet period)

**Rule – *Savings pace too low***
- When: *Every day, for each savings goal*
- If: *Savings pace* is less than 90 %
- Then: "{{goal}} is falling behind 🐢" / "You're at {{value}} of where you should be by now. Setting
  aside {{needed_per_month}} a month gets you to {{target}} by {{target_date}}."
- How often: only when it becomes true, then quiet for 14 days

Both rules and the calculation are created for you with your first goal; the JSON is in
[api.md](api.md#savings-goals). Other blocks for goals: saved, target, still to save, progress, should be
saved by now, needed per month and days to the target date.

## Gaps found while building these examples

| # | Gap | Resolution |
|---|---|---|
| 1 | Math on two tables | Math blocks work row by row on tables with the same grouping |
| 2 | No way to drop rows from a table | New block **Keep rows where** (condition per row); *Summarise* gets **count** |
| 3 | A table held one value per row, but the message needs several (last, usual, change) | Tables can carry several named columns; **Combine columns** block |
| 4 | No statistical spread | Aggregate function **standard deviation** |
| 5 | A rule could not act per row of a table | Rule option **For each row**: one nudge per row, or bundled into one message as a list, with a maximum |
| 6 | Reservations for goals were not available as data | New data block **Reserved for goals** |
| 7 | A calculation only had a current value | Option **Track history** with cause; new data block **History of a calculation**; trend on tiles |
| 8 | "Result changed" did not expose the previous value or the cause | The event carries previous value, new value and cause; all three can be used in conditions and messages |
| 9 | Missed expected items had no defined timing | **Grace period** setting (default 3 days) before an expected item counts as missed |
| 10 | Free to spend was defined in code | It becomes the system calculation `sys.free_to_spend`, so it is transparent and can be copied and adjusted |
