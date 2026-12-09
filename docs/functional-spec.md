# Functional specification

What the system must do, written as numbered requirements. How it is built is in
[technical-spec.md](technical-spec.md); the overall design is in [architecture.md](architecture.md).

Priorities: **M** = must have for the first usable release, **S** = should have, **C** = could have (later).

## 1. Scope

A Personal Finance Management solution consisting of an iPhone app, a web app and a backend that:

- receives financial transactions (Kafka stream, batch load, file import, manual entry);
- categorises them – itself, or by accepting a category delivered on a Kafka stream – and
  resolves the merchant;
- detects recurring payments and incomes;
- gives insight in spending, an outlook on upcoming cash flows and a free-to-spend amount;
- lets users define their own financial calculations in a visual editor;
- sends nudges according to configurable rules that are fired by events or on a schedule.

Out of scope for now: initiating payments, investment portfolios, shared household finances,
tax filing.

## 2. Actors

| Actor | Description |
|---|---|
| **User** | The person whose finances are managed. Uses the iPhone app and the web app. |
| **Administrator** | Operates the solution: manages users, the category taxonomy, system calculations and system nudge rules. Uses the admin section of the web app. |
| **Transaction producer** | External system that publishes transaction records on Kafka. |
| **Category producer** | External system that publishes a category per transaction on Kafka. |
| **Scheduler** | Internal clock that fires scheduled rules and jobs. |

## 3. User management

| ID | Requirement | Prio |
|---|---|---|
| UM-1 | A user can register and sign in with Sign in with Apple or a passkey. | M |
| UM-2 | A user has a profile: display name, language, time zone, base currency, notification preferences. | M |
| UM-3 | A user can view and end their active sessions and registered devices. | S |
| UM-4 | A user can export all of their data in a machine-readable format. | M |
| UM-5 | A user can delete their account; all personal data is removed within the documented retention period. | M |
| UM-6 | A user gives and can withdraw consent per data source and per processing purpose; consent is recorded with a timestamp. | M |
| UM-7 | An administrator can list, search, suspend, reactivate and delete users. | M |
| UM-8 | An administrator can be provisioned a user in bulk or through an API, with an external customer reference, so that a user can exist before first sign-in. | S |
| UM-9 | Roles are `user` and `administrator`. Administrators cannot see a user's transactions unless the user grants support access, which is time-limited and logged. | M |
| UM-10 | All administrative actions are written to an audit log. | M |

## 4. Account management

| ID | Requirement | Prio |
|---|---|---|
| AM-1 | A user can have multiple accounts. An account has a type (current, savings, credit card, cash, other), currency, display name and an external account reference (e.g. IBAN) used to match incoming records. | M |
| AM-2 | Accounts can be created by the user, by an administrator, through the API, or automatically on first sign-in from a provisioning source. | M |
| AM-3 | A user can rename an account, give it a colour/icon, and archive or reactivate it. Archiving keeps history but stops the account from counting in outlook and free-to-spend. | M |
| AM-4 | Per account the user can set whether it counts for spending insight, for free-to-spend, and for nudges. | M |
| AM-5 | A user can mark accounts as their own so that transfers between them are recognised as internal. | M |
| AM-6 | Each account shows its current balance, the date of the last received transaction and the status of its data feed. | M |
| AM-7 | A user can delete an account including all its transactions. | S |
| AM-8 | Transactions that arrive for an account that is not known are held for a configurable period and processed as soon as the account is registered. | M |

## 5. Receiving transactions

| ID | Requirement | Prio |
|---|---|---|
| TX-1 | The system consumes transaction records from a Kafka topic and processes each record exactly once from the user's point of view, even if a record is delivered more than once. | M |
| TX-2 | A transaction record can be a new transaction, an update of an earlier one (e.g. pending becomes booked) or a reversal. | M |
| TX-3 | A received transaction is visible in the apps, enriched, within a few seconds (see targets in the technical spec). | M |
| TX-4 | Records that cannot be processed are set aside with the reason, without blocking the stream, and can be inspected and replayed by an administrator. | M |
| TX-5 | Transactions can also be added by file import (CSV, CAMT.053, MT940) and by manual entry. | S |
| TX-6 | The original record is retained unchanged next to the normalised transaction. | M |

## 6. Batch loading for onboarding

| ID | Requirement | Prio |
|---|---|---|
| BL-1 | When a user is onboarded, two years of transaction history can be loaded in one batch, per account or for all accounts at once. | M |
| BL-2 | A batch can be delivered through a dedicated Kafka backfill topic, a bulk API, or a file upload. | M |
| BL-3 | The user sees progress during the load and can already use the app; the app states clearly that history is still loading. | M |
| BL-4 | After the load, categories, merchants, recurring series, insights, outlook and custom calculations reflect the full history. | M |
| BL-5 | Historical transactions never fire event-based nudges. After the load the user receives at most one onboarding summary. | M |
| BL-6 | A batch can be re-run safely: transactions that already exist are not duplicated. | M |
| BL-7 | Live transactions that arrive during the load are processed normally and are not delayed by it. | M |

## 7. Categorisation and merchants

| ID | Requirement | Prio |
|---|---|---|
| CA-1 | Every transaction gets exactly one category, or is split over several categories with amounts that add up to the total. | M |
| CA-2 | Categories form a tree of multiple levels (up to four, e.g. *Living › Housing › Energy › Electricity*). The system taxonomy is managed by administrators; users can add their own sub-categories below it. | M |
| CA-3 | The system categorises a transaction itself when no category is supplied. | M |
| CA-4 | The system consumes a Kafka stream that delivers a category per transaction and applies it to the matching transaction. | M |
| CA-5 | A category from the stream may arrive before, with or after the transaction; in all cases the transaction ends up with that category. | M |
| CA-6 | Categories on the stream may use an external code list; an administrator maintains the mapping to the system taxonomy. Unmapped codes are reported. | M |
| CA-7 | Precedence is: the user's own correction, then the user's rules, then the category from the stream, then the system's own categorisation. Whether the stream ranks above or below the system's own categorisation is configurable. | M |
| CA-8 | A user can change the category of a transaction, optionally for all past and future transactions of the same merchant, and can define rules. | M |
| CA-9 | Each transaction shows where its category came from (you, your rule, external, automatic) . | S |
| CA-10 | Each transaction is linked to a merchant with a clean name, logo, website and type of business where it can be determined. | M |
| CA-11 | A user can correct the merchant of a transaction and merge two merchants in their own view. | S |
| CA-12 | A category change, from any source, is reflected in insights, calculations and outlook within seconds. | M |

## 8. Recurring payments

| ID | Requirement | Prio |
|---|---|---|
| RC-1 | The system detects recurring payments and incomes with their cadence, expected amount and next expected date. | M |
| RC-2 | A user can confirm, reject, edit, pause and manually add a recurring series. | M |
| RC-3 | The system detects a changed amount, a missed occurrence, a new series and an ended series, and makes these available as events for nudges. | M |

## 9. Spending insights

| ID | Requirement | Prio |
|---|---|---|
| IN-1 | A user can see spending and income totals per category at every level of the tree, with drill-down from a level to the level below and finally to transactions. | M |
| IN-2 | A user can see totals per merchant, and per merchant within a category. | M |
| IN-3 | Totals are available per day, week, month, pay period, quarter and year, for any range within the available history. | M |
| IN-4 | Totals can be filtered by account, direction (income/spending) and tag. | M |
| IN-5 | A user can compare a period with the previous period, with their own average, and with the same period a year earlier. | M |
| IN-6 | Insight screens respond without noticeable delay, including on a two-year range (see targets). | M |
| IN-7 | Internal transfers are excluded from income and spending totals. | M |
| IN-8 | A user can see fixed versus variable and essential versus discretionary spending. | S |

## 10. Outlook and free to spend

| ID | Requirement | Prio |
|---|---|---|
| OL-1 | A user can see the expected payments and incomes for the coming period with date and expected amount (or range). | M |
| OL-2 | A user can see the projected balance per day and the lowest point before the next income. | M |
| OL-3 | A user can see a free-to-spend amount, in total and per day, and how it is built up. | M |
| OL-4 | A user can configure the safety buffer, the accounts that count and reservations for goals. | S |
| OL-5 | An expected payment or income that does not occur is marked as missed after a configurable grace period (default 3 days); the user can answer "still coming" or "cancelled". | M |

## 11. Custom calculations

The special capability: users express their own financial calculations by composing building
blocks visually, without writing code.

| ID | Requirement | Prio |
|---|---|---|
| CC-1 | A user can create a calculation in a visual editor by placing blocks on a canvas and connecting them. | M |
| CC-2 | **Data blocks** provide: transactions, account balances, recurring series, upcoming (forecast) items, free-to-spend, and the result of another calculation. | M |
| CC-3 | **Filter blocks** narrow transactions by category (any level, including everything below it), merchant, account, direction, amount range, tag and text. | M |
| CC-4 | **Time blocks** select a period: this/previous month, pay period, quarter, year, a rolling number of days or months, year to date, or a fixed range – and can shift it (e.g. "same period last year"). | M |
| CC-5 | **Aggregation blocks**: sum, count, average, minimum, maximum, median; optionally grouped by period, category level, merchant or account. | M |
| CC-6 | **Math and logic blocks**: add, subtract, multiply, divide, percentage, round, absolute value, compare, and/or/not, if-then-else, constants and named parameters. | M |
| CC-7 | A calculation produces one result that is an amount, a number, a percentage, yes/no, a series over time, or a table by group. | M |
| CC-8 | While building, each block shows a live preview of its result on the user's own data. | M |
| CC-9 | The editor prevents invalid constructions (wrong types connected, loops, missing inputs) and explains what is wrong. | M |
| CC-10 | A calculation can be saved, named, described, duplicated, edited and deleted. Earlier versions are kept. | M |
| CC-11 | A calculation can be pinned as a tile on the home screen (iPhone and web), shown as a number or as a chart. | M |
| CC-12 | A calculation can be used as a condition or as a value in a nudge rule (see section 12). | M |
| CC-13 | Opening or refreshing a calculation is fast, also over two years of data (see targets). | M |
| CC-14 | The result updates when new transactions arrive or categories change. | M |
| CC-15 | Administrators can publish **system calculations** as templates that every user can use and copy. | S |
| CC-16 | A calculation can be read as a formula in text next to its visual form. | C |
| CC-17 | Calculations are built in the web app; the iPhone app shows results and allows parameters to be changed. Full editing on iPhone follows later. | M |
| CC-18 | Each calculation has explicit, overridable defaults for internal transfers, pending transactions, counted accounts and currency conversion. | M |
| CC-19 | Periods can be taken "to date", and comparisons can be made like-for-like (same number of days). | M |
| CC-20 | Additional blocks: period facts (days elapsed / remaining), projected balance, series and table blocks (pick, summarise, change, moving average, share), top-N, distinct counts, first/last date, has-value and otherwise. | M |
| CC-21 | "No value" is handled consistently (empty averages, division by zero, limited history) and is visible to the user. | M |
| CC-22 | A calculation has parameters with defaults and display settings (unit, decimals, higher-is-better). | M |
| CC-23 | Saved calculations are offered in the palette (own and templates), searchable, with result type, and filtered to what fits the input being connected. | M |
| CC-24 | A saved calculation used as a block follows the active version of the calculation it refers to; its parameters are settings of the block. | M |
| CC-25 | A calculation that is in use cannot be deleted or changed in result type; every calculation shows where it is used. | M |
| CC-26 | Loops through saved calculations are prevented in the palette. | M |
| CC-27 | A saved calculation can be inserted as a copy of its blocks instead of as a reference. | S |
| CC-28 | A calculation can track its history: each change is stored with previous value, new value and cause, and is shown as a trend and a timeline. | M |
| CC-29 | The history of a calculation is available as data in other calculations and in rules. | S |
| CC-30 | Tables can have several columns; math works row by row on tables; rows can be filtered and counted. | M |
| CC-31 | Free to spend is delivered as a system calculation that users can inspect, copy and adjust. | M |
| CC-32 | Screens in both apps have named slots in which calculations can be placed, with a presentation (number, change, trend, breakdown, progress, yes/no), size, order and parameter values. | M |
| CC-33 | Placements can be made by an administrator (for everyone or a segment) and by the user; they are shared between the web app and the iPhone app. | M |
| CC-34 | A placement can bind calculation parameters to the context of the screen (category, merchant, account, period). | M |
| CC-35 | A calculation can be shown as an iPhone home-screen or lock-screen widget. | S |
| CC-36 | Built-in headline numbers are system calculations, so every screen shows the same value for the same calculation. | M |

How calculations are used in screens: [calculations-in-screens.md](calculations-in-screens.md).

Details of all options: [configuration-reference.md](configuration-reference.md).

Examples a user should be able to build:

- "Average monthly spending on groceries over the last 6 months."
- "Savings rate: (income − spending) ÷ income, this pay period."
- "Total cost of the car this year: fuel + insurance + maintenance + road tax."
- "Subscriptions as a percentage of my income."
- "Am I spending more on eating out this month than my 12-month average?" (yes/no)

## 12. Nudges and nudge rules

| ID | Requirement | Prio |
|---|---|---|
| NR-1 | A nudge is produced by a **rule**. Rules can be created, edited, tested, activated, paused and deleted. | M |
| NR-2 | There are **system rules**, managed by administrators and applying to all users or to a segment, and **personal rules**, managed by the user for themselves. | M |
| NR-3 | A rule has a **trigger**: an event or a schedule. | M |
| NR-4 | **Event triggers** include: transaction received, category changed, balance changed, recurring series detected / changed / missed / ended, forecast changed, free-to-spend changed, calculation result changed, goal reached. | M |
| NR-5 | **Schedule triggers** include: daily, weekly and monthly at a set time in the user's time zone, and relative moments such as "N days before the next income" or "N days before an expected payment". | M |
| NR-6 | A rule has a **condition** built from core data (transaction attributes, balances, recurring series, forecast, free-to-spend) and from custom or system calculations, combined with and/or/not and comparisons. | M |
| NR-7 | Conditions are built with the same visual blocks as calculations. | M |
| NR-8 | A rule has a **message**: title and text in each supported language, with placeholders that are filled with values from the event, core data and calculations; and optionally an action (open a screen, propose a transfer to savings, confirm a recurring series). | M |
| NR-9 | A rule has delivery settings: channel (push, in-app inbox, digest), priority, cooldown (minimum time before it fires again for the same user or the same subject) and expiry. | M |
| NR-10 | Before activation a rule can be tested: run against the user's (or a sample of users') history to show when it would have fired, without sending anything. | M |
| NR-11 | Global guardrails apply to all rules: maximum number of push messages per user per day, quiet hours, de-duplication, and automatic toning-down of rules a user keeps dismissing. | M |
| NR-12 | A user can see why a nudge was sent, mute a rule, and choose channels per kind of nudge. | M |
| NR-13 | An event-triggered nudge reaches the user within seconds of the event (see targets). | M |
| NR-14 | Administrators can see per rule how often it fired, was delivered, opened, acted upon and dismissed. | S |
| NR-15 | Rules are versioned; a change takes effect only after activation and can be rolled back. | S |
| NR-16 | A rule has a firing mode: every time the condition is true, or only when it becomes true. | M |
| NR-17 | Wherever a rule expects a value (condition or message), the author can pick from the event, core data, a calculation or a fixed value. | M |
| NR-18 | Parameters of a referenced calculation can be set per use and bound to fields of the triggering event. | M |
| NR-19 | System rules may refer only to system calculations; personal rules to the user's own calculations and templates. A rule cannot be activated while a referenced calculation is not active. | M |
| NR-20 | A rule has a kind that users can switch on or off, an optional validity period, and per placeholder a fallback for a missing value. | M |
| NR-21 | The repeat limit can apply per user or per subject (merchant, recurring series, account). | M |
| NR-22 | A rule can act for each row of a table calculation: one nudge per row or one bundled message, with a maximum. | M |
| NR-23 | The "calculation result changed" trigger exposes the previous value, the new value and the cause. | M |

Details of all options: [configuration-reference.md](configuration-reference.md).

Worked examples: [examples.md](examples.md).

Example rules:

| Trigger | Condition | Message |
|---|---|---|
| Transaction received | amount > 3 × the user's average transaction at this merchant | "Unusually large payment at {merchant}: {amount}" |
| Transaction received | calculation *Eating out this month* > calculation *Eating out 12-month average* | "You've spent {value} on eating out this month, {diff} more than usual" |
| Daily 08:00 | projected lowest balance before next income < 0 | "Heads-up: your balance may be {amount} short on {date}" |
| 2 days before expected payment | expected amount > 10% of free-to-spend | "{merchant} will collect about {amount} on {date}" |
| Monthly, day after income | calculation *Savings rate previous period* > 20% | "Nice: you saved {value} of your income last period" |

## 13. Cross-cutting requirements

| ID | Requirement | Prio |
|---|---|---|
| XR-1 | The iPhone app and the web app show the same numbers for the same question. | M |
| XR-2 | Every automatic outcome (category, recurring series, forecast item, calculation, nudge) can explain how it came about. | M |
| XR-3 | The apps are available in English and Dutch; more languages can be added without code changes to rules and templates. | S |
| XR-4 | Amounts are shown in the account currency; totals across currencies are shown in the user's base currency. | S |
| XR-5 | Personal data is processed in the EU and only for the purposes the user consented to. | M |

## 14. Assumptions to confirm

1. Users and accounts are managed in this system (with optional provisioning from outside), rather
   than being received on a Kafka stream as well.
2. The transaction and category streams are produced by systems outside this repository, and we
   can agree the record format with their owners.
3. "Manage nudging rules" covers both administrators (system rules) and end users (personal rules).
4. The visual editor is web-first.
5. Volume: sized for up to 1 million users and 500 transactions per second at peak; a user has
   up to 20,000 transactions in two years.
