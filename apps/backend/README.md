# apps/backend

The PFM backend: TypeScript on Node with Fastify and PostgreSQL.

In this version one process (`src/index.ts`) serves the API and the built web app, receives the
feed records over HTTP and keeps every user up to date. The design splits this into `api`,
`stream` and `worker` once Kafka is connected; see
[docs/architecture.md](../../docs/architecture.md), where section 11 describes what is built.

| Files in `src/` | Role |
|---|---|
| `index.ts`, `app.ts`, `config.ts`, `db.ts` | Start-up (`index.ts`); the server with its routes and the database preparation, without side effects (`app.ts`, also used by the tests); settings from the environment; the database pool, transactions (`tx`, and `txAnswer` for a route that answers from inside one, so the answer waits for the commit), the schema and its upgrades |
| `auth.ts`, `admin.ts` | Sign-in and sessions; users, accounts and the feeds by hand for an administrator |
| `api.ts` | The endpoints for Home, Insights, Outlook, Transactions and accounts; registers the routes of the other files |
| `ledger.ts`, `commitments.ts` | Ingestion: duplicate check, enrichment, ledger insert, rollup update, re-categorisation; announced direct debits and scheduled orders |
| `enrich.ts`, `merchants.ts`, `reference.ts` | Descriptor cleaning, merchant recognition, categorisation; the merchant register; categories and merchants that are seeded |
| `recurring.ts`, `subscriptions.ts` | Recurring pattern detection; subscriptions, price rises, extra money |
| `forecast.ts`, `dates.ts`, `seasonal.ts`, `plans.ts` | Predicted payments and incomes on banking days, seasonal and weekly rhythm, planned one-off items |
| `budget.ts`, `explain.ts`, `finmonth.ts` | `recompute`: free to spend (`sys.free_to_spend`), its history and explanation; the financial month |
| `goals.ts`, `budgets.ts`, `setaside.ts`, `transfers.ts`, `preferences.ts` | Savings goals, budgets per category, pay yourself first and bill smoothing, transfer requests, tracked preferences |
| `calc.ts`, `calcdata.ts`, `customwidgets.ts` | Calculation engine: block catalogue, type rules, graph evaluation; the data behind the blocks; widgets on named outputs |
| `nudges.ts`, `measures.ts` | Nudge rules: validation, condition, firing, message; the ready-made measures |
| `picture.ts` | The financial picture over time |
| `connections.ts` | Accounts at other banks: last refresh, permission, refresh and renew |
| `runlog.ts`, `reporting.ts` | The run log, the outbox and the Reporting endpoints |
| `care.ts` | The questions users have, how they are answered, and the score per user and group |
| `trend.ts` | The balance without its payday spike: the average over a month and its change |
| `prototypes.ts`, `seed.ts` | Example households and demo data |

The endpoints are in [docs/api.md](../../docs/api.md). The schema is `db/schema.sql`; a change goes
there and in `UPGRADES` in `src/db.ts`.

`pnpm test` runs the unit tests of the core logic (`test/*.test.ts`) and the integration tests
(`test/integration/`), which run the app against PostgreSQL through its API: ingestion, totals,
patterns, outlook and free to spend, and for every route who may call it. They need `DATABASE_URL`;
each test file makes a database of its own from it and drops it afterwards. `pnpm dev` starts the
server.
