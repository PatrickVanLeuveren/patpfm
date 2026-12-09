# patpfm – Personal Finance Management

A monorepo for a Personal Finance Management (PFM) solution: an iPhone app, a web app and a backend.

The system receives financial transactions over Kafka (and in batch for onboarding), categorises them, resolves the merchant behind
each one and detects recurring payment patterns. On top of that it offers:

- **Spending insight** – where did my money go?
- **Outlook** – which payments and incomes are coming up?
- **Free to spend** – what can I safely spend until my next income?
- **Nudges** – timely, relevant messages from configurable rules, fired by events or on a schedule.
- **Custom calculations** – your own financial calculations, built visually and usable in nudge rules.

## Documentation

| Document | Contents |
|---|---|
| [docs/capabilities.md](docs/capabilities.md) | What the product can do for the user, and the phased roadmap |
| [docs/functional-spec.md](docs/functional-spec.md) | Numbered functional requirements |
| [docs/technical-spec.md](docs/technical-spec.md) | Kafka contracts, data model, calculation and rule engines, performance targets |
| [docs/configuration-reference.md](docs/configuration-reference.md) | Every option for building calculations and nudge rules, and how they refer to each other |
| [docs/calculations-in-screens.md](docs/calculations-in-screens.md) | How shared and personal calculations are shown in screens of the web and iPhone app |
| [docs/examples.md](docs/examples.md) | Worked examples: significant spending changes per category; free to spend tracked over time |
| [docs/database.md](docs/database.md) | Database structure with diagrams; draft DDL in `apps/backend/db/schema.sql` |
| [docs/architecture.md](docs/architecture.md) | System architecture and the reasoning behind the main choices |
| [docs/mockups/](docs/mockups/README.md) | Mock-ups of the configuration screens and the iPhone app |

## Repository layout

```
apps/
  backend/         TypeScript modular monolith (api · stream · worker)
  web/             Next.js web app
  ios/             SwiftUI iPhone app
packages/
  api-contract/    OpenAPI spec → generated TypeScript and Swift clients
  stream-contract/ Avro schemas for the Kafka topics
  domain/          Shared TypeScript domain types (money, categories, periods)
  design-tokens/   Shared colours/typography for web and iOS
docs/              Architecture and capability descriptions
```

## Status

Specifications, architecture and mock-ups only. No application code yet – see the roadmap in
[docs/capabilities.md](docs/capabilities.md#roadmap).
