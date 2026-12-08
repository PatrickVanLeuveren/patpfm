# patpfm – Personal Finance Management

A monorepo for a Personal Finance Management (PFM) solution: an iPhone app, a web app and a backend.

The system receives financial transactions, categorises them, resolves the merchant behind
each one and detects recurring payment patterns. On top of that it offers:

- **Spending insight** – where did my money go?
- **Outlook** – which payments and incomes are coming up?
- **Free to spend** – what can I safely spend until my next income?
- **Nudges** – timely, relevant messages based on events and the financial situation.

## Documentation

| Document | Contents |
|---|---|
| [docs/architecture.md](docs/architecture.md) | System architecture, data model, processing pipeline, technology choices |
| [docs/capabilities.md](docs/capabilities.md) | What the product can do for the user, and the phased roadmap |

## Repository layout

```
apps/
  backend/         TypeScript modular monolith (API + worker)
  web/             Next.js web app
  ios/             SwiftUI iPhone app
packages/
  api-contract/    OpenAPI spec → generated TypeScript and Swift clients
  domain/          Shared TypeScript domain types (money, categories, periods)
  design-tokens/   Shared colours/typography for web and iOS
docs/              Architecture and capability descriptions
```

## Status

Architecture and capability description only. No application code yet – see the roadmap in
[docs/capabilities.md](docs/capabilities.md#roadmap).
