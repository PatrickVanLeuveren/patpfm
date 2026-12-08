# Architecture

## 1. Goals and principles

The product has to turn a raw stream of bank transactions into three things: **insight**
(what happened), **outlook** (what will happen) and **guidance** (what to do about it).

Principles that shape the design:

1. **One pipeline, many views.** Every capability (insights, outlook, free-to-spend, nudges) is
   derived from the same enriched transaction ledger. Enrichment quality is therefore the core asset.
2. **Deterministic first, AI where it adds value.** Rules and statistics do the bulk of the work;
   a language model is a fallback for unknown merchants and for phrasing, never the source of truth
   for amounts or dates.
3. **Explainable.** Every category, recurring series, forecast item and nudge can answer
   "why do I see this?".
4. **The user is always right.** A user correction beats every automatic decision and is remembered.
5. **Privacy by design.** Financial data is among the most sensitive there is: minimal collection,
   encryption, EU hosting, explicit consent, full export and delete.
6. **Simple to run.** A modular monolith and one database until scale proves otherwise.

## 2. System context

```mermaid
flowchart LR
    user([User])
    subgraph clients [Clients]
        ios[iPhone app<br/>SwiftUI]
        web[Web app<br/>Next.js]
    end
    subgraph backend [Backend]
        api[API]
        worker[Worker]
        db[(PostgreSQL)]
    end
    bank[Bank-data provider<br/>PSD2 / open banking]
    files[File import<br/>CSV · CAMT.053 · MT940]
    merchantdata[Merchant data source]
    llm[Language model]
    apns[Apple Push<br/>Notification service]

    user --> ios & web
    ios & web -->|REST / JSON| api
    api <--> db
    worker <--> db
    bank -->|webhooks / polling| api
    files --> api
    worker --> merchantdata
    worker --> llm
    worker --> apns --> ios
```

| Element | Role |
|---|---|
| iPhone app | Daily companion: free-to-spend, upcoming payments, nudges, widgets |
| Web app | Deep dive: analytics, bulk edits, imports, rules, settings |
| API | Synchronous requests from the apps; receives provider webhooks and uploads |
| Worker | Asynchronous processing pipeline and scheduled jobs |
| PostgreSQL | System of record, job queue and event outbox |
| Bank-data provider | Account-information access to the user's bank accounts (with consent) |
| Merchant data source | Optional external lookup for merchant name, logo, website, category |
| Language model | Fallback classification of unknown merchants; wording of insights |

## 3. Monorepo structure

```
apps/
  backend/         TypeScript modular monolith (API + worker processes)
  web/             Next.js web app
  ios/             SwiftUI iPhone app (Xcode project, outside the JS workspace)
packages/
  api-contract/    OpenAPI 3.1 spec → generated TypeScript and Swift clients
  domain/          Shared TypeScript domain types and helpers
  design-tokens/   Shared design tokens → CSS variables and Swift package
docs/
```

Why a monorepo: the API contract is the seam between three codebases. Keeping the spec, the
backend and both clients in one repository makes a contract change a single, atomic, reviewable
pull request, and lets CI verify all three against the same spec.

Tooling: pnpm workspaces (+ Turborepo for task caching once there is code) for the JavaScript
side; Xcode / Swift Package Manager for iOS. CI runs per-path so an iOS change does not rebuild
the backend and vice versa.

## 4. Backend architecture

### 4.1 Modular monolith

One codebase, one database, two process types (`api` and `worker`). Modules own their tables and
talk to each other only through published domain events or explicit module interfaces, so a
module can be split out later without a rewrite.

```mermaid
flowchart TB
    subgraph api [API process]
        rest[REST endpoints]
        hooks[Provider webhooks]
    end
    subgraph modules [Domain modules]
        identity[identity]
        accounts[accounts]
        ingestion[ingestion]
        enrichment[enrichment<br/>merchant + category]
        recurring[recurring]
        forecast[forecast]
        budget[budget<br/>free to spend]
        insights[insights]
        nudges[nudges]
    end
    subgraph platform [Platform]
        events[event outbox]
        queue[job queue]
        db[(PostgreSQL)]
    end
    api --> modules
    modules --> platform
```

| Module | Responsibility |
|---|---|
| `identity` | Users, authentication (Sign in with Apple, passkeys), consent records, data export/delete |
| `accounts` | Bank connections, accounts, balances |
| `ingestion` | Provider adapters, file parsers, normalisation, deduplication |
| `enrichment` | Merchant resolution and categorisation |
| `recurring` | Detection and lifecycle of recurring series |
| `forecast` | Upcoming payments and incomes, balance projection |
| `budget` | Free-to-spend, savings goals, buffers |
| `insights` | Aggregations and comparisons over the ledger |
| `nudges` | Rule evaluation, prioritisation, delivery, feedback |

### 4.2 Processing pipeline

Processing is event-driven and asynchronous. Events are written to an outbox table in the same
database transaction as the state change and delivered at least once; all handlers are idempotent.

```mermaid
flowchart LR
    A[Transaction<br/>received] --> B[Normalise<br/>+ deduplicate]
    B --> C[Resolve<br/>merchant]
    C --> D[Categorise]
    D --> E[Update recurring<br/>series]
    E --> F[Rebuild forecast<br/>+ free to spend]
    F --> G[Evaluate<br/>nudges]
    G --> H[Deliver<br/>push · in-app]
```

| Event | Emitted by | Consumed by |
|---|---|---|
| `transaction.ingested` | ingestion | enrichment |
| `transaction.enriched` | enrichment | recurring, insights |
| `transaction.recategorised` | enrichment (user correction) | recurring, insights, forecast |
| `recurring.series_detected` / `_changed` / `_lapsed` | recurring | forecast, nudges |
| `balance.updated` | accounts | forecast, nudges |
| `forecast.updated` | forecast | budget, nudges |
| `free_to_spend.updated` | budget | nudges |
| `clock.daily` | scheduler | forecast, nudges |

### 4.3 Ingestion

Sources, all behind one `TransactionSource` adapter interface:

- **Open banking** via a PSD2 account-information aggregator (webhook and/or periodic sync).
- **File import**: CSV, CAMT.053, MT940.
- **Manual entry** (cash, corrections).
- **Push API**: an authenticated endpoint for other systems to post transactions.

Each transaction is normalised to one canonical shape (signed amount in minor units, currency,
booking and value date, counterparty name and account, raw description, provider metadata such as
merchant category code) and the untouched original is kept alongside it.

Deduplication uses the provider's transaction id when present, otherwise a fingerprint of
account + date + amount + counterparty + description. Pending transactions are matched to their
booked counterpart instead of being counted twice.

### 4.4 Enrichment: merchant and category

**Merchant resolution**

1. Clean the descriptor (strip payment-processor prefixes, terminal ids, city codes, card suffixes).
2. Look up the cleaned key – plus counterparty account and creditor id for direct debits – in the
   **merchant registry** (our own table of known merchants with aliases).
3. On a miss, query the external merchant data source and/or the language model once, and store
   the result in the registry. Each unknown descriptor is therefore only paid for once, across
   all users.

A merchant carries: display name, logo, website, default category, parent brand, and whether it
is typically a subscription.

**Categorisation** is a cascade; the first layer that answers with enough confidence wins:

| # | Layer | Example |
|---|---|---|
| 1 | User rule / earlier correction | "Everything from this counterparty is *Childcare*" |
| 2 | Transaction-type rules | Own-account transfer, salary, tax authority, cash withdrawal |
| 3 | Merchant default category | Known supermarket → *Groceries* |
| 4 | Provider hints | Merchant category code, provider's own category |
| 5 | Language-model classification | Unknown descriptor, constrained to the fixed taxonomy |
| 6 | *Uncategorised* | Shown to the user for a one-tap decision |

Every result stores its **source** and **confidence**. The taxonomy is a fixed two-level tree
(e.g. *Housing › Energy*) so that insights stay comparable over time; users can add personal tags
and split a transaction across categories.

Internal transfers between a user's own accounts are detected and excluded from income and
spending totals.

### 4.5 Recurring detection

Runs incrementally whenever a transaction is enriched, per user and per candidate group.

1. **Group** transactions by merchant (or counterparty account) and direction.
2. **Cluster** within the group by amount similarity, so two subscriptions at the same merchant
   become two series.
3. **Fit a cadence**: compare the intervals between occurrences against weekly, four-weekly,
   monthly, quarterly, half-yearly and yearly, with tolerance for weekends and bank holidays.
4. **Score confidence** from number of occurrences, interval regularity and amount stability.
   Three matching occurrences (two for yearly, or one when the merchant is a known subscription
   or a direct-debit mandate exists) are enough to propose a series.
5. **Predict** the next expected date and amount range.

A series has a type (subscription, utility, rent/mortgage, insurance, loan, salary, benefit,
savings transfer …), fixed or variable amount, and a lifecycle: `candidate → active → lapsed →
ended`. Changes are first-class events: **price increase**, **missed payment**, **new series**,
**series ended**, **duplicate service**. Users can confirm, reject, edit or manually add a series.

### 4.6 Forecast and free to spend

**Forecast** produces a dated list of expected cash flows for the coming period, from:

- active recurring series (payments and incomes), with an amount range for variable ones;
- known one-off future items (scheduled transfers, user-entered expectations);
- an estimate of variable day-to-day spending per category, based on the user's own history.

From that it projects the balance day by day, including the lowest point before the next income.

**Free to spend** answers "what can I spend without getting into trouble?":

```
free to spend  =  current spendable balance
               +  expected income before period end
               −  committed payments before period end
               −  reserved for goals and yearly costs
               −  safety buffer
```

The period runs to the next main income (payday-to-payday) by default. It is shown as a total,
as an amount per day, and optionally after subtracting the expected variable essentials such as
groceries. Each term is inspectable, so the number is never a black box.

### 4.7 Nudge engine

A nudge is a message with a reason and, where possible, an action.

```mermaid
flowchart LR
    T[Trigger<br/>event or schedule] --> C[Conditions<br/>on financial state]
    C --> S[Score<br/>relevance · urgency · value]
    S --> G[Guardrails<br/>dedupe · cooldown · quiet hours · daily cap]
    G --> D[Deliver<br/>push · in-app · digest]
    D --> F[Feedback<br/>acted · dismissed · muted]
    F -.-> S
```

- **Rules are declarative** (trigger, conditions, template, priority, cooldown), versioned and
  testable against historical data before going live.
- **Guardrails** prevent fatigue: at most a few pushes per day, less urgent nudges are bundled
  into a digest, and a nudge type that is repeatedly dismissed is automatically toned down.
- **Tone**: factual and calm. The goal is relief, not alarm.
- **Wording** may be polished by a language model, but all numbers and dates are filled in from
  computed data.

The catalogue of nudges is described in [capabilities.md](capabilities.md#4-nudges).

### 4.8 Decision support ("smart decisions")

Three levels, each requiring more trust and explicit consent than the previous one:

| Level | What the system does | Example |
|---|---|---|
| **Inform** | Tells you what it sees | "Your energy bill went up by €18 per month" |
| **Advise** | Proposes a concrete action with the expected effect | "Move €150 to savings now; you still keep €320 free to spend" |
| **Act** | Executes within limits you set | Automatic monthly sweep of surplus to savings |

The first versions cover *Inform* and *Advise* on read-only account access. *Act* requires payment
initiation, which is a separate regulatory step (see section 8).

## 5. Data model

```mermaid
erDiagram
    USER ||--o{ CONNECTION : has
    CONNECTION ||--o{ ACCOUNT : provides
    USER ||--o{ ACCOUNT : owns
    ACCOUNT ||--o{ TRANSACTION : contains
    MERCHANT ||--o{ TRANSACTION : "resolved for"
    CATEGORY ||--o{ TRANSACTION : classifies
    RECURRING_SERIES ||--o{ TRANSACTION : groups
    MERCHANT ||--o{ RECURRING_SERIES : "billed by"
    USER ||--o{ RECURRING_SERIES : has
    RECURRING_SERIES ||--o{ FORECAST_ITEM : predicts
    USER ||--o{ FORECAST_ITEM : has
    USER ||--o{ GOAL : sets
    USER ||--o{ CATEGORY_RULE : defines
    USER ||--o{ NUDGE : receives
```

| Entity | Key attributes |
|---|---|
| `Transaction` | account, amount (minor units, signed), currency, booking/value date, status (pending/booked), raw description, counterparty, merchant, category, category source + confidence, recurring series, original payload |
| `Merchant` | display name, aliases, logo, website, default category, parent brand, subscription flag |
| `Category` | two-level taxonomy; kind (income / expense / transfer); essential vs. discretionary |
| `RecurringSeries` | type, direction, cadence, expected amount (range), next expected date, confidence, status |
| `ForecastItem` | date, amount range, source (series / one-off / estimate), certainty |
| `Goal` | target amount, target date, monthly reservation |
| `Nudge` | type, reason data, priority, state (created / delivered / seen / acted / dismissed) |

Conventions: money is always an integer in minor units with an ISO 4217 currency; timestamps are
UTC and business dates are evaluated in the user's time zone; every row is scoped by `user_id`,
enforced with PostgreSQL row-level security.

## 6. API and clients

- **Contract first.** `packages/api-contract` holds the OpenAPI spec. The TypeScript client and
  the Swift client are generated from it; the backend validates requests and responses against it.
- **Resource groups**: `/accounts`, `/transactions`, `/merchants`, `/categories`, `/recurring`,
  `/forecast`, `/free-to-spend`, `/insights`, `/nudges`, `/goals`, `/imports`, `/connections`.
- **Screen-shaped reads.** A few aggregated endpoints (e.g. `/home`) return everything the first
  screen needs in one round trip.
- **Freshness.** Push notifications for nudges; the apps refetch on foreground and on a silent
  push when new data has been processed.

| | iPhone app | Web app |
|---|---|---|
| Stack | Swift, SwiftUI, Swift Concurrency | Next.js, React, TypeScript |
| Strength | Glanceable and timely | Overview and bulk work |
| Extras | Widgets, Face ID lock, push notifications, small offline cache | Charts, file import, rule management, data export |

Both apps are thin: all financial logic lives in the backend so that numbers are identical
everywhere.

## 7. Technology choices

| Concern | Choice | Reasoning |
|---|---|---|
| Backend language | TypeScript on Node.js | Shares types and tooling with the web app; one language for most of the repo |
| HTTP framework | Fastify | Fast, schema-driven, fits contract-first |
| Database | PostgreSQL | Relational integrity for money, strong aggregation, row-level security |
| Queue / events | PostgreSQL-backed job queue + outbox | No extra infrastructure; transactional with the data |
| Web | Next.js + React | Mature, good data-fetching and charting ecosystem |
| iOS | Native SwiftUI | Best experience for widgets, notifications, biometrics |
| API | REST + OpenAPI 3.1 | Good generators for both TypeScript and Swift |
| Language model | Claude via the Anthropic API | Merchant classification fallback and insight wording |
| Auth | Sign in with Apple + passkeys, short-lived tokens | No passwords to leak |
| Hosting | Managed platform in an EU region: API service, worker service, managed PostgreSQL | Little operations work for a small team |
| Observability | Structured logs, OpenTelemetry traces, error tracking | Pipeline steps must be traceable per transaction |

Alternatives considered: *microservices* (rejected – operational cost without a scaling need);
*React Native for iOS* (rejected – widgets and notification extensions are first-class in native,
and the logic lives in the backend anyway); *GraphQL* (rejected – REST with a few aggregated
endpoints is enough for two clients we control).

## 8. Security, privacy and compliance

- **Data minimisation**: only account-information scope; no card numbers; bank credentials never
  touch our systems (the provider handles bank authentication).
- **Encryption**: TLS everywhere; encryption at rest; provider access tokens additionally
  encrypted at application level.
- **Isolation**: row-level security per user; no cross-user queries outside the shared merchant
  registry, which contains no personal data.
- **Language-model use**: only cleaned merchant descriptors and aggregated figures are sent –
  no names, account numbers or free-text remittance information that may identify a person.
- **GDPR**: explicit consent per bank connection, export of all data, account deletion that
  really deletes, documented retention periods.
- **PSD2**: reading account data requires working through a licensed account-information service
  provider. Initiating payments (the *Act* level) requires a payment-initiation licence or
  partner and strong customer authentication per payment or mandate.
- **App security**: Face ID / passcode lock, tokens in the Keychain, privacy screen in the app
  switcher.
- **Auditability**: append-only audit log of data access and of every automatic decision.

## 9. Quality and testing

- **Golden datasets**: anonymised or synthetic transaction histories with expected categories,
  recurring series and forecasts; every pipeline change is scored against them.
- **Measured quality**: categorisation accuracy, share of uncategorised transactions,
  recurring-detection precision and recall, forecast error, nudge action and dismissal rates.
- **Contract tests** between backend and both clients, generated from the OpenAPI spec.
- **Replay**: because raw transactions are kept, the whole pipeline can be re-run after an
  improvement.

## 10. Open decisions

| # | Decision | Options | Leaning |
|---|---|---|---|
| 1 | Bank-data provider | GoCardless Bank Account Data, Tink, Plaid, Salt Edge | Depends on target countries and pricing |
| 2 | First data source | File import first vs. open banking first | File import first: no licence or contract needed to start |
| 3 | Merchant data | Own registry + language model vs. a commercial enrichment API | Own registry first |
| 4 | Single user vs. multi-tenant | Personal tool vs. product for many users | Build multi-user from the start; it is cheap now and expensive later |
| 5 | Household support | Shared accounts and partners | Later phase |
| 6 | Hosting platform | Any managed EU platform | To be chosen at first deploy |
