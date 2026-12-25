# packages/api-contract

The API's requests and answers, written once as [TypeBox](https://github.com/sinclairzx81/typebox)
schemas. TypeBox writes plain JSON Schema, so the same schema serves three places:

- **The backend** registers each route of the contract with its schema. The request is checked
  before the handler runs: a field that is wrong or missing is answered with `400 { error, field }`,
  `error` being the field's `errorMessage`. In the tests every answer is checked as well, so an
  answer that drifts from the contract fails a test. The handler gets `req.body` and `req.params`
  typed, and what it answers is checked by the compiler.
- **The web app** takes its types from here, with `import type` only, so nothing of TypeBox ends up
  in the bundle: `api<GoalList>('/goals')`, `AnswerOf<typeof Goals.change, 200>`.
- **`docs/openapi.yaml`**: `pnpm --filter @patpfm/api-contract openapi` writes the schemas of the
  routes in the contract into the file (the request body and each answer). Summaries, tags and
  the routes that are not in the contract yet stay as they are written. A Swift client for
  `apps/ios` can be generated from that file.

Not every route is here yet: `apps/backend/test/not-in-contract.txt` lists the others, and the list
only gets shorter.

## Files

| File | What |
|---|---|
| `src/route.ts` | `route()`, and the building blocks: `Answer`, `Body`, `Day`, `Moment`, `Id`, `Cents`, `OrNull`, `Problem`, `Ok` |
| `src/session.ts` | Signing in and out, who is signed in, the look |
| `src/reference.ts` | The categories |
| `src/goals.ts` | Savings goals; setting aside: payday and bill smoothing |
| `src/lifeevents.ts` | Life events with a plan each: goals, points to arrange, monthly changes |
| `src/outlook.ts` | The year ahead per month, with the monthly changes of life events |
| `src/nudges.ts` | The nudge inbox, what a nudge offers to do about it (its actions), and the nudge rules |
| `src/budgets.ts` | The budgets the app proposes, and setting them |
| `src/income.ts` | Income per month and a careful month |
| `src/afford.ts` | "Can I afford this?": an amount on a day against the predicted balance |
| `src/experience.ts` | How much a user sees: the groups, a layout (menu and elements per page), choosing a group, and the admin routes for layouts |
| `src/care.ts` | Care: the questions users have, with a score per user, question and group |
| `src/index.ts` | `CONTRACT`, `contractRoutes()`, the Fastify type provider `ContractTypes`, `AnswerOf` and `BodyOf` |
| `src/openapi.ts`, `src/write-openapi.ts` | Writing the contract into `docs/openapi.yaml` |

## Adding a route, or moving one in

1. Describe it in the file of its area: `route('POST', '/api/things/:id', { params: IdParams, body:
   ThingChange, response: { 200: ThingView, 400: Problem, 404: Problem } })`. An answer is an
   `Answer({...})`: exactly these fields, no others. A body is a `Body({...})`; give each field an
   `errorMessage`, the sentence the user sees when it is wrong or missing.
2. Register it in the backend with that schema, on the instance with the contract's types:
   `const api = base.withTypeProvider<ContractTypes>(); api.post('/api/things/:id', { schema:
   Things.change.schema }, async (req) => …)`. Checks the schema cannot make (a category that must
   exist, two dates in order) stay in the handler and answer `{ error, field }` too.
3. Take it off `apps/backend/test/not-in-contract.txt`, if it was there.
4. Run `pnpm --filter @patpfm/api-contract openapi` and commit the changed `docs/openapi.yaml`.
5. In the web app, replace `any` for that route with the contract's type.

`pnpm --filter @patpfm/api-contract build` compiles to `dist/`; the backend and web builds run it
first.
