# Mock-ups

Illustrative mock-ups of the web app's configuration screens and of the iPhone app. They show the intended structure
and content, not a final visual design. All names and figures are made-up sample data.

Each screen is a static HTML file (open it in a browser) with a rendered image next to it.

## 1. Calculation editor

Build a calculation by connecting blocks. Left: the block palette. Centre: the canvas, with a live
preview on every block and the result at the bottom. The palette also lists saved calculations,
which can be dragged in as a block; one that already uses the calculation being edited is disabled to prevent a loop. Right: settings of the selected block.
Requirements: CC-1 to CC-11 in the [functional specification](../functional-spec.md#11-custom-calculations).

![Calculation editor](calculation-editor.png)

## 2. Nudge rule editor

A rule in four steps: trigger (event or schedule), condition (on core data and calculations),
message, delivery. Right: a preview of the notification and a test against the user's own history.
Requirements: NR-1 to NR-12.

![Nudge rule editor](nudge-rule-editor.png)

## 3. Nudge rules overview (administrator)

All system rules with trigger, status and how users respond, plus the guardrails that apply to
every rule. Requirements: NR-2, NR-11, NR-14, NR-15.

![Nudge rules overview](nudge-rules-overview.png)

## 4. Account management

Accounts with per-account switches for insights, free-to-spend and nudges, the status of each
data feed, and progress of the two-year history load. Requirements: AM-1 to AM-7, BL-3.

![Account management](accounts.png)

## 5. Calculation history (free to spend)

A calculation with *Track history* on: its current value, how it is built up, the spending
pattern behind it, and a timeline of what changed it and why – payments, new patterns, expected
payments that did not occur. See [worked example 2](../examples.md#example-2--free-to-spend-built-from-blocks-and-tracked-over-time).

![Calculation history](calculation-history.png)

## 6. iPhone app

Home with free to spend, the latest nudge, upcoming payments and pinned calculations; the
free-to-spend detail with build-up and history; the outlook with the projected balance.

![iPhone: home, free to spend, outlook](iphone-1.png)

Insights with drill-down through the category levels and merchants; the nudge inbox with actions
and "why do I see this?"; lock-screen widgets and push notifications.

![iPhone: insights, nudges, lock screen](iphone-2.png)

Transactions with search and filters; a transaction with category correction, merchant, split
and "apply to all"; recurring payments with items to confirm, missed and changed ones.

![iPhone: transactions, transaction, recurring](iphone-3.png)

Calculations list; a calculation with its settings and *Show on Home*; the simple editor for a
personal nudge rule that refers to calculations.

![iPhone: calculations, calculation, personal rule](iphone-4.png)

Accounts with feed status and per-account switches; notification settings per kind of nudge;
profile, preferences and privacy.

![iPhone: accounts, notifications, more](iphone-5.png)

Welcome and sign-in; choosing accounts and giving consent; the two-year history load with first
findings.

![iPhone: onboarding](iphone-6.png)

## 7. Web Home with calculation slots

Home while customising: the slots that hold calculations, the list of calculations that fit, and
the settings of a tile. See [calculations-in-screens.md](../calculations-in-screens.md).

![Web Home](home.png)
