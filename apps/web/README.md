# apps/web

Web app (React + TypeScript, built with Vite and served by the backend). Uses the generated TypeScript client from
`packages/api-contract` and tokens from `packages/design-tokens`.

The web app is the "lean back" surface: deep-dive analytics, bulk recategorisation,
file import, rules and settings.

Status: first version with Home, Insights, Outlook, Transactions and Recurring. It calls the
endpoints in [docs/api.md](../../docs/api.md) directly; the generated client and the visual editors come later.

`pnpm dev` starts Vite with `/api` proxied to `http://localhost:3000` (override with `API_URL`).
