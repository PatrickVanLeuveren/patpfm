# Configuration reference: calculations and nudge rules

Which options the editors must offer, how saved calculations are reused, and how nudge rules
refer to them. This document is the detailed companion of sections 11 and 12 of the
[functional specification](functional-spec.md); screens are in [mockups](mockups/README.md).

Reviewing the earlier specification against these questions surfaced a number of gaps. They are
marked **(new)** below and added to the functional specification as CC-18 to CC-27 and NR-16 to
NR-21.

## Part 1 – Creating a calculation

### 1.1 Options of the calculation itself

| Option | Values | Notes |
|---|---|---|
| Name | text | Shown in the palette, on tiles and in rule pickers |
| Description | text | Shown as tooltip in the palette |
| Result block | one block | Its type is the type of the calculation |
| Result type | amount, number, percentage, yes/no, date, series, table | Derived, not chosen |
| Parameters **(new: detail)** | name, type, default, optional min/max | Values a user can change without editing the graph, e.g. *months = 12*, *category = Eating out* |
| Display **(new)** | unit, decimals, label for the value, "higher is better / worse / neutral" | Drives formatting and the colour of changes on tiles |
| Show as | number, trend, breakdown | Trend and breakdown need a series or table inside the calculation |
| Pin to Home | on / off | Makes the calculation "eager" |
| Folder / tags **(new)** | text | To keep a long list manageable |
| Status | draft, active | Only an active version can be pinned or used in rules |

### 1.2 Defaults that apply to every calculation **(new)**

These must be explicit, because they change the numbers. Each can be overridden on the
*Transactions* block.

| Topic | Default | Override |
|---|---|---|
| Internal transfers between own accounts | Excluded | Include |
| Pending transactions | Included | Booked only |
| Accounts | Those with *Insights* switched on | Pick accounts |
| Sign | Spending is shown as a positive amount when the block is set to *Spending*; *All* keeps the sign | – |
| Split transactions | Counted per split line in its own category | – |
| Currency | Converted to the user's base currency | Keep per currency (gives a table) |

### 1.3 Blocks and their options

**Data blocks** (start of a chain)

| Block | Options | Gives |
|---|---|---|
| Transactions | direction: spending / income / all; the overrides of 1.2 | transactions |
| Account balance | account(s) or "all counted accounts"; now / at a date | amount |
| Recurring payments | direction; type (subscription, utility, …); status; cadence; normalise to per month / per year | series list → use with Sum, Count |
| Upcoming items | direction; until: next income / period end / N days; certainty at least … | item list → use with Sum, Count, Lowest balance |
| Free to spend | total / per day; before or after expected essentials | amount |
| Projected balance **(new)** | lowest before next income / at a date | amount |
| Period facts **(new)** | days in period, days elapsed, days remaining, days until next income | number |
| Saved calculation | which calculation; parameter values; see Part 2 | the type of that calculation |
| Triggering event | field of the event (amount, category, merchant, account …) | only inside a nudge-rule condition |

**Filter blocks** (transactions in → transactions out)

| Block | Options |
|---|---|
| Category | one or more categories at any level; include sub-categories (default on); exclude instead of include |
| Merchant | one or more merchants; include brands of a parent; exclude |
| Account | one or more accounts; or by account type |
| Amount | more than / less than / between; on absolute value or signed |
| Tag | has any of / has all of / has none of |
| Text | description or counterparty contains / does not contain |
| Recurring **(new)** | only recurring / only non-recurring; a specific series |
| Category attributes **(new)** | essential / discretionary; fixed / variable |

**Time blocks** (transactions in → transactions out)

| Block | Options |
|---|---|
| Period | this / previous; unit: week, month, pay period, quarter, year; **(new)** whole period or "to date" |
| Rolling window | last N days / weeks / months; **(new)** include or exclude the current, unfinished period |
| Fixed range | from – to |
| Shift | back by N periods, or "same period last year"; **(new)** like-for-like: compare the same number of days |

"To date" and like-for-like matter: comparing nine days of December with a full November gives a
misleading result, and the editor should make the fair comparison the easy one.

**Aggregate blocks** (transactions in → value out)

| Option | Values |
|---|---|
| Function | sum, count, average, minimum, maximum, median; **(new)** count of distinct merchants, count of distinct days, first date, last date |
| Average of what **(new)** | per transaction, per day, per week, per month |
| Group by | nothing (one value) · period (gives a series) · category level 1–4 · merchant · account (give a table) |
| Limit **(new)** | top N / bottom N groups, rest as "other" |

**Series and table blocks (new)** – needed to get from a trend or breakdown back to one value

| Block | Options | Gives |
|---|---|---|
| Pick | latest, previous, first, highest, lowest, a named group | value |
| Summarise | sum, average, median, minimum, maximum over the points | value |
| Change | versus previous point: difference or percentage | series |
| Moving average | over N points | series |
| Share of total | each group as a percentage of the total | table |

**Math blocks** (values in → value out)

| Block | Options |
|---|---|
| Add, Subtract, Multiply, Divide | two or more inputs; an input can be a constant or parameter |
| Percentage of | part, whole |
| Percentage change | from, to |
| Round | decimals, or to nearest 5 / 10 / 100; up, down, nearest |
| Absolute value, Minimum of, Maximum of | – |
| Days between **(new)** | two dates |

**Logic blocks**

| Block | Options | Gives |
|---|---|---|
| Compare | more than, at least, less than, at most, equal, not equal, between | yes/no |
| And, Or, Not | two or more inputs | yes/no |
| If | condition, value if yes, value if no | value |
| Has value **(new)** | – | yes/no |
| Otherwise **(new)** | value, fallback value | value |

**Value blocks**: constant (amount, number, percentage, date), parameter.

### 1.4 Rules the editor enforces

| Rule | Behaviour |
|---|---|
| Types must match | A connection can only be made between compatible types; incompatible inputs are greyed out while dragging |
| Amounts and numbers | amount ± amount = amount; amount × number = amount; amount ÷ amount = number (shown as ratio or percentage); amount + number is refused |
| No loops | Also through saved calculations (see Part 2) |
| Every input connected | Otherwise the block shows what is missing |
| One result block | Exactly one |
| Size limits | 100 blocks, 3 levels of nested saved calculations |

### 1.5 When there is no value **(new)**

| Situation | Result |
|---|---|
| Sum or count over no transactions | 0 |
| Average, median, minimum, maximum over no transactions | *no value* |
| Division by zero | *no value* |
| Any math with *no value* | *no value*, unless an *Otherwise* block supplies a fallback |
| Compare with *no value* | *no* |
| History shorter than the period (e.g. 12-month average after 3 months) | *no value*, with the reason (*Only 3 of 12 months of bank data*), when the bank data covers less than nine tenths of the period; *Usual spending per day* needs one full month and uses the months there are |
| A calculation's guard is not met (*What it needs*: at least N full months of bank data, a regular income) | Its result and named outputs have *no value* with the reason, or its widgets show a sentence, or another calculation's outcome is used: the designer chooses |
| Tile showing *no value* | Shows "No value" with the reason |

## Part 2 – Reusing saved calculations in the palette

### 2.1 How they appear

The palette has, next to the fixed block groups, a group **Saved calculations** with two tabs:

| Tab | Contents |
|---|---|
| **Mine** | The user's own active calculations |
| **Templates** | System calculations published by administrators |

Each entry shows its name, a badge with its result type (€, %, #, yes/no, trend, table) and, on
hover, the description and current value. The list is searchable together with the blocks, and
can be filtered by result type and folder. While a connection is being dragged, only entries
whose type fits the target input stay enabled.

### 2.2 Using one

Dragging an entry onto the canvas creates a **Saved calculation** block:

| Aspect | Behaviour |
|---|---|
| Output | The type of the referenced calculation; behaves like any other block of that type |
| Inputs | None; it brings its own data |
| Parameters | The referenced calculation's parameters appear as settings of the block. Each can be left at its default, set to a fixed value, or connected to a parameter of the calculation being built |
| Preview | Shows the current value |
| Open | Double-click opens the referenced calculation in a new tab |
| Copy instead of refer | "Insert as blocks" pastes a copy of its graph, for when the user wants to change it without affecting the original |

Templates are read-only: they can be used as a block as they are, or duplicated into *Mine* and
edited there.

### 2.3 What a reference means

| Question | Answer |
|---|---|
| Which version is used? | The **active** version of the referenced calculation. Improving a calculation improves everything that uses it |
| What if the referenced calculation changes type or loses a parameter? | That change cannot be activated while it is in use; the editor lists what uses it and offers "save as new calculation" |
| Can it be deleted? | Not while it is in use by another calculation or by a rule; it can be archived, which hides it from the palette but keeps it working |
| Loops? | The palette disables any calculation that (directly or indirectly) uses the one being edited |
| Who can refer to what? | A user: their own calculations and templates. A system calculation: only other system calculations |
| Where is it used? | Every calculation has a **Used by** list: other calculations, nudge rules, tiles |
| Cost | A referenced calculation is evaluated once and its cached result reused, however often it is referred to |

## Part 3 – Configuring a nudge rule

### 3.1 What a rule needs

| Part | Options | Required |
|---|---|---|
| **Identity** | name; description; kind **(new)**: heads-up, change, unusual, spending, opportunity, positive – the kinds a user can switch on or off | yes |
| **Scope** | personal, or system with audience: everyone / a segment (consent given, account type, user attribute, or "users for whom calculation X is yes") | yes |
| **Validity (new)** | optional start and end date | no |
| **Trigger** | event or schedule, see 3.2 | yes |
| **Condition** | see 3.3; may be empty for a schedule ("always") | no |
| **Firing mode (new)** | every time the condition is true / only when it *becomes* true | yes |
| **Message** | per language: title, text, placeholders; see 3.4 | yes |
| **Action** | none; open a screen (insight, transaction, recurring series, calculation); confirm or reject a recurring series; propose a reservation or transfer | no |
| **Delivery** | channel: push, inbox, digest; priority; expiry | yes |
| **Repeat limit** | minimum time before firing again, per user or per subject (e.g. per merchant, per recurring series) | yes |
| **Test** | run against history, see what would have fired | before activation |
| **Status** | draft, testing, active, paused, archived; versioned | – |

**Firing mode** deserves attention. "Balance below € 100" checked on every transaction would
fire on each payment while the balance stays low. *Only when it becomes true* fires once when the
line is crossed and again only after the condition has been false in between. The repeat limit
alone does not give this behaviour.

### 3.2 Trigger options

| Type | Options |
|---|---|
| **Event** | Which event: transaction received · category changed · balance changed · recurring payment detected / changed / missed / ended · expected item changed · free-to-spend changed · **calculation result changed** · goal reached · history load completed |
| | Quick filter on the event: direction, amount range, category (with sub-categories), merchant, account – so the rule is only considered for relevant events |
| **Schedule** | Daily, weekly (weekday), monthly (day, or first/last working day), at a time in the user's time zone |
| | Relative: N days before or after the next income; N days before an expected payment (optionally only above an amount); N days before the end of the period |

For *calculation result changed*: pick the calculation and optionally a minimum change (absolute
or percentage) so tiny movements do not trigger evaluation.

### 3.3 Condition and how it refers to calculations

A condition is a list of comparisons joined by *and* / *or*, with optional groups. Each
comparison is *left value – operator – right value*. Wherever a value is expected, the same
picker opens:

| Source in the picker | Examples |
|---|---|
| **Event** | amount, category, merchant, account of the triggering transaction; old and new amount of a changed recurring payment |
| **Core data** | balance of an account, free to spend (total / per day), projected lowest balance, next income date, sum of upcoming payments, days until next income |
| **Calculation** | any of the user's active calculations and templates (personal rule) or system calculations (system rule) |
| **Fixed value** | an amount, number, percentage or date |

Referring to a calculation in a condition:

| Aspect | Behaviour |
|---|---|
| Picking | Search by name; the list is filtered to types that fit the other side of the comparison |
| Parameters | The calculation's parameters can be set per use. A parameter can be bound to the event, e.g. a calculation *Spent at merchant this month (merchant)* with *merchant = merchant of the triggering transaction* |
| Yes/no calculations | Can be used directly as a complete condition line: "*Eating out above usual* is yes" |
| Series and tables | Not directly comparable; the picker asks which point (latest, previous, a named group) |
| Limited history / no value | Can be tested ("has a value", "has full history"); without that, a comparison with *no value* is *no* |
| More than a list | "Open in visual editor" shows the condition as a block graph with the full palette of Part 1, including all saved calculations |
| Current values | Each line shows the value right now, so the author sees whether the rule would fire at this moment |

### 3.4 Message and how it refers to calculations

| Aspect | Behaviour |
|---|---|
| Placeholders | Inserted from the same picker: event fields, core data, calculations, and a small inline difference or percentage between two of them |
| Calculations not in the condition | Allowed; a calculation can be used only to show a value in the text |
| Formatting | By type and the user's language: amounts with currency, percentages, dates; optional "rounded" and "absolute" |
| Missing value **(new)** | Per placeholder: a fallback text, or "do not send when missing" |
| Languages | Every supported language must be filled before activation; preview per language with real values |
| Lists **(new)** | A table calculation can be rendered as a short list ("top 3 merchants") |

### 3.5 What a reference means for a rule

| Question | Answer |
|---|---|
| Which version of the calculation? | The active version, as in Part 2 |
| Effect on the calculation | It becomes eager for every user the rule applies to: kept up to date as transactions arrive, so the rule evaluates instantly |
| Protection | A calculation used by an active rule cannot be deleted or changed in type; its **Used by** list shows the rule |
| System rules | May only refer to system calculations, so the rule means the same for every user |
| Personal rules | May refer to the user's own calculations and to templates |
| Activation check | A rule cannot be activated when a referenced calculation is still a draft, archived or invalid |
| Explanation to the user | "Why do I see this?" lists each referenced calculation with the value it had when the rule fired |

### 3.6 Worked example

*Tell me once when eating out this month goes above my usual, and I'm tight on money.*

| Part | Setting |
|---|---|
| Trigger | Event: transaction received; quick filter: spending, category under *Leisure › Eating out* |
| Condition | **Calculation** *Eating out this month* is more than **Calculation** *Eating out, 12-month average* **and** **Core data** *Free to spend per day* is less than **Fixed** € 25 |
| Firing mode | Only when it becomes true |
| Message | "You've spent {Eating out this month} on eating out this month, {Eating out this month − Eating out, 12-month average} more than usual." |
| Action | Open Insights › Eating out |
| Delivery | Push and inbox, normal priority, expires after 3 days |
| Repeat limit | 14 days per user |

## Part 4 – Additions from the worked examples

Building the two [worked examples](examples.md) added the following options.

| Where | Option |
|---|---|
| Calculation | **Track history**: store every change of the result with previous value, new value and cause; shows a trend and a "what changed" timeline |
| Data blocks | **Reserved for goals** (amount) · **History of a calculation** (series; e.g. value yesterday, lowest this period) |
| Aggregate | Function **standard deviation** |
| Tables | May carry several named columns · **Combine columns** · **Keep rows where** (condition per row) · *Summarise* gets **count** (number of rows) |
| Math | Works row by row on two tables that are grouped the same way |
| Outlook settings | **Grace period** (default 3 days) before an expected payment or income counts as missed |
| Rule trigger | *Calculation result changed* exposes **previous value**, **new value** and **cause** as event fields |
| Rule | **For each row** of a table calculation: one nudge per row, or one message with the rows as a list, with a maximum and a sort order |
