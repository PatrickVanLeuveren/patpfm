# Mock-ups of the configuration screens

Illustrative mock-ups of the web app's configuration screens. They show the intended structure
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
