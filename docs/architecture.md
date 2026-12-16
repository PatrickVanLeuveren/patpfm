# Architecture

The overall design and the reasoning behind it. Requirements are in
[functional-spec.md](functional-spec.md); schemas, data model, algorithms and performance targets
are in [technical-spec.md](technical-spec.md).

Sections 1 to 10 describe the design. What is built and running today, and where it differs, is
in [section 11](#11-the-first-version-as-built).

## 1. Goals and principles

The product turns a stream of bank transactions into **insight** (what happened), **outlook**
(what will happen) and **guidance** (what to do about it) – and lets users extend it with their
own calculations and rules.

1. **One pipeline, many views.** Insights, outlook, free-to-spend, custom calculations and nudges
   are all derived from the same enriched ledger.
2. **Streaming at the core.** Transactions and categories arrive on Kafka; every step after that
   is an event, so the system reacts within seconds.
3. **Pre-aggregate, then query.** Insight and calculation queries read small, always-current
   rollups instead of scanning transactions. That is what makes them fast.
4. **One expression engine.** Custom calculations and nudge-rule conditions are the same thing: a
   typed graph of building blocks. What a user can calculate, a rule can react to.
5. **Configuration is data.** Calculations and rules are stored, versioned, validated and tested
   as data. They are never executed as user-supplied code.
6. **Deterministic first, AI where it adds value.** A language model helps with unknown merchants
   and wording; amounts, dates and decisions come from computed data.
7. **Explainable, and the user is always right.** Every outcome can say why; a user correction
   beats every automatic decision.
8. **Privacy by design.** Minimal data, encryption, EU hosting, consent, export and delete.
9. **Simple to run.** A modular monolith with one database, split into three process types.

## 2. System context

```mermaid
flowchart LR
    user([User])
    admin([Administrator])
    subgraph clients [Clients]
        ios[iPhone app<br/>SwiftUI]
        web[Web app + admin<br/>React]
    end
    subgraph kafka [Kafka]
        ttx[[transactions]]
        tbf[[transactions backfill]]
        tcat[[transaction categories]]
        tev[[domain events]]
    end
    subgraph backend [Backend]
        api[api]
        stream[stream]
        worker[worker]
        db[(PostgreSQL<br/>ledger · rollups · config)]
    end
    txprod[Transaction producer]
    catprod[Category producer]
    llm[Language model]
    apns[Apple Push]

    user --> ios & web
    admin --> web
    ios & web -->|REST| api
    txprod --> ttx & tbf
    catprod --> tcat
    ttx & tbf & tcat --> stream
    stream <--> tev
    api & stream & worker <--> db
    worker --> tev
    stream & worker --> llm
    stream & worker --> apns --> ios
```

| Element | Role |
|---|---|
| iPhone app | Daily companion: free-to-spend, outlook, pinned calculations, nudges, widgets |
| Web app | Deep dive and configuration: analytics, visual calculation editor, nudge-rule editor, account management, admin section |
| `api` | REST API for both apps; bulk-load and file-upload endpoints |
| `stream` | Kafka consumers: live transactions, categories, backfill and internal domain events |
| `worker` | Scheduled rule evaluation, batch-load finalisation, reconciliation, notification delivery |
| PostgreSQL | System of record: ledger, rollups, calculations, rules, results, outbox |
| Kafka | Inbound streams from external producers and the internal event backbone |
| Transaction / category producer | External systems that publish transaction records and a category per transaction |

## 3. Monorepo structure

```
apps/
  backend/         TypeScript modular monolith (api · stream · worker)
  web/             React web app, including the admin section and the visual editors
  ios/             SwiftUI iPhone app (Xcode project, outside the JS workspace)
packages/
  api-contract/    TypeBox schemas of requests and answers → backend validation,
                   web types and docs/openapi.yaml (→ Swift client)
  stream-contract/ Avro schemas for the Kafka topics
  domain/          Shared TypeScript: money, periods, category tree,
                   calculation node catalogue and graph validator
  design-tokens/   Shared design tokens → CSS variables and Swift package
docs/
```

The contracts are the seams between codebases: the API contract between backend and apps, the
stream contract between producers and backend. Keeping them next to their consumers makes a
contract change one reviewable pull request. The calculation graph validator lives in
`packages/domain` so the visual editor and the backend apply identical rules.

Today `apps/backend` and `apps/web` hold code; `apps/ios` and the packages are placeholders, and
the validator lives in the backend (`calc.ts`), which the editor asks over the API.

## 4. Backend

### 4.1 Modules

One codebase and one database. Modules own their tables and interact through domain events or
explicit interfaces.

| Module | Responsibility |
|---|---|
| `identity` | Users, roles, authentication, sessions, devices, consent, export and deletion |
| `accounts` | Accounts, account settings, balances, matching of external account references |
| `ingestion` | Kafka consumers, batch loads, file import, normalisation, deduplication |
| `enrichment` | Merchant resolution, categorisation, applying streamed categories |
| `ledger` | Transaction store and the spending rollups |
| `recurring` | Detection and lifecycle of recurring series |
| `forecast` | Upcoming payments and incomes, balance projection |
| `budget` | Free-to-spend, goals, buffers |
| `insights` | Aggregated spending queries over the rollups |
| `calculations` | Calculation graphs: validation, compilation, evaluation, result cache |
| `nudges` | Rule management, event and scheduled evaluation, guardrails, delivery, feedback |
| `admin` | Taxonomy, category mappings, system calculations and rules, dead-letter handling, audit |

### 4.2 The live pipeline

```mermaid
flowchart LR
    K[[Kafka<br/>transactions]] --> A[Normalise<br/>deduplicate]
    KC[[Kafka<br/>categories]] --> D
    A --> C[Resolve<br/>merchant]
    C --> D[Categorise]
    D --> L[Ledger<br/>+ rollup delta]
    L --> E[Recurring<br/>series]
    L --> Q[Refresh affected<br/>calculations]
    E --> F[Forecast<br/>free to spend]
    Q & F & L --> G[Evaluate<br/>nudge rules]
    G --> H[Deliver]
```

Up to and including the ledger write, a transaction is handled in a single database transaction:
the ledger row, the rollup delta and the outgoing event commit together or not at all. The steps
after that are driven by domain events on Kafka, keyed by user so that one user's events are
processed in order while users are processed in parallel.

Delivery is at-least-once with idempotent handling, which gives exactly-once *effects*: a
redelivered record changes nothing. Records that cannot be processed go to a dead-letter topic
and never block the stream.

### 4.3 Receiving transactions

| Source | Use |
|---|---|
| Kafka topic (live) | The primary feed |
| Kafka topic (backfill), bulk API, file upload | Onboarding: two years of history in one batch |
| File import, manual entry | Accounts without a feed; cash |

All sources produce the same canonical transaction and keep the original record. A record can
create, update (pending → booked) or reverse a transaction. Records for an account that is not
yet registered are held and released when the account appears.

### 4.4 Categories and merchants

A transaction gets its category from the highest-ranking source available:

| Rank | Source |
|---|---|
| 1 | The user's own correction |
| 2 | The user's rules |
| 3 | **The category stream** (external), mapped from its code list to our taxonomy |
| 4 | Our own categorisation: transaction-type rules → merchant default → provider hints → language model |

Ranks 3 and 4 can be swapped by configuration. A streamed category may arrive before or after its
transaction; one that arrives early waits, one that arrives late replaces a lower-ranked category
and the rollups are corrected in the same step. The lower-ranked outcome is kept alongside, so
the two can be compared continuously.

Categories form a tree of up to four levels. Each category stores its full path and each rollup
row stores its ancestors, so totals at any level are a plain grouped read.

Merchant resolution cleans the bank descriptor and looks it up in a shared merchant registry;
misses are resolved once (external source or language model) and remembered for all users.

### 4.5 Fast insights: rollups

```mermaid
flowchart LR
    T[Ledger change<br/>insert · recategorise · reverse] -->|same DB transaction<br/>delta upsert| D[(spend_daily)]
    T --> M[(spend_monthly)]
    D & M --> I[Insights API]
    D & M --> C[Calculations]
    D & M --> R[Rule conditions]
    N[Nightly reconciliation] -.verifies.-> D & M
```

Two rollup tables hold totals and counts per user, account, period, category, merchant and
direction. They are updated as a delta in the same database transaction as the ledger, so they
are never behind. A user's two years of history is a few thousand monthly rows; a question such as
"spending per second-level category over the last 12 months" reads those rows by index and
returns in milliseconds. Anything the rollups cannot answer (text search, amount ranges,
transaction lists) falls back to the indexed ledger.

Why not a separate analytics database: the questions are per-user and the rollups keep them
small. The model is designed so it can move to a columnar store later without changing the API.

### 4.6 Custom calculations

A calculation is a typed, acyclic graph of building blocks – data sources, filters, time windows,
aggregations, math and logic – stored as JSON. The visual editor is a direct rendering of that
graph.

```mermaid
flowchart LR
    ED[Visual editor<br/>web] -->|graph JSON| V[Validate<br/>types · cycles · limits]
    V --> CP[Compile to<br/>parameterised SQL]
    CP --> EX[Execute on<br/>rollups or ledger]
    EX --> RS[(Result cache)]
    CH[Ledger change] -->|dependency footprint| INV[Refresh or<br/>mark stale]
    INV --> RS
    RS --> APP[Apps · tiles]
    RS --> NR[Nudge rules]
```

Three things make calculations fast:

1. **Compiled, not interpreted.** A graph becomes one SQL statement, executed by the database.
2. **Rollup first.** Most calculations filter on category, merchant, account and period – exactly
   the rollup dimensions.
3. **Cached with precise invalidation.** Each calculation knows which categories, merchants and
   accounts it depends on. A change refreshes only the calculations it touches – immediately for
   those pinned to a home screen or used by an active rule, on next read for the rest.

### 4.7 Nudge rules

A rule is *trigger + condition + message + delivery settings*. The condition is a calculation
graph with a yes/no output, so it can use core data (the triggering event, balances, recurring
series, forecast, free-to-spend) and any custom or system calculation.

```mermaid
flowchart TB
    subgraph triggers [Triggers]
        EV[Event<br/>e.g. transaction received]
        SC[Schedule<br/>cron · relative to payday or due date]
    end
    EV --> EE[Event evaluator<br/>stream process]
    SC --> SE[Scheduled evaluator<br/>worker process]
    EE & SE --> CO[Condition<br/>calculation engine]
    CO --> GU[Guardrails<br/>cooldown · daily cap · quiet hours]
    GU --> DE[Deliver<br/>push · inbox · digest]
    DE --> FB[Feedback] -.-> GU
```

- **Event-triggered**: rules are indexed by event type in memory; a cheap filter on the event
  discards most events, and the condition mostly reads calculation results that were just refreshed.
- **Scheduled**: evaluated in the user's time zone. System rules are evaluated for thousands of
  users per SQL statement rather than one user at a time.
- **Two scopes**: system rules (administrators, for all users or a segment) and personal rules
  (a user, for themselves).
- **Safe to change**: rules are versioned, can be back-tested against history without sending
  anything, and are activated explicitly.
- **Historical data never fires event rules**, so a two-year load does not flood a new user.

### 4.8 Batch loading for onboarding

The bulk path uses the same logic as the live path, reorganised for volume: stage the records,
deduplicate, resolve each *distinct* merchant once, insert the ledger and build the rollups with
one aggregate statement, then run recurring detection, forecast and calculations once at the end.
It has its own topic, consumer group and worker queue, so it cannot delay live transactions.

### 4.9 Recurring detection, forecast and free to spend

- **Recurring detection** groups transactions by merchant and amount, fits a cadence (weekly to
  yearly), scores confidence and predicts the next occurrence. Fixed costs, salary and benefits
  make a monthly pattern after two payments, other payments after three or more. Price changes, missed, new and ended
  series are events that rules can react to.
- **Forecast** combines recurring series, known one-off items and an estimate of variable spending
  into dated expected cash flows and a day-by-day balance projection.
- **Free to spend** = spendable balance + expected income − committed payments − reservations −
  safety buffer, up to the next main income; every term is inspectable.

All three are available as data sources in calculations and rule conditions.

### 4.10 Decision support

| Level | What the system does | Needs |
|---|---|---|
| **Inform** | Tells you what it sees | Read-only data |
| **Advise** | Proposes an action with its expected effect | Read-only data |
| **Act** | Executes within limits you set | Payment initiation (separate regulatory step) |

## 5. Data model

```mermaid
erDiagram
    USER ||--o{ ACCOUNT : owns
    ACCOUNT ||--o{ TRANSACTION : contains
    MERCHANT ||--o{ TRANSACTION : "resolved for"
    CATEGORY ||--o{ TRANSACTION : classifies
    CATEGORY ||--o{ CATEGORY : "parent of"
    TRANSACTION }o--|| SPEND_ROLLUP : "aggregated into"
    RECURRING_SERIES ||--o{ TRANSACTION : groups
    RECURRING_SERIES ||--o{ FORECAST_ITEM : predicts
    USER ||--o{ CALCULATION : defines
    CALCULATION ||--o{ CALCULATION_RESULT : "cached as"
    CALCULATION }o--o{ NUDGE_RULE : "used by"
    USER ||--o{ NUDGE_RULE : "owns (personal)"
    NUDGE_RULE ||--o{ NUDGE : produces
    USER ||--o{ NUDGE : receives
```

Conventions: money is an integer in minor units with an ISO 4217 currency; timestamps are UTC and
business dates are evaluated in the user's time zone; every user-owned row carries `user_id`,
enforced with PostgreSQL row-level security. Table-level detail is in the technical specification.

## 6. Clients

- **Contract first.** Both clients are generated from the OpenAPI spec.
- **Thin clients.** All financial logic runs in the backend, so numbers are identical everywhere.

| | iPhone app | Web app |
|---|---|---|
| Stack | Swift, SwiftUI | React, TypeScript, Vite |
| Strength | Glanceable and timely | Overview, configuration, bulk work |
| Calculations | View results, change parameters, pin tiles | Full visual editor with live preview |
| Nudge rules | Receive, give feedback, mute, simple personal rules | Full rule editor, back-testing; admin: system rules and statistics |
| Accounts | Rename, settings, archive | Same, plus administration of users |
| Extras | Widgets, Face ID lock, push | Charts, imports, exports, admin section |

## 7. Technology choices

| Concern | Choice | Reasoning |
|---|---|---|
| Backend | TypeScript on Node.js, Fastify | Shares types, validator and tooling with the web app |
| Streaming | Apache Kafka + schema registry, Avro | Required inbound; also used as the internal event backbone for ordered, scalable per-user processing |
| Database | PostgreSQL | Transactional rollups, row-level security, partitioning, tree paths |
| Scheduled jobs | PostgreSQL-backed job queue | Transactional with the data; no extra system |
| Calculation engine | Graph → SQL compiler | Lets the database do set-based work; one engine for calculations and rules |
| Visual editor | React Flow on the web | Mature node-graph canvas |
| Web | React (Vite single-page app in the first version; Next.js remains an option if server rendering is needed) | Mature, good charting ecosystem; one container to deploy |
| iOS | Native SwiftUI | Widgets, notifications, biometrics |
| API | REST + OpenAPI 3.1 | Good generators for TypeScript and Swift |
| Language model | Claude via the Anthropic API | Unknown-merchant classification, insight wording |
| Auth | Sign in with Apple + passkeys | No passwords to leak |
| Hosting | Managed services in an EU region | Little operations work |

Alternatives considered and rejected: microservices (operational cost without need); a rules or
scripting language for calculations (harder to make safe, fast and visual); a stream-processing
framework such as Kafka Streams or Flink for aggregation (the state belongs with the ledger, and
transactional rollups are simpler and always consistent); React Native (logic lives in the
backend, native gives better widgets and notifications); GraphQL (not needed for two clients we
control).

## 8. Security, privacy and compliance

- Data minimisation; no card numbers; bank credentials never reach the system.
- TLS everywhere, including Kafka with per-topic access control; encryption at rest.
- Row-level security per user; calculations and rules run under a read-only role with a time limit.
- Calculations and rules are data, validated against a fixed catalogue of blocks – no user code.
- Administrators manage users and configuration but cannot read a user's finances without a
  time-limited, logged support grant.
- Language-model calls contain cleaned merchant descriptors only.
- GDPR: consent per source and purpose, full export, real deletion, documented retention.
- Append-only audit log of administrative actions and automatic decisions.

## 9. Quality

- Golden datasets with expected categories, series, rollups, calculation results and rule firings.
- Property tests: rollups always equal a full recomputation; transaction and category records give
  the same result in any arrival order.
- Contract tests for the API and stream schemas.
- Scheduled load tests against the performance targets in the technical specification.

## 10. Open decisions

| # | Decision | Leaning |
|---|---|---|
| 1 | Where users and accounts are mastered: here, or provisioned from another system | Managed here, with a provisioning API |
| 2 | Record format and ownership of the Kafka topics | Avro; align with the producers |
| 3 | Whether the streamed category ranks above our own categorisation | Above, configurable |
| 4 | Who may manage nudge rules | Administrators (system) and users (personal) |
| 5 | Expected volumes (users, transactions per second) | Sized for 1 million users, 500 records/s |
| 6 | Kafka and hosting platform | Depends on where the producers run |

## 11. The first version as built

Sections 2 to 9 describe the design the system grows towards. This section describes what is in
the repository and running today, and where it deliberately differs. The screens and endpoints
are in [api.md](api.md); what changed per release is in [RELEASENOTES.md](../RELEASENOTES.md).

### 11.1 What runs

```mermaid
flowchart LR
    user([User]) & admin([Administrator]) --> web[Web app<br/>React · Vite<br/>static files]
    web -->|REST, session cookie| be
    feeds[Feed records by hand<br/>or upload] -->|HTTP| be
    subgraph one [One container]
        be[Backend<br/>Fastify · one process]
    end
    be <--> db[(PostgreSQL<br/>ledger · rollups · config<br/>run log · outbox)]
    be -.->|events, not sent on| outbox[[outbox table<br/>topic pfm.events.v1]]
    proxy[Traefik or Caddy<br/>TLS] --> be
```

One Node process serves the API and the built web app, receives the feeds over HTTP and does the
work that the design gives to `stream` and `worker`. There is no Kafka broker, no language model,
no push service and no iPhone app yet. `apps/ios` and three of the four `packages/` folders hold a
description only; `packages/api-contract` holds the schemas of the routes moved into it so far.

| Design | Built now | Why, and what it takes to change |
|---|---|---|
| Three process types | One process | Small scale; the steps are separate functions, see 11.3 |
| Kafka topics in and out | The same records over HTTP (`/api/feeds/...`, upload, manual entry under Admin → Data feeds); events written to the `outbox` table and visible under Reporting | The handlers take the records the adapters will hand them; see [transfer-requests.md](transfer-requests.md) for the pattern |
| Next.js web app | React single-page app built with Vite, served by the backend | One container to deploy |
| Calculations compiled to SQL, cached with dependency tracking | Graphs interpreted in the backend (`calc.ts`), data read through `calcdata.ts`; the results of pinned calculations and widgets are worked out when a screen asks | Fine at this scale; [scaling-analysis.md](scaling-analysis.md) lists the order of changes |
| Categorisation: user correction, user rules, category stream, own rules, language model | User correction, a streamed category when one is fed, then the built-in merchant register and keyword rules | No model call; unknown merchants stay *Uncategorised* until corrected |
| Sign in with Apple, passkeys | A password per user (salted scrypt), signed session cookie | See 11.5 |
| Row-level security per request | Every query filters on `user_id`; the policies of the draft are in the schema, but the backend connects as the owner of the tables, which is not bound by them | Needs a separate database role for requests |
| Ledger partitioned by month, migrations | `transaction` is declared partitioned, with only the default partition in use; schema changes are idempotent statements run at start (`UPGRADES` in `db.ts`), mirrored in `db/schema.sql` | A start on an older database upgrades it in place; a job that creates monthly partitions comes with volume |
| Payment initiation | The app never moves money: it publishes a transfer request and follows the outcome | [transfer-requests.md](transfer-requests.md) |
| Bank connection (PSD2) | Accounts carry a last refresh and a permission end; refresh and renew are events, made-up accounts get made-up transactions | A provider adapter that consumes those events |

### 11.2 Modules as files

The backend is `apps/backend/src`: the logic in one file per module, its routes in `src/routes/` (the
rules for what goes where are in [apps/backend/README.md](../apps/backend/README.md#where-code-goes)).

| Design module | Files | Holds |
|---|---|---|
| `identity` | `auth.ts`, `admin.ts` | Sign-in, sessions, users and roles, the admin endpoints for users and accounts |
| `accounts` | `routes/transactions.ts`, `connections.ts` | Accounts with brand, alias and IBAN; connection state of accounts at other banks |
| `ingestion` | `ledger.ts`, `commitments.ts` | Feed records: transactions (reservation, booking, reversal), categories, merchants, announced direct debits and scheduled orders; duplicate detection |
| `enrichment` | `enrich.ts`, `merchants.ts`, `reference.ts` | Merchant recognition, categorisation, the category tree and merchant register that are seeded and extended at start |
| `ledger` | `ledger.ts`, `db.ts` | Transaction store and the `spend_daily` / `spend_monthly` rollups, updated in the same database transaction |
| `recurring` | `recurring.ts`, `subscriptions.ts` | Pattern detection with a status the user can change, price rises, the subscriptions list, extra money |
| `forecast` | `forecast.ts`, `trend.ts`, `seasonal.ts`, `dates.ts`, `plans.ts`, `afford.ts`, `nextstep.ts`, `income.ts` | Predicted payments and incomes on banking days, the projected balance, seasonal and weekly rhythm, one-off planned items |
| `budget` | `recompute.ts`, `explain.ts`, `finmonth.ts`, `goals.ts`, `budgets.ts`, `setaside.ts`, `transfers.ts`, `preferences.ts` | Free to spend and its explanation, the financial month, goals, budgets per category, pay yourself first and bill smoothing, transfer requests, tracked preferences |
| `insights` | `routes/home.ts`, `picture.ts` | Spending per category level and merchant; the financial picture over time |
| `calculations` | `calc.ts`, `calcdata.ts`, `customwidgets.ts` | Block catalogue, validation and evaluation; the data behind the blocks; named outputs and widgets built on them |
| `nudges` | `nudges.ts`, `measures.ts` | Rules (event or schedule, condition, message), the inbox, the ready-made measures with their actions |
| `admin` / operations | `admin.ts`, `reporting.ts`, `runlog.ts`, `care.ts`, `prototypes.ts`, `seed.ts` | Data feeds by hand, the run log and outbox, reporting, the score for how well users are looked after, example households and demo data |

The web app is `apps/web/src`: `main.tsx` and `app.tsx` (the start, shell, routing, sign-in), `i18n.tsx` with `nl/` (the Dutch texts, see [language.md](language.md)), `pages.tsx` (Home, Insights,
Outlook, Transactions, Recurring), `picture.tsx`, `goals.tsx`, `budgets.tsx`, `nudges.tsx`,
`preferences.tsx`, `accounts.tsx`, and on the admin side `calc.tsx` (the visual editor on React
Flow), `reporting.tsx`, `care.tsx` and `admin.tsx`. The admin pages are marked as such in the navigation; a
setting decides whether everyone or only administrators see them (everyone, for now).

### 11.3 Bringing a user up to date

Everything derived is recomputed by one function, `recompute(user, today, cause)` in `recompute.ts`.
It runs inside the database transaction of whatever caused it, so a screen never sees a ledger
that is ahead of its outlook. The work is a list of named steps (`STEPS`), in order, each with the
condition under which it runs (a day passed, not a historical load); the run log times them in the
groups it always showed (the four below, and asking the bank for scheduled payments).

```mermaid
flowchart LR
    C1[Feed record<br/>or correction] & C2[Setting, goal,<br/>budget or rule changed] & C3[Start of the process<br/>the day changed] --> R
    subgraph R [recompute · one database transaction]
        direction LR
        S1[Find recurring<br/>patterns] --> S2[Predict payments<br/>and income] --> S3[Work out<br/>free to spend] --> S4[Check<br/>nudge rules]
    end
    S4 --> N[(nudge)]
    R --> L[(recompute_run<br/>steps · counters · rules)]
    R --> O[(outbox)]
```

- **Free to spend** is a stored calculation graph, evaluated by the same engine as the user's
  own calculations; its value is kept with a history.
- **Check nudge rules** raises the events of this run (payment missed, income received,
  transaction received, income pattern changed, price increased, extra money, goal milestones,
  permission of a bank connection ending, a preference changed) and evaluates the rules that
  listen to them, plus the scheduled rules when the cause is the day changing. A key per rule and
  subject makes a nudge appear once. Historical loads raise no events.
- **The queue.** Storing transactions from a feed does not recalculate: it puts the user in
  `recompute_queue` (one row per user, `queue.ts`), due `RECOMPUTE_DELAY_MS` (default 2 s) after the
  first transaction of a burst. Workers in the backend (`REFRESH_CONCURRENCY`, default 4, at most 8)
  take what is due, one user per transaction. More coming in while a user waits or is being worked
  on raises the row's version, so it is done again and nothing is lost. A job that fails waits
  longer each time and is kept as failed after five attempts. A change the user makes themselves is
  still worked out in the request.
- **Patterns after a feed.** Ingestion notes the counterparties that got transactions
  (`recurring_dirty`); the run from the queue reads and re-detects only those. Once a day, and
  after anything else that can move transactions between counterparties, everything is read.
- **Rounds.** When the date changes (checked every minute) all users are queued for the once-a-day
  work, spread over `DAY_ROLL_SPREAD_MINUTES` (default 60); at start only those who did not have
  their day (`app_user.refreshed_on`). A user's first request of the day does it at once when their
  turn has not come, and so does the first request of a user who was never worked out (just added,
  or right after the app started). A round is a row in `refresh_batch`.
- **Kept outcomes.** What a widget's calculation gave is kept in `calculation_result` with the
  user's `data_version`, which goes up with every change the user makes and every run; a screen
  reads it back until then, for at most an hour and never across a day.
- **A limit on calculations.** A calculation is not saved when it reads data in more than 40
  places, counting the calculations it uses: each is a query per user, for every user it is shown
  to or checked for.
- **Run log.** Every run is a row in `recompute_run` with its cause, the time per step, counters
  and the rules that were checked with their outcome. The Reporting page reads it, together with
  the stored results that changed, the nudges and the outbox.

The outlook is worked out from the patterns in each run (a few dozen items, in memory) and
compared with what is stored: only items that are new, gone or different are written
(`refreshForecast`). Announced direct debits and payment orders, shares and requests are still
put in afresh each run; most users have none. Reporting shows what a run costs per step, how many
predictions it changed, and how many users wait in the queue.

### 11.4 Events

Events that other systems would act on are written to `outbox` in the same transaction as the
change (`publish` in `runlog.ts`), for the topic `pfm.events.v1`: free to spend updated, recurring
series detected, ended or missed, nudge created, account refresh requested, permission renewed,
and the transfer requests. Nothing reads the table onwards yet; `POST /api/outbox/relay` stands in
for the relay and the Reporting page shows the records as they would be published.

### 11.5 Security as built

- One password per user, stored as a salted scrypt hash; the first user signs in with
  `APP_PASSWORD`. The session is a signed, http-only cookie. A blocked user is signed out at the
  next request.
- Roles: `administrator` and `user`. The admin endpoints check the role.
- Secrets (`APP_PASSWORD`, `SESSION_SECRET`, `INGEST_TOKEN`, the database password) live in an
  `.env` file on the server and are not in the repository.
- TLS ends at the proxy (Traefik on the VPS, or Caddy in the plain compose file).
- The proxy also adds the security headers: HSTS, a content security policy that runs only the
  app's own scripts, no framing, no referrer ([deployment.md](deployment.md#things-to-know)).
- Not built: two-factor or passkeys, consent records, export and deletion by the user, the audit
  log, support grants.

### 11.6 Delivery

A push to `main` runs the `CI` workflow (type checks, backend tests, build) and then `deploy-vps`,
which builds the image on the server and restarts the container next to its PostgreSQL 19
container; see [deployment.md](deployment.md). The backend tests are unit tests of the core logic
(`apps/backend/test`); the golden datasets, property tests, contract tests and load tests of
section 9 are not there yet.
