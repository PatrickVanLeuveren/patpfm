# apps/backend

The PFM backend: a TypeScript modular monolith that runs as two processes from one codebase.

- **api** – HTTP API (REST, described by `packages/api-contract`) for the iOS and web apps, plus webhooks from bank-data providers.
- **worker** – asynchronous pipeline: ingestion, enrichment, recurring detection, forecasting, nudges.

Planned module layout (one folder per bounded context, see [docs/architecture.md](../../docs/architecture.md)):

```
src/
  modules/
    identity/        users, sessions, consent
    accounts/        accounts, balances, bank connections
    ingestion/       provider adapters, file import, dedup
    enrichment/      merchant resolution + categorisation
    recurring/       recurring-series detection
    forecast/        upcoming payments/incomes, balance projection
    budget/          free-to-spend, goals, buffers
    insights/        spending analytics
    nudges/          rule engine, delivery, feedback
  platform/          db, queue, events, config, observability
  api.ts             HTTP entrypoint
  worker.ts          job/event entrypoint
```

Status: not yet implemented.
