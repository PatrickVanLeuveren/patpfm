# apps/backend

The PFM backend: TypeScript on Node with Fastify and PostgreSQL.

In this version one process (`src/index.ts`) serves the API and the built web app, receives the
feed records over HTTP and keeps every user up to date. The design splits this into `api`,
`stream` and `worker` once Kafka is connected; see
[docs/architecture.md](../../docs/architecture.md), where section 11 describes what is built.

| Files in `src/` | Role |
|---|---|
| `index.ts`, `app.ts`, `config.ts`, `db.ts` | Start-up (`index.ts`); the server with its routes and the database preparation, without side effects (`app.ts`, also used by the tests), and `connectParts`, which connects what cannot be imported (see below); settings from the environment; the database pool, transactions (`tx`, and `txAnswer` for a route that answers from inside one, so the answer waits for the commit), the schema and its upgrades |
| `auth.ts`, `admin.ts` | Sign-in and sessions; users, accounts and the feeds by hand for an administrator |
| `api.ts` | Sign-in, the session check in front of every `/api/` route, and the registration of the route files |
| `values.ts` | Checks and formats for plain values that every module may use: `isUuid`, `isDay`, `money` (€1,234.50) and `money0` (€1,235). Use these instead of a copy in your own file |
| `validation.ts` | Checks requests (and in the tests answers) against the schemas of `packages/api-contract`; the sentence and the field for a request that does not follow them |
| `routes/*.ts` | The HTTP layer, one file per area (`routes/home.ts` for Home, Insights and Outlook, `routes/transactions.ts`, `routes/goals.ts`, …): reads the request, calls the logic, shapes the answer |
| `ledger.ts`, `commitments.ts` | Ingestion: duplicate check, enrichment, ledger insert, rollup update, re-categorisation; announced direct debits and scheduled orders |
| `enrich.ts`, `merchants.ts`, `reference.ts` | Descriptor cleaning, merchant recognition, categorisation; the merchant register; categories and merchants that are seeded |
| `recurring.ts`, `subscriptions.ts` | Recurring pattern detection; subscriptions (price rises, still used, cancelled, free trials), extra money |
| `forecast.ts`, `dates.ts`, `seasonal.ts`, `plans.ts` | Predicted payments and incomes on banking days, seasonal and weekly rhythm, planned one-off items |
| `recompute.ts`, `recompute-types.ts`, `projection.ts`, `explain.ts`, `finmonth.ts` | `recompute`: the steps that bring a user up to date (`STEPS`), ending with free to spend (`sys.free_to_spend`) and its history; its types; the projected balance per day; the explanation; the financial month and where the period ends (`periodEnd`) |
| `goals.ts`, `budgets.ts`, `setaside.ts`, `transfers.ts`, `preferences.ts` | Savings goals, budgets per category, pay yourself first and bill smoothing, transfer requests, tracked preferences |
| `payments.ts`, `scheduled.ts`, `cover.ts` | Paying and transferring from the app; scheduled payments; covering a bill from another account |
| `products.ts`, `mortgage.ts`, `simulate.ts` | Products behind a recurring payment (mortgage, loan, insurance, investment); the mortgage arithmetic; extra repayments |
| `calc.ts`, `calcdata.ts`, `customwidgets.ts` | Calculation engine: block catalogue, type rules, graph evaluation; the data behind the blocks; widgets on named outputs |
| `nudges.ts`, `measures.ts` | Nudge rules: validation, condition, firing, message; the ready-made measures |
| `picture.ts` | The financial picture over time |
| `connections.ts` | Accounts at other banks: last refresh, permission, refresh and renew |
| `queue.ts` | The users waiting to be brought up to date: queued by a feed and by the day changing, done by workers (started by `startKeepingUp` in `recompute.ts`) |
| `runlog.ts`, `reporting.ts` | The run log, the outbox and the Reporting endpoints |
| `nextstep.ts`, `income.ts` | What the app proposes: one step when the balance is sliding, and a careful month when income varies |
| `allowances.ts` | The allowances check: care, rent and childcare allowance as received, possibly missed, worth checking or unlikely, from what is paid, what comes in and the limits of the year (`FIGURES`); the nudge once a year |
| `parts.ts` | A payment divided over categories: the parts, what is accepted as one, and moving the rollups with it |
| `receipts.ts` | The photo of a receipt with a transaction: what is accepted as a picture (by its first bytes, at most 800 KB), keeping, reading and removing it |
| `merchantpage.ts` | The page of one merchant for one user: totals per calendar month and year, the patterns at that merchant and the latest payments |
| `trips.ts` | Trips: what is accepted as one, tagging the payments of its days (also as a step of bringing a user up to date), remembering what the user took out, and the summary |
| `networth.ts` | What someone owns and owes: the accounts, investment plans, home, mortgage and loans as lines, what the user adds, and the totals |
| `ask.ts` | Ask: recognising a question in plain words (the days, the category or shop, what is asked) and answering it from the user's own data, or searching the transactions for its words |
| `glossary.ts` | What a term means (a direct debit, a buffer, free to spend, …): one text for Ask and for the ? next to the term on a screen |
| `experience.ts` | How much of the app a user sees: the four groups, the pages and their elements, the four layouts that come with the app, the group the app suggests from what a user has, which layout a user gets, and the layouts an administrator makes. See [docs/experience-levels.md](../../docs/experience-levels.md) |
| `sharedview.ts` | The shared view: two users who show each other the accounts they choose; inviting, accepting, choosing accounts, stopping, and the view of those accounts together. The one place where a user reads something of another user |
| `pots.ts` | Savings pots: each savings account divided over the goals kept in it and pots without a target, what is free, adding a pot and moving money between them |
| `language.ts`, `i18n.ts`, `nl/` | The language of the user a piece of work is for (`language()`, `inLanguage`), and `t`, `plural`, `translate` and `msg`, which give the Dutch text of an English one from `nl/<part>.ts`. See [docs/language.md](../../docs/language.md) |
| `challenges.ts` | Challenges: the kinds and their days, where one stands on what was spent and saved, starting and stopping, and settling them with a nudge as a step of bringing a user up to date |
| `review.ts` | The review of a month or a year: the period and the one before it, the figures, and what stood out, with amounts for the user and without for others |
| `reminders.ts` | The student travel product (stop it when the student finance stops) and the tax return (1 March until 1 May) as lines of the check on Home |
| `afford.ts` | "Can I afford this?": an amount on a day against the predicted balance |
| `care.ts` | The questions users have, how they are answered, and the score per user and group |
| `trend.ts` | The balance without its payday spike: the average over a month and its change |
| `prototypes.ts`, `seed.ts` | Example households and demo data |
| `examples.ts` | An example person made up inside a transaction to try a calculation on, and rolled back |

## Where code goes

- **Routes** are in `src/routes/`, in the file of their area. A route reads and checks the request,
  calls the logic and shapes the answer. Only `api.ts` imports a route file, and only `app.ts`,
  `api.ts` and `src/routes/` import Fastify.
- **Requests and answers** of a route are described in `packages/api-contract` and the route is
  registered with that schema: the request is checked before the handler runs (`400 { error,
  field }`), and in the tests every answer is checked too. A new route goes into the contract; the
  routes that are not in it yet are listed in `test/not-in-contract.txt`. How: the contract's
  README.
- **The logic** is in the other files. It takes plain values and a database client, never a request.
  What two route files both need goes into the logic, not into one of them.
- **No import cycles**, also not through a type or a dynamic `import()`. When two modules need each
  other, move what both use to a module below them, or pass the function in.
- **Recalculating** happens through `recompute` in `recompute.ts`. A logic function that has to
  recalculate takes `recompute: Recompute` (from `recompute-types.ts`) as a parameter; the route
  passes it in. A new step goes into `STEPS`, in its place, with `when` if it does not always run.
  A route that stores transactions from a feed calls `afterTransactions` (`queue.ts`) instead: it
  queues the user, and a worker recalculates a moment later, once for a burst. Whatever stores or
  moves transactions calls `markForDetection` (`recurring.ts`), so that run knows which
  counterparties to look at.
- **Two parts are connected at start-up** by `connectParts` in `app.ts`, because the modules they
  call use them: rules read their data through the calculations (`connectRuleData` in
  `nudges.ts`), and the outcome of a transfer goes to the part that asked for it (`followTransfers`
  in `transfers.ts`: the payday, a scheduled payment, a bill to cover).

`test/structure.test.ts` checks these rules on every test run, `test/contract.test.ts` the contract.
`test/guide.test.ts` checks the user guide of the web app (`apps/web/src/manual.md` and
`manual-admin.md`): only the Markdown its page shows, and links that go to a chapter.

The endpoints are in [docs/api.md](../../docs/api.md). The schema is `db/schema.sql`; a change goes
there and in `UPGRADES` in `src/db.ts`.

`pnpm test` runs the unit tests of the core logic (`test/*.test.ts`) and the integration tests
(`test/integration/`), which run the app against PostgreSQL through its API: ingestion, totals,
patterns, outlook and free to spend, and for every route who may call it. They need `DATABASE_URL`;
each test file makes a database of its own from it and drops it afterwards. `pnpm dev` starts the
server.
