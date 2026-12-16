# What is missing to make this the PFM app for 18 to 30 year olds

What the app does well today: one honest number (free to spend, per day), an outlook built from detected patterns, announced
and scheduled payments, seasonal and weekly rhythm, tags, merchants, and nudges a user can define. That is a strong engine.
What it lacks is most of what makes a young adult open a money app daily, trust it and tell friends about it.

Ordered by how much each gap holds the app back for this group.

The list was written before the features of November and December 2026; the *Now* column and the
notes marked **Since** say where each gap stands on 10 December 2026.

## 1. Without these it is not in the race

| Gap | Why it matters for 18 to 30 | Now |
|---|---|---|
| **A phone app with push notifications, widgets and biometric unlock** | This group lives on the phone; a nudge that sits in an inbox is not a nudge. "Free to spend today" belongs on the lock screen | Responsive web only; nudges in an inbox |
| **Connecting your bank in two minutes** (open banking, several banks, credit cards) | Nobody in this group uploads files. Onboarding must end with real numbers | Upload, API and manual feeds. **Since:** several accounts, also at other banks, with last refresh and the end of the permission; the connection itself is emulated |
| **Savings goals and pots** with a target, a date, automatic set-asides and round-ups | First trip, deposit, laptop, emergency buffer: saving for something concrete is the main job | **Since: built.** Goals with pace and milestones, pay yourself first, round-ups as a measure, and savings pots on Goals: a savings account divided over the goals kept in it and pots without a target, with what is left in no pot |
| **Budgets per category, set in seconds** from the app's own suggestion (the seasonal range gives it) | Free to spend answers "can I", a budget answers "where does it go" | **Since: built**, per category for the financial month, with a suggestion and what is left per week |
| **Shared money**: split a payment, track who owes whom, a shared view for housemates or a partner | Shared flats, group trips and first joint households are the norm at this age | Single user per household; tags only. **Since:** splitting a payment with who owes whom, and a shared view are built: two users each choose accounts to show and see them together (balance, spending per category, who paid, bills coming up); either can stop |
| **Dutch language** (and others) | The data is Dutch; the app is English | English only |
| **Passkeys or two-factor sign-in, data export and account deletion** | Trust is the entry ticket for a money app | One password per user; several users each with their own data |

## 2. What makes it better than a bank's own app

| Gap | Why |
|---|---|
| **Subscriptions hub**: every subscription, the yearly cost, price increases flagged, free trial ending, "have you used this?", how to cancel | The single most appreciated PFM feature in this age group; the detection is already there. **Since:** the list with cost per month and year and a nudge on a price rise are built; trial ending, usage and cancelling are not. **Now also:** the question whether you still use each one with what cancelling the unused ones saves, how to cancel per kind of subscription, marking one as cancelled with a nudge when it is collected again, and free trials you add with a nudge three days before they end. A trial cannot be seen in bank data, so you add it yourself |
| **"Can I afford this?"** as a question: an amount and a date in, a yes or no with the effect on the outlook out | The engine can answer it; there is no place to ask |
| **Irregular income**: side jobs, zero-hours contracts, student finance, freelancers; smoothing income over months and setting tax aside | Many in this group have no fixed salary day; the period logic assumes one main income |
| **Debts and pay-later**: student debt, pay-later purchases, overdraft, credit card; what is due when, and the cost | Pay-later is where this group gets into trouble first |
| **Allowances and benefits check**: rent and care allowance, student travel, tax return reminders | Money left on the table; high value, easy to explain. **Since:** the check for care, rent and childcare allowance is on Home, with a nudge once a year, and so are the reminders to stop the student travel product and to file the tax return |
| **Split a transaction, add a receipt photo, cash spending** | Everyday completeness; the `is_split` column exists without a screen. **Since:** a payment can be split over people and divided over categories, which is also how cash from a machine gets its categories, and a photo of the receipt can be kept with it |
| **Travel mode**: other currencies, a trip tag that starts and ends itself, a trip summary | Trips are the peak spending events at this age (the seasonal model already sees them). **Since:** a trip with its days tags its payments by itself and has a summary (total, per day against a day at home, per category); other currencies are not built |
| **Net worth**: savings, investments and crypto next to debts | The first time people in this group see their own balance sheet. **Since:** the Picture screen shows all accounts over time; and *What you own and what you owe* puts the accounts, investments, home, mortgage and loans on two sides, with what the user adds for crypto, a car, study debt or pay-later; it is today's figure, without a history |

## 3. What makes it loved and shared

| Gap | Why |
|---|---|
| **A monthly and yearly review** ("your year in money") made to be shared | Organic growth; the insights and rhythm data are ready for it. **Since: built**, for a month and a year, with a picture to share that carries no amounts |
| **Challenges and streaks**: a no-spend weekend, a week under your usual, save a euro more each week | Short, playful goals work better than long budgets. **Since: built**, these three on Goals: started with one tap, counted from the payments, with a nudge when one ends and a streak of wins in a row |
| **Anonymous comparison** with people in a similar situation (age, city, living alone or shared) | "Is this normal?" is the most asked question; needs careful privacy design |
| **A conversational assistant** over your own data: ask, search and get explanations in plain language | Lowers the threshold for people who never open a chart. **Since:** *Ask* (💬) answers everyday questions from the user's own figures and searches the transactions for anything else. It recognises questions by their words, inside the app, so nothing goes to a language model; free conversation is not built |
| **Short explanations in context**: what a direct debit is, why a buffer, how interest on debt works | Financial confidence, without a course. **Since: built**, as a small ? next to the term where it stands (free to spend, safety buffer, financial month, fixed costs, a direct debit, an overdraft, interest on a debt, setting aside); Ask explains the same terms |
| **Personal look**: own category icons and colours, own categories, choice of tone for nudges | Ownership; the calculation and rule builders are powerful but aimed at enthusiasts |
| **Impact insights**: carbon estimate per category, local versus chains | Matters to a part of this group; cheap once merchants are enriched |

## 4. What exists but is too hidden or too hard

- The calculation editor and the rule builder are the app's most original parts, but a 22 year old will not build a graph.
  Offer ready-made recipes ("warn me when groceries run above normal for the month", "tell me when my salary is in") that
  create the calculation and the rule in one tap. **Since:** seven ready-made measures do this for saving more and
  not running short.
- The certainty and range in the forecast are valuable; show them on the home screen in one sentence rather than only in a chart.
- Merchants: logo and map are there, but filling them is manual. A merchant data source, and letting any user suggest a
  correction, would make every transaction recognisable.
- Onboarding: the first minutes must explain free to spend with the user's own numbers and ask two or three questions
  (income day, buffer, a first goal). **Since:** a new user can start from one of six example households; a guided
  start with own numbers is still missing.

## Suggested order

1. Phone app with push, bank connection, Dutch language, stronger sign-in. Without these the rest is not seen.
2. Goals and pots, category budgets, subscriptions hub, "can I afford this?". These turn the engine into daily habits.
3. Shared money and splitting; irregular income; debts and pay-later.
4. Review to share, challenges, recipes for rules; then comparison and the assistant.
