# The app's actions as business processes in Camunda

Camunda 8 runs four BPMN processes next to the app. Three *follow* what the app does: **transfer
requests**, **bills covered from another account** and **scheduled payments**. Each reports back to
the app what happened. Two parts *decide when*:

- **Permission to read a bank account** (`pfm-bank-consent`): reminds the user two weeks and three
  days before the permission ends, and when it has ended.
- **A transfer the bank does not carry out**: after a while without an answer, the transfer process
  gives an administrator a task in **Tasklist**, who chooses whether the user hears that it takes
  longer than usual.

The app shows all of it under Admin, with links to Operate and Tasklist.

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
- **Back to the app through job workers.** A service task of type `pfm.report` tells the app how a
  process ended; one of type `pfm.nudge` asks the app to remind the user. The app takes those jobs
  itself with the official SDK (it calls out; Camunda needs no access to the app). It stores what a
  process concluded in `process_trace`, and sends a reminder through the existing nudges.
- **Off by default.** Nothing runs until `CAMUNDA_URL` is set.

```mermaid
flowchart LR
    subgraph App["PFM app (Fastify + PostgreSQL)"]
      A[Move it for me / Pay / cover a bill / scheduled payment] -->|one transaction| O[(outbox)]
      O --> K[Kafka relay, as before]
      O --> C[Camunda relay]
      W[Job worker pfm.report] --> T[(process_trace)]
      N[Job worker pfm.nudge] --> U[nudges: push / inbox]
      T --> S[Admin: Processes in Camunda, Process column]
    end
    C -->|publish message| Z[Camunda 8.10 orchestration cluster]
    Z -->|activate jobs| W
    Z -->|activate jobs| N
    Z --> Op[Operate]
    Z --> TL[Tasklist: check a transfer]
```

## The processes

The BPMN files and the Tasklist form (`transfer-stuck.form`) are in
[`apps/backend/bpmn/`](../apps/backend/bpmn/). The app deploys them together at start and again every
ten minutes. Camunda makes no new version when nothing changed, so an installation that was set up
afresh gets them back by itself. When one file changed, all of them get a new version; instances that
run keep the version they started with. Open them in Camunda Modeler or Web Modeler to change them.

To change a model by hand or with an AI assistant:

- Keep the message names, the task types `pfm.report` and `pfm.nudge` with their `nudge` header, and
  the form id `pfm-transfer-stuck`: the app sends and listens for exactly those (tests in
  `apps/backend/test/camunda.test.ts` check it). Element ids are free to change.
- Ids are PascalCase (`CatchExecuted`, `Flow_ToExecuted`), FEEL starts with `=` (the timer is `="P14D"`).
- Before committing, run `c8ctl bpmn format -i <file>` and `c8ctl bpmn lint <file>` (install with
  `npm install -g @camunda8/cli`); both must leave nothing to fix.
- Claude Code in this repository always has five of Camunda's official skills (`camunda/skills`):
  copies in [`.claude/skills/`](../.claude/skills/README.md), loaded in every session without
  installing anything. `camunda-bpmn` covers modelling and linting, `camunda-forms` the Tasklist form,
  `camunda-feel` the expressions, `camunda-job-workers` the workers and `camunda-development` the
  choice between a worker and a connector. `.claude/settings.json` also enables the whole plugin,
  with the other skills (such as `camunda-process-mgmt` for `c8ctl`), where Claude Code installs it,
  and keeps it up to date (`autoUpdate`). A workflow (`camunda-skills`) checks every Monday for a newer
  `camunda/skills` and opens a pull request with the new copies; the README there has the details.
- Every exclusive gateway shows its X (`isMarkerVisible="true"`), where it decides and where it only
  merges paths. BPMN allows an empty diamond for the same gateway; with the X every exclusive gateway
  looks the same, as Camunda Modeler draws it.

### Transfer request (`pfm-transfer-request`)

![The transfer-request process](bpmn/transfer-request.png)

It follows the state machine of the app exactly. *Bank accepted* goes back to waiting. *Money moved*
ends it. *Refused*, *failed* or *no answer in 3 days* are reported as `not_carried_out`, and the
process then waits up to 14 days for a late `transfer.executed`, because in the app *executed always
wins*. One instance per request, for every purpose: Move it for me, Pay, own transfers, bill cover and
the dates of scheduled payments.

**When the bank does not answer** (the bottom row). If the process has waited `CAMUNDA_ESCALATE_AFTER`
(default 4 hours) without a word from the bank, the timer *No answer for a while* gives an
administrator the task **Check the transfer with the bank** in Tasklist. The form shows the request
id and the amount, and asks one thing: tell the user it takes longer than usual, or keep waiting.

![The task in Tasklist](app/tasklist-transfer-stuck.png)

- *Tell the user* sends the reminder **Your transfer of € … takes longer than usual ⏳** through the
  nudges (rule event `transfer_delayed`), once per transfer, however often the task comes back.
- Either way the process goes back to waiting. Still no answer after the same time again? A new task.
- **The bank answers while the task is open:** the task closes by itself. With every final status
  (executed, refused, failed, expired) the app also sends `transfer.answered`. That one is not
  *published* but *correlated*: it reaches only a task that is open *now*, Camunda keeps nothing, and
  an old answer can never close a later task. When no task is open Camunda answers 404, which the
  relay takes as done. The process goes back to waiting and takes the bank's answer, which Camunda
  held for it in the meantime.
- A bank that *accepted* but has not *executed* yet still counts as no answer: the timer starts again
  after *Bank accepted*, so a transfer that sits there accepted gets a task too.

### Permission to read a bank account (`pfm-bank-consent`)

![The bank-consent process](bpmn/bank-consent.png)

A bank lets the app read an account for a limited time (PSD2 consent, `consent_expires_at`). One
instance follows one such period: it starts when an account gets a period, waits until two weeks
before the end (*ends in two weeks*), three days before (*ends in three days*) and the end itself
(*has ended*), and each time asks the app to remind the user (`pfm.nudge`). The timers are FEEL on
the variable, e.g. `=date and time(expiresAt) - duration("P14D")`.

- **Renewed:** a new end date ends this instance (*renewed*) and starts a new one for the new period.
  The correlation key is `accountId/expiresAt`, so each period has an instance of its own.
- **Account removed or archived:** the instance ends (*stopped*); nobody is reminded any more.
- **The worker checks before it reminds.** If the account was renewed or removed in the meantime, it
  sends nothing. The two-week reminder is skipped when three days or fewer are left (the three-day
  one follows straight after). The reminders are the same ones the app already sent by itself, with
  the same dedupe key, so a user never gets one twice.
- A database trigger on `account` writes the events (`account.consent_period`,
  `account.consent_stopped`) whatever code changed the row. The first time the relay runs with this
  version, it adds one `account.consent_period` for every account that has a running period, so
  accounts connected earlier are followed too.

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
| `transfer.status_changed` to a final status | the same | also `transfer.answered`, correlated instead of published: closes an open Tasklist task, if there is one | `requestId` |
| `scheduled_payment.created`, `.ended` | a database trigger on `payment_commitment` (origin `app`) | the same names | `scheduledId` |
| `account.consent_period` | a database trigger on `account`: a PSD2 account gets a (new) end date | `account.consent_period`; with a new date also `account.consent_renewed` for the old period | `accountId/expiresAt` |
| `account.consent_stopped` | the same trigger: the account is no longer active | `account.consent_stopped` | `accountId/expiresAt` |

The scheduled payment events come from a trigger because an order can end in six places in the code
(paid, cancelled, skipped, account gone, …). The trigger writes the event in the same transaction,
whatever path changed the row.

`messagesFor` in [`camunda/messages.ts`](../apps/backend/src/camunda/messages.ts) turns an event into
messages, and a test checks that every message the app sends is one a process waits for, and the other
way round. `transfer.requested` also carries `escalateAfter`, so the timer takes the setting the app had
when the transfer started.

**Variables are kept small on purpose.** Everything in a process variable can be read in Operate and
stays in Camunda's history after a user is deleted. So the app sends ids, amounts, dates, statuses and
reason codes, and never account numbers, names, descriptions (they contain goal names) or the
`userId`. `requestId`, `coverId`, `scheduledId` and `accountId` are enough to find everything in the app. Set the
history retention of the installation no longer than the app keeps transfer requests.

## Sending: the Camunda relay

Every 2 seconds (`CAMUNDA_RELAY_MS`) the relay reads the outbox rows of the event types above that are
not yet marked, oldest first, and publishes each message. It starts only after the first deployment
succeeded: a message that should start a process starts nothing when it arrives before that process
exists.

**Publish or correlate.** Camunda takes a message in two ways. *Publish* delivers it to the process
that waits for it, now or later: Camunda keeps it until the process gets there. *Correlate* delivers
it only to a process that waits right now, says which instance it reached, and answers 404 when none
does. The status messages are published: the bank's answer often arrives while the process is not
waiting for it yet (a second after the request, or while a Tasklist task is open), and must not be
lost. Only `transfer.answered` is correlated, because it is meant for a task that is open now and for
nothing later.

- **Marked per row, not by a cursor.** A row gets `camunda_at` when its messages are sent. A cursor on
  the id would skip rows: a long transaction (the daily run) can commit a lower id after a higher one
  was read.
- **Repeats are harmless.** Every message has `messageId = outbox-<id>-<n>`. A crash between sending
  and marking sends a row again; Camunda refuses the repeat with 409 while it still holds the first
  (`timeToLive` 7 days), and the relay takes that as done. (`transfer.answered` is correlated and has
  no messageId; sent twice, it can at most close the task that is open now, which the bank's answer
  closes anyway.)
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

## Back to the app: the job workers

The code is in [`apps/backend/src/camunda/`](../apps/backend/src/camunda/):

| File | What it does |
|---|---|
| `index.ts` | starts it all when `CAMUNDA_URL` is set (the admin routes are in `src/routes/camunda.ts`) |
| `client.ts` | the client of the official SDK, `@camunda8/orchestration-cluster-api`, built from the `CAMUNDA_*` settings |
| `messages.ts` | which outbox event becomes which message (pure, tested) |
| `deploy.ts` | deploys the BPMN files and the form |
| `relay.ts` | outbox → messages |
| `workers/report.ts` | the worker for `pfm.report` |
| `workers/nudge.ts` | the worker for `pfm.nudge` |

The workers are the SDK's job workers (`createJobWorker`): they poll with a long poll of 20 seconds,
take at most five jobs at a time, back off while Camunda cannot be reached, and complete or fail every
job they take. The SDK also retries calls Camunda could not take for a moment.

### `pfm.report`

Every service task that ends a path has type `pfm.report` and a header `outcome`. For each job the app:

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
| Permission to read an account | `renewed`, `stopped`, `expired` |

### `pfm.nudge`

A service task of type `pfm.nudge` has a header `nudge`: `consent_soon`, `consent_last`,
`consent_ended` or `transfer_delayed`. In one transaction the worker checks that the reminder still
makes sense (the account still has this end date; the transfer is still waiting for the bank), makes
sure the user has the rule for it, and hands it to the nudge rules. These keep the quiet hours, the
daily limit and the dedupe of every other nudge, and the user can turn the rule off under Nudges. The
job completes with `nudged` (true or false) and `why`, visible in Operate. A failure is retried five
times with a pause of ten seconds, then becomes an incident.

### Why job workers, and not the REST connector

Camunda can also call an app by itself, with its REST outbound connector, from the same service task.
Camunda's own guidance (the decision matrix in the `camunda-development` skill) puts it like this: a
connector for calling a system that has an API and needs no logic of its own, a job worker when the
work needs your own code. Here the work is the app's own logic, so job workers:

- **The work is a database transaction in the app.** Storing a report, checking that a reminder still
  makes sense and evaluating the nudge rules (quiet hours, limits, dedupe) all happen inside one
  transaction of the app. Behind a REST endpoint that would be the same code plus an endpoint.
- **No way in.** The worker calls out to Camunda. With a connector, Camunda would call the app: one
  more public endpoint, a secret for it in Camunda, and the IP restriction on both sides.
- **Failures are handled where they arise.** The worker fails a job with a reason and a pause, and
  Camunda shows it as an incident. A connector only sees an HTTP status.

A connector (or n8n) does fit calling *other* systems from a process, where the app has nothing to add.

**What the app does with it.** Under **Admin**:

- *Transfer requests* has a **Process** column: what Camunda concluded and a link to the instance in
  Operate. If Camunda ended differently than the app, it says **≠ app**. Both sides build their state
  from the same events, so a difference means an event got lost or arrived wrongly on one side.
- *Processes in Camunda* shows the deployed versions, the events waiting to be sent and since when,
  the tasks open in Tasklist (with a link), the reports and reminders since start, the parked
  messages, any error, and the last reports with links to Operate. *Send now* runs the relay at once.

![Admin: transfer requests with the Process column](app/admin-transfers.png)

![Admin: Processes in Camunda](app/admin-camunda.png)

The people using the app see the reminders about permissions they already got, now timed by the
process, and, only when an administrator chooses so, a message that a transfer takes longer.

## Setting it up

| Variable | Meaning |
|---|---|
| `CAMUNDA_URL` | The REST address of the orchestration cluster, e.g. `https://camunda.vanleuveren.nl`, or `http://camunda:8080` over a Docker network. Empty: switched off |
| `CAMUNDA_OPERATE_URL` | Where people open Operate; defaults to `CAMUNDA_URL/operate` |
| `CAMUNDA_TASKLIST_URL` | Where administrators open Tasklist; defaults to `CAMUNDA_URL/tasklist` |
| `CAMUNDA_ESCALATE_AFTER` | How long a transfer may go without an answer from the bank before it becomes a task, as an ISO 8601 duration; default `PT4H` |
| `CAMUNDA_USER`, `CAMUNDA_PASSWORD` | Basic authentication |
| `CAMUNDA_CLIENT_ID`, `CAMUNDA_CLIENT_SECRET`, `CAMUNDA_OAUTH_URL`, `CAMUNDA_TOKEN_AUDIENCE` | OAuth client credentials (Identity/Keycloak) instead; the audience defaults to `orchestration-api` |
| `CAMUNDA_RELAY_MS` | How often the relay looks, default 2000 |
| `BPMN_DIR` | Where the BPMN files are; set by the image |

They are passed on in [`deploy/vps/docker-compose.traefik.yml`](../deploy/vps/docker-compose.traefik.yml)
and described in its `.env.example`. For production, give the app a user or client of its own instead
of `demo`, allowed only to deploy, publish messages, work on jobs and read user tasks. The people who
do the tasks need a Tasklist login of their own.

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
runs through the whole transfer process in about three seconds. To see a task in Tasklist, set
`CAMUNDA_ESCALATE_AFTER=PT15S` and pay from an account whose number is not one of the example ones:
the emulated bank leaves it alone, and after 15 seconds the task is there. Answer it as the bank under
Admin → Transfer requests, and it closes.

## Next

- *The emulated bank as a process*: the buttons under Admin → Transfer requests (accept, execute,
  refuse) become a user task in Tasklist.
- *From order to booking*: for payments the app asks for itself, a process that waits for the booking
  to show up in the account and gives an administrator a task when it does not. That needs the
  booking to carry the request's reference end to end.
