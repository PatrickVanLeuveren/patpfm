# The app's actions as business processes in Camunda

Camunda 8 follows three things the app does as BPMN processes: **transfer requests**, **bills
covered from another account** and **scheduled payments**. Each process reports back to the app
what happened. The app shows that under Admin, with a link to the instance in Operate.

Built for and tested against **Camunda 8.10** (8.10.13, the orchestration cluster with its REST API
v2). The models follow Camunda's own `camunda-bpmn` skill and pass `c8ctl bpmn lint` with no errors
and no warnings (`bpmnlint:recommended` plus `camunda-compat/camunda-cloud-8-10`).

![A covered bill in Operate: the path it took and its variables](app/operate-bill-cover.png)

## The short version

- **The app stays in charge.** It decides, moves no money itself and keeps its own state machine
  ([transfer-requests.md](transfer-requests.md)). Camunda *follows*. If Camunda is away, nothing in
  the app waits: events stay in the outbox and are sent when it is back.
- **Fed from the outbox.** Every action that matters is already written as an event to the `outbox`
  table, in the same transaction as the action itself. A second relay, next to the one for Kafka,
  sends those events to Camunda as BPMN *messages*. A message start event begins a process, and
  later messages move it on.
- **Back to the app through a job worker.** Every process ends its steps with a service task of type
  `pfm.report`. The app takes those jobs itself (it calls out; Camunda needs no access to the app),
  stores what the process concluded in `process_trace` and shows it.
- **Off by default.** Nothing runs until `CAMUNDA_URL` is set.

```mermaid
flowchart LR
    subgraph App["PFM app (Fastify + PostgreSQL)"]
      A[Move it for me / Pay / cover a bill / scheduled payment] -->|one transaction| O[(outbox)]
      O --> K[Kafka relay, as before]
      O --> C[Camunda relay]
      W[Job worker pfm.report] --> T[(process_trace)]
      T --> S[Admin: Processes in Camunda, Process column]
    end
    C -->|POST /v2/messages/publication| Z[Camunda 8.10 orchestration cluster]
    Z -->|POST /v2/jobs/activation| W
    Z --> Op[Operate]
```

## The processes

The BPMN files are in [`apps/backend/bpmn/`](../apps/backend/bpmn/). The app deploys them at start and
again every ten minutes. Camunda makes a new version only when a file changed, so an installation that
was set up afresh gets them back by itself. Open them in Camunda Modeler or Web Modeler to change them.

To change a model by hand or with an AI assistant:

- Keep the message names and the `pfm.report` task type: the app sends and listens for exactly those
  (a test in `apps/backend/test/camunda.test.ts` checks it). Element ids are free to change.
- Ids are PascalCase (`CatchExecuted`, `Flow_ToExecuted`), FEEL starts with `=` (the timer is `="P14D"`).
- Before committing, run `c8ctl bpmn format -i <file>` and `c8ctl bpmn lint <file>` (install with
  `npm install -g @camunda8/cli`); both must leave nothing to fix.
- Claude Code in this repository loads Camunda's official skills (`camunda/skills`, a technical preview)
  through `.claude/settings.json`. `camunda-bpmn` covers modelling and linting, `camunda-job-workers`
  the worker, `camunda-process-mgmt` deploying and inspecting instances with `c8ctl`.

### Transfer request (`pfm-transfer-request`)

![The transfer-request process](bpmn/transfer-request.png)

It follows the state machine of the app exactly. *Bank accepted* goes back to waiting. *Money moved*
ends it. *Refused*, *failed* or *no answer in 3 days* are reported as `not_carried_out`, and the
process then waits up to 14 days for a late `transfer.executed`, because in the app *executed always
wins*. One instance per request, for every purpose: Move it for me, Pay, own transfers, bill cover and
the dates of scheduled payments.

### Bill cover (`pfm-bill-cover`)

![The bill-cover process](bpmn/bill-cover.png)

It starts when a payment does not fit the balance. Either the app asked the bank to move the missing
amount, and the process follows that transfer by its `requestId`, or it could not, and the user got a
push message.

### Scheduled payment (`pfm-scheduled-payment`)

![The scheduled-payment process](bpmn/scheduled-payment.png)

It runs from the moment a payment is scheduled until the order ends: paid for the last time,
cancelled, or stopped because an account is gone. For every date, it follows the transfer the app
asked for and reports whether that date was paid or skipped.

**Why the processes do not call each other.** Bill cover and scheduled payment could call the transfer
request as a call activity. But the transfer process waits 14 days after a refusal, and the bill cover
would then wait with it. Instead, each process listens to the same transfer messages by `requestId`.
Camunda delivers a message once to each process that waits for it, so one `transfer.executed` ends
the transfer instance *and* moves the bill cover on (see the picture above). In Operate, the variable
`requestId` leads from one to the other.

## Messages: the contract between app and Camunda

| Outbox event | Written by | Message | Correlation key |
|---|---|---|---|
| `transfer.requested` | every transfer request (existing) | `transfer.requested`; for a date of a scheduled payment also `scheduled_payment.date_requested` | `requestId`; `scheduledId` |
| `transfer.status_changed` | `moveTo` in `transfers.ts`, at every change of status | `transfer.accepted`, `.executed`, `.rejected`, `.failed`, `.expired` | `requestId` |
| `bill_cover.checked` | `checkBillCover` in `cover.ts` | `bill_cover.checked` | `coverId` |
| `scheduled_payment.created`, `.ended` | a database trigger on `payment_commitment` (origin `app`) | the same names | `scheduledId` |

The scheduled payment events come from a trigger because an order can end in six places in the code
(paid, cancelled, skipped, account gone, …). The trigger writes the event in the same transaction,
whatever path changed the row.

`messagesFor` in [`camunda.ts`](../apps/backend/src/camunda.ts) turns an event into messages, and a
test checks that every message the app sends is one a process waits for, and the other way round.

**Variables are kept small on purpose.** Everything in a process variable can be read in Operate and
stays in Camunda's history after a user is deleted. So the app sends ids, amounts, dates, statuses and
reason codes, and never account numbers, names, descriptions (they contain goal names) or the
`userId`. `requestId`, `coverId` and `scheduledId` are enough to find everything in the app. Set the
history retention of the installation no longer than the app keeps transfer requests.

## Sending: the Camunda relay

Every 2 seconds (`CAMUNDA_RELAY_MS`) the relay reads the outbox rows of the five event types above
that are not yet marked, oldest first, and publishes each message with `POST /v2/messages/publication`.

- **Marked per row, not by a cursor.** A row gets `camunda_at` when its messages are sent. A cursor on
  the id would skip rows: a long transaction (the daily run) can commit a lower id after a higher one
  was read.
- **Repeats are harmless.** Every message has `messageId = outbox-<id>-<n>`. A crash between sending
  and marking sends a row again; Camunda refuses the repeat with 409 while it still holds the first
  (`timeToLive` 7 days), and the relay takes that as done.
- **A message before its process waits for it** is held by Camunda and matched as soon as the process
  gets there. That covers "accepted" a second after "requested", and an order that is cancelled while
  a date is still under way.
- **Camunda away.** The rows stay unmarked and the relay tries again with a growing pause (up to a
  minute). Measured: a payment made while Camunda was stopped was done in the app in 42 ms; the three
  waiting events were sent within 20 seconds of Camunda coming back, and the process ended the same
  as the app.
- **A message Camunda keeps refusing** (a 4xx other than sign-in or overload problems) is parked after
  three attempts in `camunda_parked` and shown under Admin. The relay goes on with the rest.
- **The start.** The first time it runs, the relay remembers the last outbox row (`camunda.outbox_from`
  in `app_setting`) and sends only what comes after it. Old transfers would only start processes that
  never end.

## Back to the app: the job worker `pfm.report`

Every service task has type `pfm.report` and a header `outcome`. The app asks for these jobs with
`POST /v2/jobs/activation` (long polling, 20 s), and for each one:

1. stores a row in `process_trace` (job key, instance key, process, element, outcome, what it is
   about, the variables), once per job;
2. for a transfer, puts the instance key on the `transfer_request`;
3. completes the job. If storing fails it reports the failure with one retry less; after five Camunda
   raises an incident in Operate.

| Process | Outcomes |
|---|---|
| Transfer request | `executed`, `not_carried_out`, `executed_late` |
| Bill cover | `covered`, `cover_failed`, `not_possible` |
| Scheduled payment | `date_paid`, `date_skipped`, `ended` |

**What the app does with it.** Under **Admin**:

- *Transfer requests* has a **Process** column: what Camunda concluded and a link to the instance in
  Operate. If Camunda ended differently than the app, it says **≠ app**. Both sides build their state
  from the same events, so a difference means an event got lost or arrived wrongly on one side.
- *Processes in Camunda* shows the deployed versions, the events waiting to be sent and since when,
  the parked messages, any error, and the last reports with links to Operate. *Send now* runs the
  relay at once.

![Admin: transfer requests with the Process column](app/admin-transfers.png)

![Admin: Processes in Camunda](app/admin-camunda.png)

The people using the app see nothing new and get no extra messages: the app already tells them what
happened. Once a process decides something itself (see *Next*), the worker is where that comes back
into the app, for example as a rule event the nudges can use.

## Setting it up

| Variable | Meaning |
|---|---|
| `CAMUNDA_URL` | The REST address of the orchestration cluster, e.g. `https://camunda.vanleuveren.nl`, or `http://camunda:8080` over a Docker network. Empty: switched off |
| `CAMUNDA_OPERATE_URL` | Where people open Operate; defaults to `CAMUNDA_URL/operate` |
| `CAMUNDA_USER`, `CAMUNDA_PASSWORD` | Basic authentication |
| `CAMUNDA_CLIENT_ID`, `CAMUNDA_CLIENT_SECRET`, `CAMUNDA_OAUTH_URL`, `CAMUNDA_TOKEN_AUDIENCE` | OAuth client credentials (Identity/Keycloak) instead; the audience defaults to `orchestration-api` |
| `CAMUNDA_RELAY_MS` | How often the relay looks, default 2000 |
| `BPMN_DIR` | Where the BPMN files are; set by the image |

They are passed on in [`deploy/vps/docker-compose.traefik.yml`](../deploy/vps/docker-compose.traefik.yml)
and described in its `.env.example`. For production, give the app a user or client of its own instead
of `demo`, allowed only to deploy, publish messages and work on jobs.

**Reaching the installation.** From the cloud environment used to build this, every path on
`https://camunda.vanleuveren.nl` answered 403 Forbidden, also with a login. Something in front of
Camunda refuses addresses it does not know. The app on the VPS must be let through, or, when Camunda
runs on the same VPS behind the same Traefik, reach it over the Docker network.

**Trying it locally.** Camunda's own image with Elasticsearch, and basic authentication as `demo`/`demo`:

```yaml
services:
  elasticsearch:
    image: elasticsearch:8.17.4
    environment: [discovery.type=single-node, xpack.security.enabled=false, ES_JAVA_OPTS=-Xms1g -Xmx1g]
  camunda:
    image: camunda/camunda:8.10.13
    ports: ["8080:8080"]
    environment:
      - CAMUNDA_DATA_SECONDARYSTORAGE_TYPE=elasticsearch
      - CAMUNDA_DATA_SECONDARYSTORAGE_ELASTICSEARCH_URL=http://elasticsearch:9200
      - CAMUNDA_SECURITY_AUTHENTICATION_UNPROTECTEDAPI=false
      - CAMUNDA_SECURITY_AUTHORIZATIONS_ENABLED=false
      - CAMUNDA_SECURITY_INITIALIZATION_USERS_0_USERNAME=demo
      - CAMUNDA_SECURITY_INITIALIZATION_USERS_0_PASSWORD=demo
      - CAMUNDA_SECURITY_INITIALIZATION_USERS_0_NAME=Demo
      - CAMUNDA_SECURITY_INITIALIZATION_USERS_0_EMAIL=demo@example.com
      - CAMUNDA_SECURITY_INITIALIZATION_DEFAULTROLES_ADMIN_USERS_0=demo
```

Then start the app with `CAMUNDA_URL=http://localhost:8080 CAMUNDA_USER=demo CAMUNDA_PASSWORD=demo`.
With the example data the emulated bank answers by itself, so a payment between your own accounts
runs through the whole transfer process in about three seconds.

## Next

Once following works on the real installation, the processes can decide where that helps, without
the money depending on it:

- *The bank does not execute*: accepted but not executed after an hour → a user task in Tasklist for
  an administrator.
- *The emulated bank as a process*: the buttons under Admin → Transfer requests (accept, execute,
  refuse) become a user task in Tasklist.
- *Consent renewal* of bank connections: timers at 14 and 3 days before the consent ends.

Each decision comes back through the worker as a rule event, so it reaches the user through the
existing nudges.
