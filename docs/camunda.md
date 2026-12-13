# The app's actions as business processes in Camunda

**Status: study, nothing built yet.** This page shows how the actions the app carries out can be
shown as BPMN processes in Camunda, and how each process reports back to the app what happened.
The first process is modelled and checked: [bpmn/transfer-request.bpmn](bpmn/transfer-request.bpmn).

## The short version

- **The app stays in charge.** It keeps doing what it does now: the state machine, idempotency and
  the nudges stay in the app. Camunda *follows* the app's actions and shows them as processes. If
  Camunda is down, no money and no message is held up.
- **Plugged in at the outbox.** Every action that matters is already written as an event to the
  `outbox` table, in the same transaction as the action itself
  ([transfer-requests.md](transfer-requests.md#sending-the-transactional-outbox)). A second relay
  forwards those events as BPMN *messages* to Camunda. A message start event begins a process,
  and later messages move it on.
- **Back to the app through a job worker.** The process ends with service tasks of type
  `pfm.report`. The app picks up these jobs (it calls out, so Camunda needs no access to the app),
  stores what the process concluded with a link to Operate, and shows it.
- **Later, where it helps, the process decides.** Examples: escalating to a person in Tasklist,
  timers for consent renewal, or the emulated bank as a process. That is phase 3. It only starts
  once following the actions works.

```mermaid
flowchart LR
    subgraph App["PFM app (Fastify + PostgreSQL)"]
      A[Action: Move it for me / Pay / cover a bill] -->|one transaction| O[(outbox)]
      O --> K[Kafka relay, as now]
      O --> C[Camunda relay, new]
      W[Job worker pfm.report, new] --> T[(process_trace)]
      T --> S[Admin screen and link to Operate]
    end
    C -->|POST /v2/messages/publication| Z[Camunda 8 orchestration cluster]
    Z -->|POST /v2/jobs/activation| W
    Z --> Op[Operate: instances, heat map]
```

## Which actions are worth showing

The app does many things. As a process, only actions with a start, an outcome and waiting time in
between are useful: things a person would follow. Recalculations (`recompute_run`) and events such
as `free_to_spend.updated` happen hundreds of times a day per user and have no outcome to follow.
They stay out of Camunda; the run log already shows them.

| Process | Starts with | Moves on with | Ends with | Order |
|---|---|---|---|---|
| **Transfer request** (Move it for me, Pay page, own transfer) | `transfer.requested` (already in the outbox) | accepted by the bank | executed, refused, failed, expired; or executed late | 1 – modelled |
| **Bill cover** | a payment that does not fit the balance (`bill_cover`) | the transfer request it starts (call activity) | bill covered / push message "not covered" | 2 |
| **Scheduled payment** | a payment order with origin `app` | a request per due date | each date done or skipped; the order ends | 2 |
| **Bank connection** | `account.refresh_requested`, `account.consent_renewed` | consent nearly expired (`consent_expiring`) | renewed or expired | 3 |
| **Measure offer** | a measure's rule fires (offer on a screen) | the user's answer (`/api/measures/:key/answer`) | moved, declined, ignored | 3 |
| **Nudge** | a rule fires (`nudge.created`) | seen (`/api/nudges/seen`), push sent | read / not read | only for analysis, high volume |

## Follow or orchestrate

| | **Follow** (recommended to start) | **Orchestrate** |
|---|---|---|
| Who decides | the app; Camunda follows the events | Camunda; the app carries out tasks as a job worker |
| If Camunda is down | nothing stops; the relay catches up afterwards | transfers, nudges and payday stop |
| Changes in the app | small: one relay, one worker, one table, one extra event | large: the flow of `transfers.ts`, `cover.ts` and `scheduled.ts` moves into BPMN |
| Safety of the money | unchanged (state machine and idempotency in the app) | must be rebuilt and tested again in BPMN |
| What you see | every action as an instance, with variables, in Operate | the same, plus the process can be changed without a release |

Following gives the insight asked for without risk. Orchestrating makes sense for parts where
people or long waits come in, and where a mistake does not move money. See the phases at the end.

## The first process: transfer request

![The transfer-request process](bpmn/transfer-request.png)

The process follows the state machine in [transfer-requests.md](transfer-requests.md#receiving-applied-once-in-any-order) exactly:

- **Transfer asked**: message start event `transfer.requested`, correlation key `requestId`. Camunda
  starts one instance per request.
- **Waiting for the bank**: an event-based gateway. *Bank accepted* goes back to waiting; the other
  four outcomes end the wait.
- **Money moved**: the service task *Tell the app: money moved* (`pfm.report`, header `outcome=executed`).
- **Refused, failed or no answer in 3 days**: *Tell the app: not carried out*. The process then
  waits up to 14 days for a late `transfer.executed`, because in the app *executed always wins*.
  If it comes, the process reports *moved after all*. Otherwise it ends as *not carried out*.
- `confirmedBy` (`result event`, `booking`, `timeout`) comes along as a variable, so Operate shows
  whether the bank answered or the booking settled it.

The file is checked with `bpmnlint` using the rule set `camunda-compat/camunda-cloud-8-8` (no
findings) and opens in Camunda Modeler and Web Modeler.

### Messages: the contract between app and Camunda

| Outbox event | Message name | Correlation key | Variables |
|---|---|---|---|
| `transfer.requested` (exists) | `transfer.requested` | `requestId` | `requestId`, `purpose`, `amount`, `currency`, `expiresOn`, `scheduled` |
| `transfer.status_changed` (**new**, written in `moveTo`) | `transfer.<status>`: `accepted`, `executed`, `rejected`, `failed`, `expired` | `requestId` | `status`, `confirmedBy`, `reasonCode` |

The second event does not exist yet. Today a status change is only written to `transfer_request`
and `transfer_event`. Writing it in `moveTo` (`apps/backend/src/transfers.ts`) to the outbox as well,
in the same transaction, is the one change the domain code needs. It also catches the changes that
come with no result event: confirmed by the booking, and expiry.

**Keep variables small.** Everything in a process variable is visible in Operate to anyone with
access, and stays in Camunda's history after a user is deleted. So the app sends no account
numbers, names, descriptions (they contain goal names) and no `userId`. `requestId` is enough to
find everything in the app. Set the history retention of the installation (the clean-up of
finished instances in Operate's storage) to no longer than the app keeps transfer requests.

## Sending: the Camunda relay

A second reader of the same outbox, next to the Kafka relay. The Kafka relay marks `published_at`.
This one keeps its own position in `app_setting` (`camunda.outbox_cursor`), so neither waits for
the other.

1. Read the outbox rows after the position, in `id` order, filtered on the event types in the
   table above, and never `historical` rows (from example data and loads of old transactions).
2. Publish each one with `POST /v2/messages/publication`: `name`, `correlationKey`,
   `messageId = "outbox-<id>"`, `timeToLive` one day, `variables`.
3. Save the new position after each successful call.

What makes this reliable:

- **Order.** One relay, rows in `id` order. "Accepted" can never overtake "requested".
- **Repeats.** A crash between steps 2 and 3 publishes a row again. Camunda refuses a second
  message with the same `messageId` while the first is still buffered (its `timeToLive`), so it
  does not count twice.
- **A message before the instance waits for it.** A buffered message is matched as soon as the
  process subscribes. That covers "accepted" arriving a second after "requested".
- **Camunda down.** The position stays where it is and the relay catches up later. The app does
  not notice.
- **A message Camunda keeps refusing** (4xx, for example a process not deployed): after a few
  attempts it goes to a parked list in the admin screen and the relay moves on. It never blocks the rest.

## Back to the app: the job worker `pfm.report`

Every service task in the model has type `pfm.report` and a header `outcome`. The app picks up
these jobs itself:

1. `POST /v2/jobs/activation` with `type: "pfm.report"`, a `requestTimeout` for long polling, and
   `timeout` 30 s.
2. Per job, in one database transaction: write a row in `process_trace`
   (`request_id`, `process_instance_key`, `element_id`, `outcome`, `variables`, `at`) and the
   `process_instance_key` on the `transfer_request`.
3. `POST /v2/jobs/{jobKey}/completion`. If the transaction fails, call `.../failure` with
   `retries - 1`. After 5 attempts Camunda raises an incident, visible in Operate.

A job that is completed twice (a crash after step 2) writes its row once: the primary key is
`(process_instance_key, element_id)`.

**What the app does with it:**

- **Admin → Transfer requests** gets a *Process* column: the outcome Camunda saw, and a link to
  `https://camunda.vanleuveren.nl/operate/processes/<processInstanceKey>`.
- **Check.** The outcome comes back from a different system. If Camunda reports `not_carried_out`
  while the request in the app is `executed` (or the other way round) and no late execution follows,
  the app shows the difference. This tests the state machine of both sides.
- **No double messages.** In the follow phase the user gets no extra nudge from this; the app
  already sends the right one. Once a process decides something itself (phase 3), the worker
  passes that on as a rule event, for example `process_escalated`, which the nudge engine already
  knows how to handle.

## Changes in the app (when we build it)

| Where | What |
|---|---|
| `apps/backend/src/transfers.ts`, `moveTo` | write `transfer.status_changed` to the outbox, in the same transaction |
| new `apps/backend/src/camunda.ts` | relay (cursor, filter, publication), job worker, deploying the BPMN at start-up (`POST /v2/deployments`) |
| `apps/backend/db/schema.sql` | `process_trace`; `transfer_request.process_instance_key` |
| Admin screen | *Process* column, link to Operate, parked messages |
| Configuration | `CAMUNDA_URL`, `CAMUNDA_OPERATE_URL`, and either `CAMUNDA_CLIENT_ID`/`CAMUNDA_CLIENT_SECRET` (OAuth via Identity/Keycloak) or `CAMUNDA_USER`/`CAMUNDA_PASSWORD` (basic auth). If not set, the relay and the worker do not run |
| `deploy/vps/docker-compose.traefik.yml` | if Camunda runs on the same VPS: reach it over a shared Docker network instead of the public host name |

For the calls themselves, plain `fetch` to the REST API v2 is enough (a few endpoints). The official
TypeScript SDK (`@camunda8/sdk`) is an option if workers and token renewal
grow. Tests: the relay and the worker against a recorded Camunda answer, and a process test of the
BPMN with Camunda Process Test.

## If the installation is Camunda 7

The model and the approach stay the same; the calls differ:

| | Camunda 8 | Camunda 7 |
|---|---|---|
| Message | `POST /v2/messages/publication` | `POST /engine-rest/message` (`messageName`, `businessKey = requestId`) |
| Job worker | `POST /v2/jobs/activation` + `/completion` | external task: `POST /engine-rest/external-task/fetchAndLock` + `/{id}/complete` |
| BPMN | `zeebe:` extensions, as in the file | `camunda:type="external"` `camunda:topic="pfm.report"`; correlation through the business key |
| View | Operate | Cockpit |

Camunda 7 Community has had no updates since October 2025. For a new connection Camunda 8 is the
obvious choice.

## What could not be checked

From this study environment `https://camunda.vanleuveren.nl` answers every path with
**403 Forbidden** (9 bytes, no headers from Camunda), with and without the `demo`/`demo` login.
So something in front of Camunda refuses the request, most likely an IP allowlist in Traefik or a
firewall. As a result it is not confirmed:

- which version is running (8.x or 7.x) and with which components (Operate, Tasklist, Identity);
- whether the REST API uses basic auth (`demo`/`demo` is the default of Camunda's demo
  set-up) or OAuth;
- whether the paths above are exposed through the reverse proxy.

To check it yourself, from a machine that is let through:

```bash
curl -u demo:demo https://camunda.vanleuveren.nl/v2/topology
```

```bash
curl -u demo:demo https://camunda.vanleuveren.nl/engine-rest/version
```

The first answers on Camunda 8, the second on Camunda 7. For production the app needs its own user
or client instead of `demo`, with only the rights to publish messages, take jobs and deploy.

## Phases

1. **Access and deployment.** Confirm the version; give the app its own client; deploy
   `transfer-request.bpmn` by hand from the Modeler; try it with the emulated bank (accounts `NL..DEMO`),
   which runs through the whole flow by itself.
2. **Follow the transfer request.** The event in `moveTo`, the relay, the worker, `process_trace`,
   the *Process* column. Then bill cover and scheduled payments as their own processes, which call
   the transfer request as a call activity.
3. **Let the process decide where it helps.**
   - *Bank does not execute*: accepted but not executed after one hour → user task in Tasklist for
     an administrator.
   - *The emulated bank as a process*: the buttons under Admin → Transfer requests (accept, execute,
     refuse) become a user task in Tasklist.
   - *Consent renewal*: timers at 14 and 3 days before the consent ends, instead of a daily check.
   - Every decision that comes back runs through the worker as a rule event, so it reaches the
     user through the existing nudges.
