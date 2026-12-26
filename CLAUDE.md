# Working on this repository

## "Ship it"

When the owner says **ship it** (or "ship het", "zet het live"), take the change all the way to
production without asking again in between:

1. **Build and test** what you changed, the same steps CI runs: `pnpm format:check`, `pnpm lint`,
   `pnpm --filter @patpfm/backend build`, `pnpm --filter @patpfm/backend test` (with
   `DATABASE_URL` pointing at PostgreSQL, see *Tests* below) and `pnpm --filter @patpfm/web build`.
   For a change people see, look at it in a browser as well.
2. **Commit on a feature branch with a readable name**: `claude/<what-it-does>`, for example
   `claude/nudge-illustrations`. Use this name instead of a generated session branch name (such
   as `claude/gifted-rubin-bfhrsn`); the owner has allowed pushing to such a branch.
3. **Open a pull request to `main`**, with *What*, *Choice* (when there were options) and *Checks*
   (what you ran and saw, and what you did not run).
4. **Wait until CI is green** on the PR's current head and there is no merge conflict. Fix a red
   CI at its root cause and push again; never skip or disable a test to get green.
5. **Merge** the PR (a merge commit, as the earlier PRs). The *deploy-vps* workflow deploys `main`
   after CI succeeds on it; only commits from a merged PR are deployed.
6. **Report** in one short message: the PR link, that it is merged and on its way live.

Stop and ask the owner instead of merging when CI stays red after a real fix attempt, a reviewer
asked for changes, the change turned out bigger than what was asked, or it touches data in a way
that cannot be undone (a destructive migration, deleting user data).

Without "ship it", stop after step 3 and ask whether to merge.

## Conventions

- **Camunda models and forms** (`apps/backend/bpmn/`): follow the Camunda skills in `.claude/skills/`
  (`camunda-bpmn`, `camunda-forms`, `camunda-feel`; workers: `camunda-job-workers`). After every change
  to a `.bpmn` file run `c8ctl bpmn format -i <file>` and `c8ctl bpmn lint <file>` (install with
  `npm install -g @camunda8/cli`): 0 errors and 0 warnings. Exclusive gateways show their X
  (`isMarkerVisible="true"`). Render the changed diagrams in `docs/bpmn/` again.
- Every release to `main` gets an entry in `RELEASENOTES.md`, newest first, written for the
  people using the app (not technical).
- Update the docs that describe what you changed: `docs/api.md` and `docs/openapi.yaml` for the
  API, `apps/web/src/manual.md` for what users see, `apps/web/README.md` for new web files.
  The guide shows only the Markdown that `apps/web/src/guide.ts` reads;
  `apps/backend/test/guide.test.ts` checks it and its `#help/<chapter>` links.
- The app speaks English and Dutch. The text in the code is English and goes through `t`, `plural`
  or `rich` (web: `apps/web/src/i18n.tsx`; backend: `apps/backend/src/i18n.ts`), with its Dutch text
  under that same English text in `nl/` on that side. A new text for a customer gets its Dutch one in
  the same change; the admin side and the manual are English only. In the backend never call `t` at
  the top of a module (mark the text with `msg` and call `t` where it is answered). The rules and the
  glossary are in `docs/language.md`; `apps/backend/test/language.test.ts` checks them.
- Everything a user has belongs to that user, also what comes from outside: a unique key or a
  lookup on an account number (`account.external_ref`) or a feed's transaction id
  (`transaction_key`) includes `user_id`. Two users can hold the same account (a joint account),
  so never look one up across users or make it unique for the whole app. The one exception is the
  shared view (`apps/backend/src/sharedview.ts`): there a user reads totals of the accounts another
  user chose to show, and nothing else; do not read another user's data anywhere else.
- In the backend, routes go in `apps/backend/src/routes/` and the logic in the other files of
  `src/`: the logic never imports a route file, Fastify or `recompute.ts` (a function that has to
  recalculate gets `recompute` passed in), and no module imports one that imports it back, not even
  through a type or `import()`. A new step of bringing a user up to date goes into `STEPS` in
  `recompute.ts`. The details are under *Where code goes* in `apps/backend/README.md`;
  `test/structure.test.ts` checks them. Break a cycle by moving what both modules use to a module
  below them or by passing the function in, never with a dynamic `import()`.
- What a route takes and answers is described once, as TypeBox schemas in `packages/api-contract`,
  and the route is registered with that schema (`{ schema: Goals.change.schema }` on
  `withTypeProvider<ContractTypes>()`). A new route goes into the contract, never onto
  `apps/backend/test/not-in-contract.txt`; when you rework a route on that list, move it in and
  take it off. A request field gets an `errorMessage`; an answer is an `Answer({...})` with exactly
  the fields it sends. After a change run `pnpm --filter @patpfm/api-contract openapi` and commit
  `docs/openapi.yaml`. The web app takes these types with `import type` instead of `any`.
  The steps are in `packages/api-contract/README.md`; `apps/backend/test/contract.test.ts` checks it.
- Run `pnpm format` and `pnpm lint` at the root before a commit; CI checks both. Write no `any`: use
  a type from `packages/api-contract`, a type of your own or `unknown`. `eslint-suppressions.json`
  counts the `any`s of older code per file and only goes down: after you take some out, run
  `pnpm lint --prune-suppressions` and commit it. Never run `--suppress-all` or raise a count to get
  green, and silence a rule with an `eslint-disable` comment only where the rule is wrong for that
  line, with the reason on the line.
- Use the shared helpers instead of a copy in your own file: `isUuid`, `isDay`, `money` and `money0`
  from `apps/backend/src/values.ts`; in the web app `useData` and `useAction` from `usedata.ts`, and
  dates and amounts from `api.ts`. The admin pages (`calc.tsx`, `reporting.tsx`, `care.tsx`,
  `layouts.tsx`, `admin.tsx`) load only when opened, so a customer screen never imports from them: move what both
  need into a file of its own.
- The security headers are set by the proxy: Traefik in `deploy/vps/docker-compose.traefik.yml`
  and Caddy in `deploy/Caddyfile`, kept equal by `apps/backend/test/headers.test.ts`. When the web
  app needs something from another address (a script, a frame, a font, an API it calls), widen the
  Content-Security-Policy in both files for that address only, and open every page in a browser
  with the new policy. Never add `'unsafe-inline'` or `'unsafe-eval'` to `script-src`.
- A user sees the pages and elements of their layout (`docs/experience-levels.md`). A new element on
  Home, Pay, Insights, Outlook, Picture, Recurring or Goals goes into `PAGES` in `apps/backend/src/experience.ts`
  and, under the same id, into the `parts` of that page's `<Arranged>`; decide which of the four
  layouts in `BUILT_IN` show it. A layout only arranges and hides: never use it to decide what a
  user may read.
- "Today" is the day in the app's time zone (`APP_TIME_ZONE`, default `Europe/Amsterdam`), not in
  UTC. Get it from `today()` or `dayIn(moment)` in `apps/backend/src/dates.ts`, and in the web app
  from `todayIs()` or `dayOf(moment)` in `apps/web/src/api.ts`. Never take a day from
  `toISOString().slice(0, 10)` or `iso(new Date())`; `toDay`, `iso` and the `add…` helpers are
  for counting with days that are already dates. In SQL, `current_date` is safe: each database
  session runs in the app's time zone.
- A route answers only after its changes are committed. A route that answers from inside a
  transaction uses `txAnswer(reply, async (c, reply) => …)` from `apps/backend/src/db.ts`, not
  `tx`: with `tx` the reply leaves before the commit. `test/integration/answers.test.ts` checks it.

## Tests

- `pnpm --filter @patpfm/backend test` runs the unit tests (`apps/backend/test/*.test.ts`) and the
  integration tests (`apps/backend/test/integration/`). The integration tests need `DATABASE_URL`
  pointing at a PostgreSQL server; each test file creates a database of its own and drops it, so
  the database in the URL is never touched. Without `DATABASE_URL` they are skipped with a message;
  on CI that is an error.
- A change to how data is stored or worked out (ingestion, totals, patterns, forecast, free to
  spend, money moving) gets an integration test that goes through the API, using the helpers in
  `test/integration/harness.ts` (`startApp`, `signIn`, `addUser`). Pure logic gets a unit test.
- New routes are covered by `test/integration/permissions.test.ts` without extra work: they must
  refuse a request without a session, and must not let one user read or change another user's
  data. Add a route to `PUBLIC` or `ADMINISTRATORS_ONLY` there only when it really is one.
- Never weaken a permission test, or mark it `todo`, to get CI green: fix the route instead.
