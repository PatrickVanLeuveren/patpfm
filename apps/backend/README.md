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

Status: not yet implemented.
