# Capabilities

What the product can do for its user. The technical design behind it is in
[architecture.md](architecture.md).

The promise in one sentence: **know where your money went, see what is coming, know what you can
spend, and get a timely heads-up when something needs your attention.**

Three outcomes drive every feature:

- **Insight** – understand your own financial behaviour without doing any bookkeeping.
- **Relief** – fewer surprises and less worry; one trustworthy number instead of mental arithmetic.
- **Better decisions** – concrete, personal suggestions at the moment they matter.

## Foundation: understanding each transaction

Everything below builds on three things the system does automatically for every transaction.

| Capability | What the user gets |
|---|---|
| **Receive transactions** | Transactions stream in over Kafka and appear within seconds. Two years of history is loaded in one batch at onboarding. File import and manual entry cover accounts without a feed. |
| **Categorise** | Every transaction gets a category in a multi-level tree (e.g. *Living › Housing › Energy*), determined by the system or received from an external category stream. Corrections are one tap, are remembered, and can become a rule. Transactions can be split or tagged. Transfers between own accounts are recognised and not counted as spending. |
| **Recognise the merchant** | A cryptic bank descriptor becomes a clear name with a logo, website and type of business. All payments to the same merchant are grouped, whatever the descriptor says. |
| **Manage users and accounts** | Profile, consent, devices, data export and deletion. Multiple accounts per user, each with its own settings for insights, free-to-spend and nudges. |
| **Detect recurring patterns** | Subscriptions, rent or mortgage, utilities, insurance, loans, salary and benefits are recognised with their rhythm, usual amount and next expected date. |

## 1. Insight in expenses – "where did I spend my money?"

- **Spending by category** at every level of the category tree, per month, pay period or year,
  with instant drill-down to the level below, to merchant and to transaction.
- **Top merchants**: where the most money and the most visits go.
- **Trends and comparisons**: this month versus last month, versus your own average, versus the
  same month last year.
- **Fixed versus variable**: how much of the income is already committed before the month starts.
- **Essential versus discretionary**: how much room there really is to adjust.
- **Income versus expenses**: did I save or overspend this period, and by how much?
- **Subscriptions overview**: every recurring payment in one list with monthly and yearly cost.
- **Search and filter** across all accounts: merchant, category, amount, period, tag.
- **Period summaries**: a short monthly recap in plain language – what stood out, what changed,
  what went well.
- **Year overview**: totals per category for the whole year, useful for the tax return and for
  reviewing yearly costs.

## 2. Outlook – upcoming payments and incomes

- **Calendar and timeline** of expected payments and incomes for the coming weeks.
- **Expected amount** for each item – exact for fixed costs, a range for variable ones such as
  energy or a phone bill.
- **Balance projection**: the expected balance day by day, including the lowest point before the
  next income.
- **Shortfall warning** days ahead when the balance is expected to be too low for an upcoming
  debit, per account.
- **Yearly and irregular costs** (insurance premiums, taxes, memberships) surface well in
  advance, so they stop being a surprise.
- **Expected versus actual**: each expected item is ticked off when the real transaction arrives;
  missing or deviating ones are flagged.
- **What-if**: see the effect on the coming months of cancelling a subscription, a planned large
  purchase, or a change in income.

## 3. Free to spend

One number that answers "what can I still spend?", updated with every transaction.

- **Free to spend until payday**: balance plus expected income, minus everything that is already
  committed, minus what is reserved for goals and yearly costs, minus a safety buffer.
- **Per day**: the same number as a daily amount, so a single expensive day is put in perspective.
- **Explainable**: tap the number to see exactly how it is built up.
- **Personal settings**: size of the buffer, which accounts count, whether expected groceries and
  fuel are subtracted beforehand.
- **Savings goals and pots**: reserve money for goals and for yearly bills; reservations lower
  free-to-spend so the money is not spent twice.
- **On the home screen**: an iPhone widget shows the number without opening the app.

## 4. Nudges

Short, timely messages triggered by events and by the financial situation. Each one states the
reason and, where possible, offers an action. Fewer and better is the rule: nudges are prioritised,
capped per day, bundled when not urgent, and toned down when dismissed.

| Theme | Examples |
|---|---|
| **Heads-up** | Large payment due tomorrow · Balance will be too low for Friday's direct debit · A yearly premium is due next month |
| **Changes** | A subscription became more expensive · New recurring payment detected – is that right? · An expected payment or the salary has not arrived |
| **Unusual activity** | Possible double charge · Unusually large payment at a merchant · Refund received |
| **Spending pace** | More spent on eating out than usual at this point in the month · Free-to-spend per day dropped below a threshold |
| **Opportunities** | More left than usual at the end of the period – move some to savings? · Two overlapping streaming or insurance products · A subscription that has not changed in years and may be worth renegotiating · A free trial is about to turn into a paid subscription |
| **Positive reinforcement** | Savings goal reached · Third month in a row within budget · Fixed costs went down after a cancellation |
| **Moments** | Salary arrived: here is the plan for this period · Start of the month recap · Holiday period ahead: usual extra spending based on last year |

## 5. Smart decisions

The system grows from telling, to advising, to acting – always with the user in control.

| Level | Description | Examples |
|---|---|---|
| **Inform** | Shows what is happening | Price increases, missed incomes, spending trends |
| **Advise** | Suggests a concrete action and shows its effect | "Set aside €45 per month for the car insurance due in March" · "Cancelling these two subscriptions frees up €276 per year" · "You can safely move €150 to savings today" |
| **Act** | Carries out an agreed action within limits set by the user | Automatically sweep the surplus to savings after payday · Top up the current account from savings before a shortfall |

Supporting capabilities:

- **Financial health snapshot**: buffer in months of fixed costs, savings rate, share of income
  committed to fixed costs, trend over time.
- **Buffer advice**: a recommended emergency buffer based on the user's own fixed costs.
- **Automatic reservations**: proposed monthly reservation for each detected yearly cost.
- **Ask a question**: natural-language questions about your own finances ("how much did I spend
  on the car this year?"), answered from the user's actual data.

## 6. Custom calculations

Build your own financial calculations by connecting blocks on a canvas – no formulas to type.

- **Blocks**: data (transactions, balances, recurring payments, upcoming items, free-to-spend,
  other calculations), filters (category, merchant, account, amount, tag), time windows,
  aggregations (sum, average, count, min, max, median), math and logic.
- **Live preview** on your own data at every block while you build.
- **Results** as an amount, percentage, yes/no, a trend over time or a breakdown by group.
- **Pin** a calculation as a tile on the home screen of the iPhone and web app.
- **Use in nudges**: any calculation can be the condition or a value in a nudge rule.
- **Templates**: ready-made calculations to start from.
- **Fast**: results are kept up to date as transactions arrive, also over two years of history.

Examples: savings rate per pay period · total cost of the car this year · subscriptions as a share
of income · "am I spending more on eating out than my 12-month average?"

## 7. Configurable nudge rules

The nudges of section 4 are not hard-coded; each is a rule that can be managed.

- **Trigger**: an event (a transaction received, a category changed, a recurring payment missed,
  a calculation result changed …) or a schedule (daily, weekly, monthly, or relative to payday or
  a due date).
- **Condition**: built with the same blocks as calculations, on core data and on your own
  calculations.
- **Message and action**: text with live values, in multiple languages, optionally with an action.
- **Delivery**: channel, priority, cooldown.
- **Test first**: see when a rule would have fired in the past before switching it on.
- **Two kinds**: system rules managed by administrators, and personal rules you make yourself.

## Where each capability lives

| | iPhone app | Web app |
|---|---|---|
| Free to spend, upcoming payments | Primary, plus widget | Available |
| Nudges | Push notifications and inbox | Inbox |
| Quick recategorisation | Yes | Yes, plus bulk |
| Deep analytics, year overview | Summary | Primary |
| File import, rules, data export | – | Primary |
| Custom calculations | Results, tiles, parameters | Visual editor |
| Nudge rules | Receive, mute, simple rules | Full editor and testing |
| User and account management | Own profile and accounts | Same, plus admin section |
| Linking bank accounts | Yes | Yes |

## Roadmap

| Phase | Theme | Scope | State (December 2026) |
|---|---|---|---|
| **0** | Foundations | Monorepo tooling, CI, API and stream contracts, database schema, authentication, user and account management | Monorepo, CI, automatic deployment, schema, password sign-in, users and accounts are there; contracts as packages are not |
| **1** | Receive and understand | Kafka transaction and category consumers, batch load, categorisation, merchant registry, rollups, spending insights in the web app | Built, with the feeds over HTTP instead of Kafka consumers |
| **2** | Recognise | Recurring detection, subscriptions overview, confirmation and correction flows | Built, including price rises |
| **3** | Look ahead | Forecast, balance projection, free-to-spend; iPhone app with home, outlook and widget | Built in the web app, with banking days, the financial month and the financial picture; no iPhone app |
| **4** | Calculate | Calculation engine, visual editor, pinned tiles, system templates | Built, with named outputs and widgets; interpreted rather than compiled |
| **5** | Guide | Nudge rule engine (event and scheduled), rule editor, back-testing, push notifications | Rules, editor, live test and inbox built; no back-test over history, no push |
| **6** | Decide | Goals and reservations, advice-level suggestions, what-if, natural-language questions | Goals, budgets, pay yourself first, bill smoothing and seven measures built; no what-if or questions in words |
| **7** | Act | Automated actions through payment initiation (subject to licensing) | Transfer requests are published and followed; no payment service is connected |
