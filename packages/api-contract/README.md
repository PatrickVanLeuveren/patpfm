# packages/api-contract

Single source of truth for the API: an OpenAPI 3.1 specification.

From it we generate:
- a TypeScript client + types (used by `apps/web`, and for request validation in `apps/backend`)
- a Swift client (used by `apps/ios`, via Swift OpenAPI Generator)

A contract change is one pull request that touches the spec and all three consumers.

Status: not yet implemented.
