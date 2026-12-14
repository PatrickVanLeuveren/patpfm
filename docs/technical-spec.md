# Technical specification

How the requirements in [functional-spec.md](functional-spec.md) are realised. The overview and
the reasoning behind the main choices are in [architecture.md](architecture.md).

This is the design. A first version is built; it follows this specification where the table
below says so and is described in [architecture.md, section 11](architecture.md#11-the-first-version-as-built)
and [api.md](api.md). Figures marked *target* are proposed and need to be confirmed and then
proven by load tests.

| Section | In the first version |
|---|---|
| 1 Runtime components | One process instead of three; no Kafka, Redis or push service |
| 2 Kafka | Not connected. The same records are accepted over HTTP and applied with the same rules (idempotent, any order); events go to the `outbox` table |
| 3 Data model | Built as specified, with only the default partition of `transaction` in use; the tables added since are in [database.md](database.md#tables-added-by-the-first-version) |
| 4 Fast spending insights | Rollups built and updated in the same transaction; no reconciliation job |
| 5 Custom calculations | Model, block catalogue, validation, references between calculations, named outputs and history for free to spend are built. Graphs are interpreted, not compiled to SQL; no result cache with dependency tracking; no parameters, table or series results |
| 6 Nudge rules | Event and scheduled rules with a condition on a calculation, a message with placeholders and a live test; delivery to the in-app inbox. No versions, back-test over history, guardrails beyond once-per-subject, push or digest |
| 7 Batch loading | An upload endpoint that runs the live path with events switched off; no staging tables |
| 8 API surface | The endpoints in [api.md](api.md); no OpenAPI contract or generated clients |
| 9 Performance targets | Not load-tested; measurements at small scale are in [scaling-analysis.md](scaling-analysis.md) |
| 10 Security and privacy | Password sign-in with a session cookie, filtering on `user_id`; the rest is open |
| 11 Observability | The run log and the Reporting page; no metrics or tracing |
| 12 Testing | Unit tests of the core logic in CI |

## 1. Runtime components

One TypeScript codebase (`apps/backend`), deployed as three process types that scale independently:

| Process | Does | Scales on |
|---|---|---|
| `api` | REST API for the apps and the admin section; bulk-load and file upload endpoints | Request rate |
| `stream` | Kafka consumers: live transactions, categories, backfill, internal domain events | Consumer lag, partitions |
| `worker` | Scheduled rule evaluation, batch-load finalisation, reconciliation, notification delivery | Queue depth |

Infrastructure: PostgreSQL 16+ (the images run 19) (system of record, rollups, job queue, outbox), Apache Kafka with
a schema registry (inbound streams and internal event backbone), Redis (optional, hot result
cache and rate limits), Apple Push Notification service.

## 2. Kafka

### 2.1 Topics

| Topic | Direction | Key | Content | Retention |
|---|---|---|---|---|
| `pfm.transactions.v1` | in | account reference | Live transaction records | 7 days |
| `pfm.transactions.backfill.v1` | in | account reference | Historical records for onboarding | 7 days |
| `pfm.transaction-categories.v1` | in | transaction id | Category per transaction | 7 days |
| `pfm.direct-debits.v1` | in | account reference | Direct debits announced by a creditor (an invoice), before collection | 7 days |
| `pfm.payment-orders.v1` | in | account reference | Payment orders scheduled by the user, once or repeating | compacted |
| `pfm.transfer-requests.v1` | out | user id | A transfer between the user's own accounts that the app asks for; see [transfer-requests.md](transfer-requests.md) | delete, 7 days |
| `pfm.transfer-results.v1` | in | user id | Outcome of a transfer request: accepted, executed, rejected or failed | delete, 7 days |
| `pfm.merchants.v1` | in | merchant name | Merchant data: name, logo, website, location, statement texts | compacted |
| `pfm.events.v1` | internal / out | user id | Domain events (see 2.5) | 7 days |
| `pfm.<topic>.dlq` | internal | original key | Records that failed, with error headers | 30 days |

Live and backfill are separate topics with separate consumer groups, so a two-year load can never
delay live transactions (BL-7).

### 2.2 Record format

Avro with a schema registry, backward-compatible evolution only. (JSON Schema is an acceptable
alternative if the producers require it; the consumer is written against an internal type and a
thin decoder.)

**Transaction record**

| Field | Type | Notes |
|---|---|---|
| `transactionId` | string | Unique per producer; idempotency key |
| `accountRef` | string | External account reference, e.g. IBAN; matched to `account.external_ref` |
| `operation` | enum | `UPSERT`, `REVERSE` |
| `status` | enum | `PENDING`, `BOOKED` |
| `amount` | long | Minor units, signed (negative = outgoing) |
| `currency` | string | ISO 4217 |
| `bookingDate` / `valueDate` | date | |
| `executedAt` | timestamp? | When known |
| `counterpartyName` / `counterpartyAccount` | string? | |
| `description` | string | Raw remittance / descriptor |
| `merchantCategoryCode` | string? | Card transactions |
| `creditorId` / `mandateId` | string? | Direct debits |
| `balanceAfter` | long? | Minor units |
| `category` | Category? | Optional inline category, same shape as below |
| `producedAt` | timestamp | |

**Category record**

| Field | Type | Notes |
|---|---|---|
| `transactionId` | string | The transaction it applies to |
| `scheme` | string | Code list, e.g. `pfm` (our taxonomy) or an external scheme |
| `code` | string | Category code within the scheme |
| `confidence` | float? | 0–1 |
| `sourceSystem` | string | Who decided |
| `decidedAt` | timestamp | Used to keep only the latest |

### 2.3 Consumption guarantees

- **At-least-once delivery, idempotent effects.** Offsets are committed only after the database
  transaction commits. The upsert on `(source, external_id)` makes redelivery harmless (TX-1).
- **Ordering.** Per account for transactions (key = account reference). The category stream is
  keyed differently, so no ordering between the two streams is assumed (see 2.4).
- **Micro-batching.** The consumer processes up to 500 records or 100 ms per batch in one
  database transaction; set-based SQL keeps the cost per record low.
- **Poison records.** Validation or mapping failures go to the DLQ with error headers; the
  partition continues (TX-4). Transient failures are retried with backoff; the consumer pauses the
  partition instead of dropping data.
- **Unknown account.** Records are stored in `parked_transaction` and released when a matching
  account is registered, or expire after a configurable period (AM-8).
- **Client library.** Confluent's JavaScript client (librdkafka-based).

### 2.4 Applying streamed categories

```mermaid
flowchart TB
    C[Category record] --> M{Scheme + code<br/>mapped?}
    M -- no --> U[Record unmapped code<br/>for admin · keep raw]
    M -- yes --> T{Transaction<br/>known?}
    T -- no --> P[Store in<br/>pending_category]
    T -- yes --> R{Outranks current<br/>category source?}
    R -- no --> K[Keep as alternative<br/>on the transaction]
    R -- yes --> A[Apply · adjust rollups<br/>emit transaction.recategorised]
    N[Transaction ingested] --> L{pending_category<br/>exists?}
    L -- yes --> A
```

- A category that arrives first waits in `pending_category` (keyed by transaction id, 30-day
  expiry); ingestion checks that table, so the result is the same in any arrival order (CA-5).
- Only the latest `decidedAt` per transaction and source is applied.
- Source ranking (CA-7), highest first: `user`, `user_rule`, `external`, `system`. A configuration
  flag swaps `external` and `system`.
- The external category that was not applied is still stored, which gives a continuous
  comparison of our own categorisation against the stream.

### 2.5 Internal domain events

Modules publish events through a transactional outbox: the event row is written in the same
database transaction as the state change, and a relay publishes it to `pfm.events.v1`, keyed by
user id. Consumers therefore see a user's events in order and can scale by partition.

| Event | Producer | Consumers |
|---|---|---|
| `transaction.ingested` | ingestion | enrichment |
| `transaction.enriched` | enrichment | recurring, nudges |
| `transaction.recategorised` | enrichment | recurring, nudges |
| `balance.updated` | accounts | forecast, nudges |
| `recurring.series_detected` / `_changed` / `_missed` / `_ended` | recurring | forecast, nudges |
| `forecast.updated` | forecast | budget, nudges |
| `free_to_spend.updated` | budget | nudges |
| `calculation.result_changed` | calculations | nudges |
| `batch_load.completed` | ingestion | recurring, forecast, nudges |
| `nudge.created` | nudges | delivery channels |
| `account.refresh_requested` / `account.consent_renewed` | accounts | the service that reads accounts at other banks (PSD2) |

The current build writes `free_to_spend.updated`, `recurring.series_detected` / `_ended` / `_missed` and
`nudge.created`, `account.refresh_requested` and `account.consent_renewed` to the outbox; the Reporting screen lists them and stands in for the relay. The
other events in the table are not produced yet.

Every event carries `historical: boolean`. Rollups and calculations treat historical events like
any other; the nudge engine ignores them (BL-5).

## 3. Data model

PostgreSQL. The full structure with diagrams is in [database.md](database.md) and the draft DDL in
`apps/backend/db/schema.sql`. All user data carries `user_id` and is protected by row-level security. Money is
`bigint` minor units plus a currency code.

### 3.1 Core tables

| Table | Purpose / notable columns |
|---|---|
| `app_user` | id, external_ref, role, status, locale, time_zone, base_currency |
| `consent` | user, source/purpose, granted_at, withdrawn_at |
| `device` | user, push token, platform, last_seen |
| `account` | user, external_ref (unique per user, so both holders of a joint account have it), type, currency, name, flags (insights / free_to_spend / nudges), status, balance, balance_at |
| `category` | id, parent_id, `path` (ltree), level, kind (income/expense/transfer), essential, owner (null = system) |
| `category_mapping` | scheme, code → category_id |
| `merchant` | id, display_name, logo, website, default_category, parent_merchant, is_subscription |
| `merchant_alias` | cleaned descriptor / counterparty account / creditor id → merchant |
| `transaction` | see 3.2 |
| `transaction_split` | transaction, category, amount |
| `transaction_raw` | transaction, original payload (compressed) |
| `pending_category`, `parked_transaction` | Out-of-order and unknown-account holding areas |
| `category_rule` | user, match criteria, category |
| `recurring_series` | user, merchant, type, cadence, expected amount range, next_expected, confidence, status |
| `forecast_item` | user, date, amount range, source, certainty |
| `goal` | user, name, optional category, target, start date, target date, balance, start balance, monthly reservation, last milestone |
| `calculation`, `calculation_version`, `calculation_result`, `calculation_dependency` | see section 5 |
| `nudge_rule`, `nudge_rule_version`, `nudge`, `nudge_feedback`, `rule_schedule` | see section 6 |
| `batch_load` | user, source, state, counts, started/finished |
| `outbox`, `audit_log` | Event relay; append-only audit trail |

### 3.2 `transaction`

Columns: `id`, `user_id`, `account_id`, `source`, `external_id`, `status`, `amount`, `currency`,
`booking_date`, `value_date`, `counterparty_name`, `counterparty_account`, `description`,
`merchant_id`, `category_id`, `category_source`, `category_confidence`, `external_category_id`,
`recurring_series_id`, `is_internal_transfer`, `is_historical`, `tags`, `created_at`, `updated_at`.

- The idempotency key `(user_id, source, external_id)` lives in a separate, unpartitioned table
  `transaction_key`, because uniqueness cannot be enforced across monthly partitions.
- Partitioned by month on `booking_date`; primary index `(user_id, booking_date desc)`;
  secondary indexes on `(user_id, category_id, booking_date)` and `(user_id, merchant_id, booking_date)`.

### 3.3 Category tree

Categories are a tree of up to four levels. Each category stores its full `path`
(e.g. `living.housing.energy.electricity`). "This category and everything below it" is a single
indexed prefix match, and each rollup row also stores the ancestor ids per level (`cat_l1` …
`cat_l4`), so grouping at any level needs no join or recursion (IN-1).

Moving a category in the tree is an administrative operation that rewrites the affected rollup
rows in a background job.

## 4. Fast spending insights

### 4.1 Rollups

Insight queries never scan the ledger. Two rollup tables are maintained:

| Table | Grain | Measures |
|---|---|---|
| `spend_daily` | user × account × day × category (leaf) × merchant × direction × currency | `amount_sum`, `txn_count` |
| `spend_monthly` | user × account × month × category (leaf) × merchant × direction × currency | `amount_sum`, `txn_count`, `amount_max` |

Both carry `cat_l1..cat_l4`. Internal transfers are excluded at write time.

**Maintenance.** Rollups are updated in the same database transaction as the ledger change, as a
delta upsert: a new transaction adds its amount; a recategorisation, merchant correction, update
or reversal subtracts from the old key and adds to the new one. Rollups are therefore always
consistent with the ledger – no refresh lag (CA-12). Within a consumer micro-batch the deltas are
aggregated first, so a batch results in one upsert statement.

**Reconciliation.** A nightly job recomputes rollups for a rotating sample of users and for every
user with changes that day, compares them with the ledger, repairs and alerts on any difference.

### 4.2 Query routing

| Question | Served from |
|---|---|
| Totals by category level / merchant over whole months | `spend_monthly` |
| Ranges with partial months, daily or weekly series, pay periods | `spend_monthly` for whole months + `spend_daily` for the edges |
| Filters not in the rollup (text, amount range, tag) and transaction lists | `transaction` via `(user_id, booking_date)` index |

A user's two years of history is at most a few thousand `spend_monthly` rows, read by index in a
single range scan. Responses carry an ETag derived from a per-user data version, so unchanged
data is not resent to the apps.

### 4.3 Insight API

`GET /insights/spending?from&to&groupBy=category|merchant|period&level=1..4&parent=<category>&granularity=day|week|month|payperiod&accounts&direction&compare=previous|average|lastYear`

Returns groups with total, count, share and optional comparison values. Drill-down is the same
call with `parent` set and `level` one deeper.

### 4.4 Scaling path

PostgreSQL rollups are sufficient for the sizing assumption. If cross-user analytics or much
larger volumes are needed, the same rollup model moves to a columnar store (e.g. ClickHouse) fed
from `pfm.events.v1`, without changing the API.

## 5. Custom calculations

> What is built today is described in [calculations.md](calculations.md); this chapter is the design.

### 5.1 Model

A calculation is a typed, acyclic graph of nodes, stored as JSON. The visual editor is a direct
rendering of that graph; there is no separate formula language to keep in sync.

```json
{
  "name": "Car costs per month (12-month average)",
  "output": "n4",
  "parameters": [{ "name": "months", "type": "number", "default": 12 }],
  "nodes": [
    { "id": "n1", "type": "source.transactions", "params": { "direction": "out" } },
    { "id": "n2", "type": "filter.category", "inputs": ["n1"],
      "params": { "categories": ["transport.car"], "includeDescendants": true } },
    { "id": "n3", "type": "aggregate", "inputs": ["n2"],
      "params": { "fn": "sum", "window": { "kind": "rolling_months", "count": { "param": "months" } } } },
    { "id": "n4", "type": "math.divide", "inputs": ["n3", { "param": "months" }] }
  ]
}
```

**Value types**: `TransactionSet`, `Money`, `Number`, `Percentage`, `Boolean`, `Date`,
`Series<T>` (a value per period), `Table<T>` (a value per group). Every node declares its input
and output types; the editor and the backend use the same validator (shared in `packages/domain`).

**Node catalogue**

| Group | Nodes |
|---|---|
| Sources | `source.transactions`, `source.balance`, `source.recurring`, `source.forecast`, `source.free_to_spend`, `source.calculation` (another calculation), `source.event` (only inside a rule condition) |
| Filters | `filter.category`, `filter.merchant`, `filter.account`, `filter.direction`, `filter.amount`, `filter.tag`, `filter.text` |
| Time | `window.period` (month, pay period, quarter, year, year-to-date), `window.rolling`, `window.fixed`, `window.shift` |
| Aggregation | `aggregate` (sum, count, avg, min, max, median) with optional `groupBy` period / category level / merchant / account |
| Math | add, subtract, multiply, divide, percentage, round, abs, min, max |
| Logic | compare, and, or, not, if |
| Values | constant, parameter |

Added after review (see [configuration-reference.md](configuration-reference.md)): `source.projected_balance`,
`source.period_facts`, `filter.recurring`, `filter.category_attribute`, series/table nodes (`series.pick`,
`series.summarise`, `series.change`, `series.moving_average`, `table.share`, `table.top`), `logic.has_value`,
`logic.otherwise`, `math.days_between`. Every value can be *null* ("no value") and carries a
`limitedHistory` flag; nodes propagate both.

**References.** `source.calculation` stores the calculation id and parameter bindings, not a
version: it resolves to the active version at compile time. Activating a new version recompiles
its dependants; activation is refused when the output type or parameter set changes while
dependants exist. Cycle detection runs over the reference graph on save.

**Limits**: 100 nodes, depth 20, no cycles (also across `source.calculation` references),
at most three nested calculation references.

### 5.2 Evaluation

```mermaid
flowchart LR
    G[Graph JSON] --> V[Validate<br/>types · cycles · limits]
    V --> P[Plan<br/>fold constants · merge filters<br/>choose data source]
    P --> S[Compile<br/>parameterised SQL]
    S --> X[Execute<br/>rollups or ledger]
    X --> R[(calculation_result)]
```

- **Compile, don't interpret.** A graph is compiled once per version into one parameterised SQL
  statement (occasionally a few, for series/table outputs). User input never becomes SQL text:
  node parameters are bound values, node types map to fixed SQL fragments.
- **Rollup first.** The planner routes a `source → filter → aggregate` chain to `spend_monthly` /
  `spend_daily` whenever the filters are on rollup dimensions (category, merchant, account,
  direction, period) – which covers the large majority of calculations. Only text, tag and
  amount-range filters fall back to the indexed ledger, restricted to the user and window.
- **Safety.** Statement timeout of 2 s, row-level security, read-only role.

### 5.3 Keeping results fast and fresh

- **Dependency footprint.** At save time the planner derives what a calculation depends on:
  sources, category subtrees, merchants, accounts, and whether it is time-dependent. This is stored
  in `calculation_dependency`.
- **Result cache.** `calculation_result` holds the latest value per (user, calculation version,
  parameter set) with the data version it was computed at.
- **Eager vs. lazy.** Calculations that are pinned to a home screen or referenced by an active
  nudge rule are *eager*: when a change touches their footprint, they are recomputed right after
  the transaction is processed, and `calculation.result_changed` is emitted if the value differs.
  All other calculations are *lazy*: marked stale and recomputed on next read.
- **Time roll-over.** Time-dependent results are invalidated at the period boundary in the user's
  time zone.
- **Live preview.** `POST /calculations/preview` evaluates an unsaved graph, returning the value
  of every node; the editor debounces calls. With `example` it evaluates the graph for an example
  person who exists only inside a rolled-back transaction, with the amount of bank data chosen.

### 5.4 History

A calculation with `track_history` writes a row to `calculation_history` whenever an eager
recomputation yields a different value: previous value, new value, and the cause – the type and
reference of the domain event that triggered the recomputation (a transaction, a recurring series,
a missed forecast item, a period roll-over, a settings change). Because one user's events are
processed in order, each change is attributed to exactly one cause. The same data is put on the
`calculation.result_changed` event. History is kept per period in full and thinned to one point
per day after 13 months.

Free to spend is the system calculation `sys.free_to_spend` with history on; the `budget` module
shrinks to its settings, the goals and the grace-period handling of missed forecast items.

### 5.5 Placements and the screen endpoint

`screen_placement` stores which calculation is shown in which slot, for whom, how, and with which
parameter bindings (fixed, `context.*`, or user-controlled). `GET /screens/{screen}` merges system
and user placements, resolves each to a result (cache for eager calculations; on-request
evaluation from rollups for context-bound ones, cached for 60 s per context) and returns layout,
typed values and display hints in one response with an ETag on the user's data version. A placed
calculation is eager for that user. Slots and their context fields are declared in
`packages/domain`; the full description is in [calculations-in-screens.md](calculations-in-screens.md).

### 5.6 Editor

Web app, built on a node-graph canvas library (React Flow). The palette, validation messages and
type colours are generated from the node catalogue served by `GET /calculations/node-types`, so
adding a node type on the backend makes it appear in the editor. The iPhone app renders results
and parameter controls only.

## 6. Nudge rules

### 6.1 Rule model

```json
{
  "name": "Eating out above usual",
  "scope": "system",
  "audience": { "segment": "all" },
  "trigger": { "type": "event", "event": "transaction.enriched",
               "filter": { "direction": "out", "categoryUnder": "leisure.eating_out" } },
  "condition": {
    "output": "c3",
    "nodes": [
      { "id": "c1", "type": "source.calculation", "params": { "ref": "sys.eating_out_this_month" } },
      { "id": "c2", "type": "source.calculation", "params": { "ref": "sys.eating_out_12m_avg" } },
      { "id": "c3", "type": "logic.compare", "inputs": ["c1", "c2"], "params": { "op": ">" } }
    ]
  },
  "message": {
    "en": { "title": "Eating out", "body": "You've spent {{c1}} this month, {{c1 - c2}} more than usual." },
    "nl": { "title": "Uit eten", "body": "Je hebt deze maand {{c1}} uitgegeven, {{c1 - c2}} meer dan normaal." }
  },
  "action": { "type": "open", "target": "insights/category/leisure.eating_out" },
  "delivery": { "channels": ["push", "inbox"], "priority": 40,
                "cooldown": { "per": "user", "duration": "P14D" }, "expiresAfter": "P3D" }
}
```

- **Trigger** is `event` (with a cheap filter on event fields) or `schedule` (cron expression in
  the user's time zone, or a relative moment: `before_next_income`, `before_expected_payment`,
  `after_income`, with an offset).
- **Condition** is a calculation graph whose output is `Boolean`. It uses the same node catalogue
  and compiler as section 5, plus `source.event` for fields of the triggering event. Core data and
  custom calculations are therefore available in exactly the same way (NR-6, NR-7).
- **Message** placeholders refer to node ids or event fields; values are formatted per locale.
  All numbers come from evaluated nodes.
- **Firing mode** is `level` (fire whenever true) or `edge` (fire when the condition becomes true).
  Edge mode keeps the last outcome per user and subject in `nudge_rule_user_state`.
- **Calculation references** in the condition and the message may bind calculation parameters to
  event fields (e.g. `merchant = event.merchantId`). Results for event-bound parameters are
  computed at evaluation time and are not kept eager.
- **Lifecycle**: `draft → testing → active → paused → archived`, with immutable versions (NR-15).
- **Scope**: `system` (administrator, with audience) or `personal` (owner only). Personal rules
  can reference the owner's calculations; system rules can reference system calculations.

### 6.2 Event-triggered evaluation

```mermaid
flowchart LR
    E[Domain event<br/>pfm.events.v1] --> H{historical?}
    H -- yes --> X[skip]
    H -- no --> I[Rule index<br/>by event type]
    I --> F[Trigger filter<br/>in memory]
    F --> C[Evaluate condition<br/>cached calculations]
    C --> G[Guardrails<br/>cooldown · cap · quiet hours]
    G --> N[Create nudge<br/>render message]
    N --> D[Deliver<br/>push · inbox · digest]
```

- Active rules are held in memory in each `stream` process, indexed by event type, refreshed on
  rule changes.
- The trigger filter discards most events without touching the database.
- Conditions mostly read eager calculation results that were just refreshed for this event
  (section 5.3), so evaluation is a few key lookups. The consumer processes a user's events in
  order, so the condition sees the state including the triggering transaction.
- All rules matching one event are evaluated together; identical sub-graphs are evaluated once.

### 6.3 Scheduled evaluation

- A scheduler in the `worker` process materialises due evaluations into `rule_schedule`
  (rule × time-zone bucket for cron triggers; rule × user × moment for relative triggers, derived
  from forecast items and refreshed on `forecast.updated`).
- **System rules are evaluated set-based**: the compiled condition runs as one SQL statement over
  a chunk of users (e.g. 5,000) and returns only the users for whom it is true. A daily rule over
  a million users is a few hundred statements, not a million evaluations.
- Personal rules are evaluated per user in batches.
- Evaluations are idempotent on (rule version, user, scheduled moment).

### 6.4 Guardrails and delivery

- Cooldown and de-duplication keys per rule; global per-user daily push cap; quiet hours in the
  user's time zone; lower-priority nudges overflow into the digest (NR-11).
- Dismissal feedback lowers a rule's effective priority for that user.
- Delivery through APNs (push) and the in-app inbox; delivery, open, action and dismissal are
  recorded per nudge for the statistics in NR-14.

### 6.5 Testing a rule

`POST /nudge-rules/{id}/backtest` replays the rule over a period of history for the user (personal)
or a sample of users (system): event triggers are replayed from the ledger, schedule triggers are
simulated per day. The result lists when the rule would have fired, with the rendered message.
Nothing is delivered (NR-10).

## 7. Batch loading

Two years for one user is up to ~20,000 transactions. The bulk path reuses the same logic as the
live path but in set-based form and with a different ordering of steps.

```mermaid
flowchart LR
    A[Backfill topic · bulk API · file] --> B[Stage<br/>COPY into staging table]
    B --> C[Deduplicate<br/>against ledger]
    C --> D[Enrich set-based<br/>distinct descriptors once]
    D --> E[Insert ledger<br/>+ build rollups in bulk]
    E --> F[Recurring detection<br/>once, full history]
    F --> G[Forecast · free to spend<br/>eager calculations]
    G --> H[batch_load.completed]
```

- **Entry points** (BL-2): the backfill topic with `batchId` and an end-of-batch marker in the
  headers; `POST /batch-loads` with a newline-delimited JSON or CSV body; file upload. All three
  write to the same staging table.
- **Enrichment per distinct descriptor.** 20,000 transactions typically contain a few hundred
  distinct merchants; each is resolved once. Unknown descriptors go to the language model in
  batches, asynchronously; affected transactions are recategorised when the answers arrive.
- **Rollups are built with one aggregate statement** from the staged data instead of row deltas.
- **Recurring detection, forecast and calculations run once** at the end, not per transaction.
- **All rows and events are flagged historical**, so no event nudges fire. `batch_load.completed`
  may trigger a single onboarding nudge (BL-5).
- **Progress** is tracked in `batch_load` (received, staged, enriched, finalised) and exposed at
  `GET /batch-loads/{id}` (BL-3).
- **Re-runnable**: the idempotency key makes a repeated batch a no-op (BL-6).
- **Isolation**: separate topic, consumer group and worker queue with its own concurrency limit (BL-7).

## 8. API surface

REST, described in OpenAPI 3.1 (`docs/openapi.yaml`); the requests and answers of the routes in
`packages/api-contract` are written there as schemas and copied into that file. Main resource groups:

| Group | Endpoints (summary) |
|---|---|
| Identity | `/auth/*`, `/me`, `/me/sessions`, `/me/devices`, `/me/consents`, `/me/export`, `DELETE /me` |
| Accounts | `/accounts` CRUD, `/accounts/{id}/archive`, `/accounts/{id}/settings` |
| Transactions | `/transactions` (list, search, manual create), `/transactions/{id}` (category, merchant, split, tags) |
| Categories | `/categories` (tree), `/category-rules` |
| Merchants | `/merchants/{id}`, `/merchants/{id}/transactions` |
| Recurring | `/recurring` CRUD + confirm / reject / pause |
| Insights | `/insights/spending`, `/insights/summary` |
| Outlook | `/forecast`, `/free-to-spend` |
| Calculations | `/calculations` CRUD, `/calculations/{id}/result`, `/calculations/preview`, `/calculations/node-types`, `/calculations/{id}/pin` |
| Nudges | `/nudges` (inbox), `/nudges/{id}/feedback`, `/nudge-rules` CRUD, `/nudge-rules/{id}/activate`, `/pause`, `/backtest` |
| Batch | `/batch-loads`, `/batch-loads/{id}`, `/imports` (files) |
| Admin | `/admin/users`, `/admin/categories`, `/admin/category-mappings`, `/admin/calculations`, `/admin/nudge-rules`, `/admin/dlq`, `/admin/audit-log` |
| Screens | `/screens/{screen}` – slots, placements and resolved calculation results in one call; `/placements` CRUD; `/admin/placements` |

Authorisation: role-based (`user`, `administrator`) at the API, row-level security in the
database. Administrator access to a user's financial data requires an active, logged support grant.

## 9. Performance targets

| Measure | Target |
|---|---|
| Live transaction: Kafka record → enriched and visible in the API | p95 < 2 s |
| Live transaction → event-triggered nudge handed to APNs | p95 < 5 s |
| Streamed category → reflected in insights and calculations | p95 < 2 s |
| Sustained ingest throughput | 500 records/s, with headroom by adding partitions and `stream` instances |
| Batch load of two years (20,000 transactions) for one user → fully usable | < 2 min; first insights < 30 s |
| Concurrent batch loads | 50 users at once without affecting live targets |
| Insight query (category level or merchant, up to 24 months) | p95 < 100 ms server-side |
| Calculation, cached result | p95 < 30 ms |
| Calculation, recompute on rollups | p95 < 150 ms |
| Calculation, recompute on ledger (text / amount / tag filters) | p95 < 500 ms |
| Editor live preview | p95 < 300 ms |
| `/home` | p95 < 200 ms |
| Scheduled system rule over 1 million users | < 10 min |

## 10. Security and privacy

- TLS for Kafka (mutual TLS or SASL) with per-topic access control; the service account can only
  read the inbound topics and read/write its own.
- Encryption at rest; raw payloads compressed and encrypted at application level.
- Row-level security on every user table; read-only database role for calculation and rule queries.
- Calculation and rule graphs are data, never code: no user-supplied SQL or scripts are executed.
- Language-model calls contain cleaned merchant descriptors only.
- Audit log for administrator actions, support grants, rule activations and data exports.
- Deleting a user removes ledger, rollups, results and nudges, and tombstones compacted keys where applicable.

## 11. Observability and operations

- Metrics: consumer lag per topic, processing latency per pipeline stage, DLQ depth, parked
  records, unmapped category codes, rollup reconciliation differences, calculation evaluation
  time by data source, rule evaluations / fires / deliveries, batch-load durations.
- Tracing: one trace per transaction from Kafka record to delivered nudge (trace id propagated
  through the outbox and event headers).
- Admin tooling: inspect and replay DLQ records; replay enrichment for a user or period (raw
  payloads are kept); rebuild rollups for a user.

## 12. Testing

- **Contract tests** for the Avro schemas and the OpenAPI spec, against both clients.
- **Golden datasets**: synthetic two-year histories with expected categories, recurring series,
  rollups, calculation results and rule firings.
- **Property tests**: any sequence of inserts, updates, recategorisations and reversals leaves
  rollups equal to a full recomputation; any arrival order of transaction and category records
  gives the same end state.
- **Calculation compiler**: every node type tested against a reference in-memory interpreter.
- **Load tests** for each target in section 9, run in CI on a schedule.

## 13. Open technical decisions

| # | Decision | Options | Leaning |
|---|---|---|---|
| 1 | Record format on Kafka | Avro, JSON Schema, Protobuf | Avro; follow the producers if they already have a standard |
| 2 | Source of users and accounts | Managed here, provisioned by API, or streamed | Managed here + provisioning API |
| 3 | Rank of streamed category vs. own categorisation | External above / below system | External above system, configurable |
| 4 | Result cache | PostgreSQL table only, or Redis in front | PostgreSQL first; add Redis only if targets are missed |
| 5 | Analytics store | PostgreSQL rollups, or columnar store | PostgreSQL rollups |
| 6 | Kafka platform | Managed service or existing company cluster | Depends on where the producers live |
