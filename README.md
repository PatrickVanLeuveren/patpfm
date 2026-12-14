# patpfm – Personal Finance Management

<img src="apps/web/public/favicon.svg" alt="The PFM mark: a glass ball with a euro sign, resting in a lotus" width="96" align="right" />

A monorepo for a Personal Finance Management (PFM) solution: a web app and a backend, with an iPhone app planned.

The system receives financial transactions (designed for Kafka; in this version over HTTP, by upload or by hand), categorises them, resolves the merchant behind
each one and detects recurring payment patterns. On top of that it offers:

- **Spending insight** – where did my money go?
- **Outlook** – which payments and incomes are coming up?
- **Free to spend** – what can I safely spend until my next income?
- **Nudges** – timely, relevant messages from configurable rules, fired by events or on a schedule.
- **Custom calculations** – your own financial calculations, built visually and usable in nudge rules.
- **Goals, budgets and measures** – save for something, keep a category in hand, and get an offer to act when money is left or short.
- **Picture** – the whole financial situation over time, numbers and trends without a verdict.

## Documentation

| Document | Contents |
|---|---|
| [docs/capabilities.md](docs/capabilities.md) | What the product can do for the user, and the phased roadmap |
| [docs/functional-spec.md](docs/functional-spec.md) | Numbered functional requirements |
| [docs/technical-spec.md](docs/technical-spec.md) | Kafka contracts, data model, calculation and rule engines, performance targets |
| [docs/scaling-analysis.md](docs/scaling-analysis.md) | How far this architecture carries 300 transactions and 40 queries per second, with measurements and the changes needed |
| [docs/feature-gaps-18-30.md](docs/feature-gaps-18-30.md) | What is missing to make this the PFM app for 18 to 30 year olds, in order of importance |
| [docs/configuration-reference.md](docs/configuration-reference.md) | Every option for building calculations and nudge rules, and how they refer to each other |
| [docs/calculations-in-screens.md](docs/calculations-in-screens.md) | How shared and personal calculations are shown in screens of the web and iPhone app |
| [docs/examples.md](docs/examples.md) | Worked examples: significant spending changes per category; free to spend tracked over time |
| [docs/database.md](docs/database.md) | Database structure with diagrams; draft DDL in `apps/backend/db/schema.sql` |
| [docs/architecture.md](docs/architecture.md) | System architecture and the reasoning behind the main choices; [section 11](docs/architecture.md#11-the-first-version-as-built) describes what is built and running today |
| [docs/mockups/](docs/mockups/README.md) | Mock-ups of the configuration screens and the iPhone app |
| [docs/deployment.md](docs/deployment.md) | Deploying the first version to a VPS with Docker Compose |
| [docs/api.md](docs/api.md) | The API the web app uses today, with sample responses and screenshots per feature |
| [docs/transfer-requests.md](docs/transfer-requests.md) | How the app asks the bank for a transfer and follows the outcome, without moving money itself |
| [docs/camunda.md](docs/camunda.md) | Transfers, bill cover and scheduled payments followed as BPMN processes in Camunda 8, and how each process reports back to the app ([models](apps/backend/bpmn/)) |
| [RELEASENOTES.md](RELEASENOTES.md) | What changed for the people using the app, per release |

## Repository layout

```
apps/
  backend/         TypeScript backend (Fastify, PostgreSQL); one process in this version
  web/             Web app (React, Vite), served by the backend
  ios/             SwiftUI iPhone app (not started: a description only)
packages/          Shared contracts and types
  api-contract/    The API's requests and answers as schemas: backend checks, web types, OpenAPI
  stream-contract/ Avro schemas for the Kafka topics
  domain/          Shared TypeScript domain types (money, categories, periods)
  design-tokens/   Shared colours/typography for web and iOS
deploy/vps/        Compose file for a VPS behind Traefik
docs/              Specifications, architecture, API and screenshots
```

## Status

A first working version is in the repository and can be deployed to a VPS with Docker Compose:
see [docs/deployment.md](docs/deployment.md). The API is described in [docs/api.md](docs/api.md).

Run it locally (needs Node 24 or newer (the image uses Node 26), pnpm 12 and PostgreSQL 16 or newer; the images use PostgreSQL 19):

```bash
pnpm install && pnpm --filter @patpfm/web build
```

```bash
DATABASE_URL=postgres://postgres@localhost:5432/patpfm APP_PASSWORD=demo pnpm --filter @patpfm/backend dev
```

### Lint and format

Before a commit, from the repository root:

```bash
pnpm format
```

```bash
pnpm lint
```

`pnpm format` gives the code the layout of [.prettierrc.json](.prettierrc.json) (Prettier, lines up to
120 characters). `pnpm lint` runs the rules of [eslint.config.mjs](eslint.config.mjs) (ESLint): no
`any`, no import cycles (also through `import type`), no unused code, and the rules of React hooks.
CI runs `pnpm format:check` and `pnpm lint`.

Code from before these rules still has `any`s, and a few hook dependencies that are left out on
purpose. [eslint-suppressions.json](eslint-suppressions.json) counts them per file. A file may have
fewer, never more, and a new file has none. When you have taken some out, `pnpm lint` asks you to run
`pnpm lint --prune-suppressions`, which lowers the counts; commit that file with your change.
ESLint reads TypeScript with the TypeScript 6 of the repository root, because typescript-eslint does
not read TypeScript 7 yet; the apps are built with TypeScript 7.

The commit that gave all code this layout is listed in [.git-blame-ignore-revs](.git-blame-ignore-revs),
so `git blame` shows who last changed a line before that. GitHub does this by itself; locally, run
`git config blame.ignoreRevsFile .git-blame-ignore-revs` once.

| In this version | Not yet (specified, see the roadmap in [docs/capabilities.md](docs/capabilities.md)) |
|---|---|
| Ingestion with duplicate detection, through an upload endpoint and through manual entry of the feed records (transactions as reservations and bookings, announced direct debits, scheduled payment orders, categories, merchants) | Kafka consumers that read the same records from the topics |
| Merchant recognition and categorisation from a built-in register and keyword rules; a category from the category feed and your own correction go first | The category feed over Kafka (its records can be entered by hand), user rules, model-based categorisation |
| Category rollups on four levels; insights per category level and merchant, over all your accounts or the ones you choose | Comparing periods side by side in Insights (the Picture screen does it per half of the period) |
| Recurring payment and income detection: fixed costs, salary and benefits after two monthly payments, other payments after three ([design and choice](docs/designs/two-payment-patterns.md)); a changed income pattern and a price rise are events | — |
| Predicted payments and incomes, projected balance and the trend of the balance without the payday spike, overdue and missed payments | A range of outcomes in the projected balance |
| Visual calculation editor: build your own calculations from blocks, reuse saved ones as blocks, live values on every block; blocks give no value with the reason when the bank data is too short, and a calculation can say what it needs (months of bank data, a regular income) and what to show until then ([design and choice](docs/designs/calculation-guard.md)), or branch on a *Months of bank data* block ([design and choice](docs/designs/months-of-bank-data.md)); try a calculation on an example person with two years, six months, two months, three weeks or no bank data, made up for each try ([design and choice](docs/designs/try-calculation-on-examples.md)) | Calculations with table or series results, parameters, history for your own calculations, screen placements |
| Free to spend as built-in calculation, evaluated by the same engine, with a change history | Compiling calculations to SQL (they are interpreted now; fine at this scale) |
| Web app in a style aimed at 18–30 year olds (dark and light, phone layout): Home, Insights, Outlook, Picture, Transactions, Recurring, Goals, Nudges, Preferences, and on the admin side Calculations, Reporting and Admin | iPhone app |
| Nudge rules: when (an event or a schedule), if (a calculation compared with a value), then (your own message), with a live test; delivered to the in-app inbox. A nudge's button opens where you can act, at what it is about (the payment, the goal, the loan part), and Pay filled in when money has to move ([details](docs/api.md#nudge-actions)) | Push notifications and email; nudge feedback; versions and a back-test over history |
| Example data to start with: six made-up households between 18 and 30, from a student living with parents to a family with a baby in their own house, to choose when adding a user or under Preferences → Start again; emptying your transactions ([details](docs/api.md#example-data-to-start-with)) | Example data for other ages; mixing an example with your own transactions |
| Users with their own sign-in and data; an Admin page for accounts and users | Sign in with Apple, passkeys, self-service password change |
| Patterns with a status (pattern, not sure, not a pattern) that you accept, reject, remove or add by hand; one-off payments planned for a future date | Matching a planned one-off with the real transaction |
| Tags on transactions, to search and group by; a details page per transaction; the transactions behind every category, merchant and tag | Splitting a transaction |
| Calculation results pinned to Home, Insights and Outlook | A screen designer per persona; charts for pinned results |
| Savings goals (name, optional category, target amount, start and target date, balance) with progress and pace; calculation blocks for goals; nudges at 25/50/75/100% and when the pace is too low, with an example configuration. Life events under Goals (moving in together, buying a home, getting married, a baby on the way; planned or past), each with a plan: what to save for, with example amounts, made into goals linked to the event, and what to arrange (such as a term life insurance with a home), ticked off ([design and choice](docs/designs/life-events-plan.md)), and what changes every month from then on, with your own amounts, counted in the year ahead on Outlook: per month for twelve months what a usual month leaves over ([design and choice](docs/designs/life-events-year-ahead.md)). Buying a home worked out in its plan: what you can borrow by income, price and energy label, the costs of buying, the own money needed, the monthly costs after the interest back and a term life insurance, by the lending norms of 2026, simplified; after buying, the mortgage and the term life insurance filled in from what was worked out ([design and choice](docs/designs/home-purchase.md)) | Goals fed by a savings account or pot at the bank; automatic transfers |
| Several payment accounts, savings accounts and credit cards per user, held here or at another bank (PSD2), each with a logo, a brand name or your own alias, and its IBAN; grouped with totals on Home | Fetching accounts and logos from a PSD2 provider (they are entered under Preferences or through the API) |
| A picture of the whole financial situation over time: balances per month, in and out, the difference, spending per category, goals next to the savings, and the trends in sentences without a verdict ([details](docs/api.md#the-financial-picture)) | A look ahead in the same picture (the Outlook does that); balances of months in which something other than transactions changed a balance |
| Accounts at other banks show when they were last refreshed and until when the permission to read them runs; refresh and renew from Preferences; a nudge when a permission is about to end ([details](docs/api.md#accounts-at-other-banks-psd2)) | A connection to a real bank (the refresh is an event; made-up accounts get made-up transactions); refreshing by itself during the day |
| Preferences: safety buffer, bill smoothing, savings rate you aim for and the grace days for expected payments in one screen; readable from calculations; every change kept and available to nudge rules | — |
| Free to spend opens up into a waterfall with the data behind every step: accounts, expected items, the months behind everyday spending, goals, bill reserves and buffer | — |
| Calculations with named outputs next to the result; your own widgets on Home, Insights, Outlook and Goals, with a picture whose parts are filled by those outputs ([details](docs/api.md#named-outputs)) | Named outputs in nudge texts; choosing the order of widgets |
| Calculation blocks take several categories at once; blocks for the income pattern and for days of the financial month | — |
| Predictions follow banking days: a salary on a fixed day comes earlier and a collection later when that day is a weekend or bank holiday; every prediction opens to show how it was derived and the transactions behind it ([details](docs/api.md#predictions-and-banking-days)) | National holidays outside the TARGET calendar; a day rule for patterns you add yourself |
| Financial month: from income to income, from a fixed day (1 to 28, optionally moved to the banking day before it) or the calendar month; used by Insights, free to spend and calculations; a nudge and an explaining widget when the income pattern changes so that the setting no longer fits ([details](docs/api.md#financial-month)) | Bank holidays of other countries than the TARGET calendar; spending-pace measure per financial month |
| Care (admin): the questions users have and how the app answers them, how it takes financial stress away, a score from 0 to 100 per user and question for how well that is arranged, and the kinds of user it works well or less well for with their share of users ([details](docs/api.md#care-how-well-the-app-looks-after-its-users)) | Asking users how they feel; scores per group over time; hiding small groups |
| Bills that don't fit: an expected payment that is larger than the balance is covered from an account the user chose (a transfer request on the topic; the app moves no money), with a nudge when covered, a push message when not possible, a Home card and a calculation block that counts how often it happens | A real push service; covering part of a bill; more than one account to cover from |
| Manual in the app (the ? at the top right): a chapter per page, questions and answers, search, print; admin chapters for those who see the admin side. The text is [manual.md](apps/web/src/manual.md) and [manual-admin.md](apps/web/src/manual-admin.md); a test checks that it uses only what the page shows and that its links go to a chapter | Screenshots in the manual; other languages |
| Look: six colour themes and light, dark or as the device, chosen under Preferences and kept with the user | Colours of your own choosing; themes for the charts' category colours |
| Free to spend on Home in three views to swipe through: list, steps (each line starts where the one before ended) and per day, with a dot on the days bills go out and a plus on the days money comes in (tap for which) | |
| Settings where they are shown: the safety buffer on Home and Outlook, a switch per account on Home for whether it counts, the start of the month on Home and Insights, bill cover in its card on Home, the savings rate you aim for on Picture, the share of extra money in its suggestion | The low-savings-rate suggestion compares with the value in its rule, not with the aim from the preferences |
| OpenAPI description of the backend: [docs/openapi.yaml](docs/openapi.yaml), all 111 operations, kept complete by a test | Exact answer shapes for writes; serving it from the app |
| Documentation of calculations: [docs/calculations.md](docs/calculations.md), how they are stored, combined, executed and made available, and what of the design is not built | |
| Reporting: every recalculation with its trigger, time per step, counters and the rules checked; rounds over all users with how many at once; stored results that changed; nudges; the events written to the outbox. Admin side marked in the app, with a setting for who sees it ([details](docs/api.md#reporting-and-the-admin-side)) | A real Kafka relay; a sliding window or prepared data for pattern detection; events other than the five listed |
| Subscriptions in one list with the cost per month and per year, a nudge when one raises its price, and for extra money (a tax refund, a gift) an offer to move a share you set to savings ([details](docs/api.md#subscriptions-price-rises-and-extra-money)) | Cancelling a subscription from the app; spotting a free trial that turns into a paid one |
| Budgets per category for the financial month, with what is left per week, a pace mark, calculation blocks and a measure that warns when a budget goes fast ([details](docs/api.md#budgets-per-category)) | Budgets per tag or merchant; carrying an unused budget over to the next month |
| Measures to save more and avoid running short: seven ready-made calculations with nudge rules (money left over before payday and round-ups, both with an offer to move it to savings, and money left over and extra money also with an offer to repay it extra on the debt that costs the most interest, with what it saves ([design](docs/designs/extra-repayment.md)); ways out of a predicted dip below zero; balance below buffer, spending faster than normal, low savings rate, goals ask more than is left over), each also shown as an inline widget with a picture while it applies ([details](docs/api.md#measures-to-save-more-and-avoid-running-short)) | Choosing the screen for a widget yourself; widgets for your own rules |
| Pay yourself first: on payday a nudge and a card to move the monthly goal amounts before spending, ticked off by hand, by a transfer seen in the transactions, or with **Move it for me**: the app publishes a transfer request and follows its outcome ([how that works](docs/transfer-requests.md)). Bill smoothing: quarterly to yearly bills build up a reserve inside free to spend | The Kafka adapters for the transfer topics (HTTP endpoints stand in for them); separate pots at the bank |
| Pay and transfer: to someone else or between your own accounts, with an IBAN check, a name check against the account, a check of what is left afterwards, confirmation with the password, payees and the status at the bank step by step; a stand-in bank answers for the example data ([details](docs/api.md#pay-and-transfer)) | Real strong customer authentication; instant payments to other countries |
| Scheduled payments and standing orders: later or repeating (weekly to yearly, optional last date), counted in Coming up, the outlook and free to spend; asked for on each date, with pause, change and cancel, and a skipped date when the bank refuses ([details](docs/api.md#pay-and-transfer)) | Moving a date that falls on a weekend |
| Pay from where you are: *Pay again* on a transaction, *Transfer* next to an account on Home, scheduled payments marked in Coming up; nudges the day before a scheduled payment that won't fit, and when one was paid or did not go through | Pay again from a recurring pattern; paying straight from a nudge |
| Mortgages: a payment to a lender is recognised and, with three facts, shows what is left, interest and repayment, mortgage-free and loan to value; the outlook counts the new payment from the end of the fixed rate and a nudge warns before it. Four ways of repaying: annuity, linear (a payment that falls every month), interest only (optionally due at once on an end date, counted in the outlook with nudges before it) and a savings mortgage (blocked savings that pay off the loan at a target date: on track or short, the deposit needed, what stops at the payout, and for a KEW, SEW or BEW from before 2013 whether the payout stays within the tax exemption). An extra repayment can be shown as processed by the lender with a switch, as a lower payment or a shorter term, on the card and in the outlook ([design](docs/designs/simulate-extra-repayment.md)). **Mortgage** in the menu (once there is a mortgage; *Add your mortgage* under Picture picks the payment, also one that was not recognised; *Life events* under Goals asks *Did you buy a home?* when the bank data shows a payment to a notary or a new lender, and leads into adding it ([design](docs/designs/life-events.md))) puts the loan parts together: totals, mortgage-free, and how each part comes down per year in a chart and a table; the home as collateral (value, WOZ, NHG, energy label, year built) with the loan to value, its risk class and when it drops into a lower one; an extra repayment worked out before you make it (what is left without a fee this year, a lower payment or a shorter term, the interest saved) and paid through Pay; breaking the fixed rate worked out (the penalty interest by present value, example rates per risk class or the lender's own, paying it at once against rate averaging against keeping the contract) and the new contract recorded so the outlook counts with the new payment. The example family has three loan parts ([design and choice](docs/designs/mortgage.md), [details](docs/api.md#mortgages-and-other-products-behind-a-pattern)) | Real rates from lenders; the lender's own figures and real offers |
| Investment plans: a monthly transfer to an investment provider is recognised; the app adds up what was put in from the bank, and with the value you read in the provider's app shows the difference, what was put in since and earlier values. Deposits count as money set aside, not spending; *What you have* in the picture adds them; nudges when the value is three months old and for the 1 January value. **Investments** in the menu (once there is a plan; *Add your investments* under Picture starts one) shows the index funds behind the plans: the split of each deposit over funds, the units bought at each day's price (an emulated price feed of a made-up fund house), worth now against put in, fund costs, and the spread by fund, shares and bonds, and region; how the value developed week by week against what was put in, with the last 12 months and the money-weighted return a year. Before there is a plan, *Room to invest* on that page sums savings minus goals minus a buffer of three months of spending, says why it is not time yet (expensive debt, too little left, spending more than comes in) and, when there is room, a nudge *You could start investing* leads there, at most once every half year; the example single saver gets it ([design](docs/designs/ready-to-invest.md)). The example couple has an index fund plan, the shared starters a new one ([design and choice](docs/designs/investing.md), [details](docs/api.md#investment-plans)) | Fetching values or real prices from the provider; returns ahead; advice |
| Insurance: a premium is recognised and, after you tick what it covers, shows the premium a month and a year and how it changed, the deductible used this year (from the insurer's bills), and the renewal; next year's premium counts in the outlook from its date; nudges about next year's health premium and switching before 31 December, and before another insurance renews; Recurring adds up all premiums. Example households have health, car and home insurance ([design and choice](docs/designs/insurance.md), [details](docs/api.md#insurance)) | Policy documents; judging whether a cover is needed; comparing insurers |
| Loans: a repayment of a debt outside the app (a loan from another lender, revolving credit, Warmtefonds, DUO, family) is recognised and, with what is still to repay and the rate, shows what is left after each repayment, interest and repayment, the last payment and the interest still to pay; the forecast stops the payment after the last one; a nudge before the last payment; Recurring adds up the repayments with a debt-free date, and Transactions tags each repayment *loan · car*. Example households have a car loan, revolving credit, DUO and the Warmtefonds ([design and choice](docs/designs/loans.md), [details](docs/api.md#loans-debts-paid-off-from-outside)) | Lending money; advice on which debt to pay off first; comparing lenders |
| Payment requests: split a payment over people, only your share counts in insights and budgets, what is owed shows as expected income, repayments are recognised by amount and name, two reminders and a ready-made reminder text with an optional link: a plain page with the amount and IBAN, which another patpfm user can add to their own app (*Asked of you*, filled-in Pay, two reminders, mute); example households have a split dinner ([design and legal notes](docs/designs/payment-requests.md), [details](docs/api.md#payment-requests-split-a-payment)) | Partial repayments; splitting money that came in |
| What a recurring payment is for and when it stops: your own name for it (*Solar panels* for Warmtefonds) and a last payment, shown in Recurring, Coming up and the Outlook; a payment order at the bank or scheduled under Pay comes before the detection (its amount, dates and end date, counted once); for direct debits you give the purpose and last payment; transfers between your own accounts are predicted on both sides, with the receiving side of savings under *On your other accounts* in the Outlook; the outlook stops after the last payment and a nudge comes the month before. Example data: Warmtefonds for solar panels (family) and paying back parents with a bank order (shared starters) ([details](docs/api.md#what-a-pattern-is-for-and-when-it-ends)) | Notes per pattern; reading a loan's remaining term from the lender |
| Two years of demo transactions | |

Two choices differ from the design documents and are deliberate for this stage: the web app is a
React single-page app built with Vite and served by the backend (one container instead of a
separate Next.js server), and everything runs in one process instead of three.

What changed in each release: [RELEASENOTES.md](RELEASENOTES.md).
