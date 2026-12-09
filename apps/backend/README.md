# apps/backend

The PFM backend: a TypeScript modular monolith that runs as three processes from one codebase.

- **api** – REST API (described by `packages/api-contract`) for the iOS and web apps, plus bulk-load and file upload.
- **stream** – Kafka consumers: live transactions, categories, backfill and internal domain events.
- **worker** – scheduled rule evaluation, batch-load finalisation, reconciliation, notification delivery.

Planned module layout (see [docs/architecture.md](../../docs/architecture.md)):

```
src/
  modules/
    identity/        users, roles, sessions, consent
    accounts/        accounts, settings, balances
    ingestion/       Kafka consumers, batch load, file import, dedup
    enrichment/      merchant resolution, categorisation, streamed categories
    ledger/          transactions and spending rollups
    recurring/       recurring-series detection
    forecast/        upcoming payments/incomes, balance projection
    budget/          free-to-spend, goals, buffers
    insights/        aggregated spending queries
    calculations/    graph validation, SQL compiler, result cache
    nudges/          rule management, evaluation, delivery, feedback
    admin/           taxonomy, mappings, system rules, DLQ, audit
  platform/          db, kafka, outbox, jobs, config, observability
  api.ts  stream.ts  worker.ts
```

Status: first version. One process (`src/index.ts`) serves the API and the web app; the split into
`api`, `stream` and `worker` follows when Kafka is connected.

| File | Role |
|---|---|
| `src/ledger.ts` | Ingestion: duplicate check, enrichment, ledger insert, rollup update, re-categorisation |
| `src/enrich.ts` | Descriptor cleaning, merchant recognition, categorisation |
| `src/recurring.ts` | Recurring pattern detection |
| `src/forecast.ts` | Predicted payments and incomes, day-to-day spending level |
| `src/budget.ts` | Free to spend (`sys.free_to_spend`), its history, balance projection |
| `src/calc.ts`, `src/calcdata.ts` | Calculation engine: block catalog, type rules, graph evaluation; data blocks read from the database |
| `src/nudges.ts` | Nudge rules: validation, condition graph, firing (edge or level, quiet period), message rendering, default rules |
| `src/seed.ts`, `src/reference.ts` | Demo transactions; categories and merchants |
| `src/api.ts`, `src/auth.ts` | REST endpoints ([docs/api.md](../../docs/api.md)) and sign-in |

`pnpm test` runs the unit tests of the detection, prediction and free-to-spend logic.
