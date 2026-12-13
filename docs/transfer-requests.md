# Transfer requests: asking for a transfer and learning the outcome

The app never moves money. When a user chooses **Move it for me** on payday, the app publishes a
*transfer request* on a Kafka topic. A payment service at the bank side carries it out and reports back
on a second topic. This page describes how that works and why the app can rely on the outcome.

![The payday card while a transfer is under way](app/transfer-request.png)

## The short version

| Risk | What prevents it |
|------|------------------|
| The request is saved but never published (or published but not saved) | **Transactional outbox**: request and event are written in one database transaction; a relay publishes the event afterwards, at least once |
| The request is published twice and money moves twice | **Idempotency key**: `requestId` is unique per request; the payment service executes a `requestId` once |
| An outcome arrives twice | Every result has an `eventId`; the app stores each `(requestId, eventId)` once and ignores repeats |
| Outcomes arrive late or in the wrong order | A **state machine** that only moves forward; "executed" always wins |
| The outcome never arrives | The **booking** in the transaction stream confirms the transfer independently; otherwise the request **expires** after 3 days and the user is told |
| A transfer is executed after the user gave up on it | The request carries `expiresOn`; the payment service must not execute after that date. If it does, the booking still corrects the state |

## Flow

```mermaid
sequenceDiagram
    actor U as User
    participant A as PFM app
    participant DB as PFM database
    participant R as Outbox relay
    participant K as Kafka
    participant B as Payment service (bank)

    U->>A: Move it for me
    A->>DB: one transaction: transfer_request (requested) + outbox row
    A-->>U: 202 "asked"
    R->>DB: read unpublished outbox rows, in order
    R->>K: pfm.transfer-requests.v1 (key = userId)
    K-->>R: acknowledged by all replicas
    R->>DB: mark row published
    K->>B: transfer.requested
    B->>K: pfm.transfer-results.v1: ACCEPTED
    K->>A: ACCEPTED
    A->>DB: store event once, status → accepted
    B->>K: EXECUTED (or REJECTED / FAILED)
    K->>A: EXECUTED
    A->>DB: store event once, status → executed, goals credited, payday closed
    A-->>U: card updates, nudge on failure
    Note over A,B: Independently: the booking arrives on pfm.transactions.v1<br/>and confirms the transfer even if no result event ever came
```

## Topics and records

| Topic | Direction | Key | Record |
|-------|-----------|-----|--------|
| `pfm.transfer-requests.v1` | app → payment service | `userId` | `transfer.requested` |
| `pfm.transfer-results.v1` | payment service → app | `userId` | one outcome of one request |

Keying both topics by `userId` keeps all events of one user in one partition, so they are delivered in
the order they were written.

**Request** (`pfm.transfer-requests.v1`)

```json
{
  "requestId": "49319ac3-2b0d-4ee0-8e56-595179f37225",
  "userId": "988098b8-c6d3-466e-a3f2-e52fb0246b4b",
  "purpose": "pay_yourself_first",
  "fromAccountRef": "NL00DEMO0000000001",
  "toAccountRef": "NL00DEMO0000000002",
  "amount": 35000,
  "currency": "EUR",
  "description": "Savings goals: Summer trip to Lisbon, New laptop",
  "requestedAt": "2026-12-09T23:04:34.791Z",
  "expiresOn": "2026-12-12"
}
```

Amounts are in cents. For `pay_yourself_first` and `bill_cover` both accounts are the user's own.
Since the Pay page, `purpose` can also be `own_transfer` (any two of the user's own accounts) or
`payment` (to someone else). A payment carries three more fields:

```json
{
  "purpose": "payment",
  "toAccountRef": "NL18DEMO0123456781",
  "creditorName": "J. de Vries",
  "nameCheck": "close_match",
  "confirmedWith": "password"
}
```

`toAccountRef` is then the creditor's IBAN, `nameCheck` the outcome of the name check the user saw
(`match`, `close_match`, `no_match`, `not_possible`) and `confirmedWith` how the user confirmed
(`password`; `own_accounts` for transfers between own accounts). The payment service must still do
its own strong customer authentication with the bank; the password in the app is a stand-in for it.

**Result** (`pfm.transfer-results.v1`)

```json
{
  "requestId": "49319ac3-2b0d-4ee0-8e56-595179f37225",
  "eventId": "bank-7f3a91",
  "status": "REJECTED",
  "occurredAt": "2026-12-09T23:04:36Z",
  "reasonCode": "INSUFFICIENT_FUNDS",
  "reasonText": "There was not enough money in the account.",
  "bankReference": "BNK-991"
}
```

`requestId`, `eventId` and `status` are required. `status` is one of `ACCEPTED` (received and valid,
not yet carried out), `EXECUTED` (money moved), `REJECTED` (refused, nothing moved) or `FAILED`
(tried, nothing moved). `reasonText` is shown to the user as it is, so it must be written for them.

## Sending: the transactional outbox

Writing to the database and to Kafka are two systems; doing both "at the same time" can always fail
halfway. So the app writes to the database only:

1. In one transaction it inserts the `transfer_request` row (status `requested`) and an `outbox` row
   holding the topic and the event. Either both exist or neither.
2. A **relay** reads unpublished outbox rows in id order, publishes each to Kafka and marks the row
   published only after the broker confirmed it (`acks=all`, idempotent producer).
3. If the relay stops between publishing and marking, it publishes the row again after restart. That
   makes delivery *at least once*, which is why the payment service must treat `requestId` as an
   idempotency key.

A unique index allows one live request per payday, so a double click or a retry while one is under
way cannot create a second transfer.

## Receiving: applied once, in any order

For every result record the consumer does, in one database transaction and before committing its
Kafka offset:

1. Look up the request. Unknown `requestId` or an unreadable record goes to a dead-letter topic and is
   counted; it never blocks the partition.
2. Insert the event into `transfer_event` with primary key `(requestId, eventId)`. If it is already
   there, this is a repeat: stop.
3. Apply it to the state machine. If the status changes, do what follows from it: credit the goals and
   close the payday on `executed`; send the nudge on `rejected`, `failed` or `expired`.

Because the offset is committed after the transaction, a crash in between redelivers the record, and
step 2 then recognises it. Every event is kept, also the ones that changed nothing, so it can always
be shown what the bank said and when.

```mermaid
stateDiagram-v2
    [*] --> requested
    requested --> accepted
    requested --> executed
    requested --> rejected
    requested --> failed
    requested --> expired
    accepted --> executed
    accepted --> rejected
    accepted --> failed
    accepted --> expired
    rejected --> executed
    failed --> executed
    expired --> executed
    executed --> [*]
```

Rules of the state machine (`nextStatus` in `apps/backend/src/transfers.ts`):

- The same status again changes nothing.
- `executed` always wins, from any status. Money that moved is a fact; an older or contradicting
  message cannot undo it. If the request had already been reported as failed or expired, the goals are
  credited after all.
- Any other final status stays as it is. A late `ACCEPTED` after `REJECTED` is stored and ignored.

What follows from a final status is up to the part of the app that asked for the transfer.
`transfers.ts` knows none of them: they follow its outcomes (`followTransfers`, connected at
start-up in `app.ts`), in this order:

1. **Payday** (`setaside.ts`): `executed` closes the payday and credits the goals.
2. **Scheduled payment** (`scheduled.ts`): `executed` is reported as paid; otherwise the date is
   skipped, so the outlook stops counting it, and the user hears that this payment did not go through.
3. **Bill cover** (`cover.ts`): a cover that did not go through opens the bill again and says so.

A follower that told the user about a failure ends it there. A transfer that none of them asked for
gets the general message *Your transfer of … didn't go through*.

## When no outcome arrives

Silence is never read as success or as failure.

- **The booking confirms.** A transfer that was carried out appears in the transaction stream. Each
  recalculation looks at transfers from the user's spending accounts to their own other accounts since
  payday; when they add up to the requested amount, the request becomes `executed` with
  `confirmedBy: booking`. A result event that arrives afterwards changes nothing.
- **Expiry.** A request still `requested` or `accepted` after `expiresOn` (3 days) becomes `expired`
  when the day changes. The user gets the nudge "Your transfer of … didn't go through", the payday card
  shows it and offers **Try again** and **I moved it myself**.
- **Late execution.** The payment service must not execute after `expiresOn`. If it does anyway, the
  `EXECUTED` event or the booking moves the request to `executed`. If the user had retried in the
  meantime, two transfers were made: the payday counts once, and the extra amount is simply visible
  as a transfer to their savings account.

## What the user sees

- The payday card shows three steps: *Asked → Bank accepted → Money moved*, and refreshes by itself.
- While a transfer is under way, "I moved it myself" and "Skip" are refused, so the goals cannot be
  credited twice.
- On failure the card shows the bank's reason, and rules on the event `transfer_failed` run. The
  example rule *Transfer didn't go through* is added the first time it is needed; placeholders
  `{{amount}}` and `{{reason}}`.
- Goals are credited only on `executed`, never on a request or an acceptance.

## What the payment service must do

1. Execute each `requestId` at most once, and remember it for at least as long as the topic's retention.
2. Not execute after `expiresOn`.
3. Always publish a final outcome (`EXECUTED`, `REJECTED` or `FAILED`), with a unique `eventId` per
   outcome and the same `eventId` when it resends one.
4. Check that both accounts belong to the user in `userId` and that the user gave consent for
   transfers started by the app. The app's request is a question, not an authorisation.

## Operations

| Signal | Meaning |
|--------|---------|
| Age of the oldest unpublished outbox row | The relay is down or Kafka is unreachable |
| Requests in `requested` longer than a few minutes after publishing | The payment service is not consuming |
| Number of requests confirmed by `booking` or ended by `timeout` | Result events are getting lost |
| Records on the dead-letter topic | Contract mismatch between the two sides |

## What is built now

The request, outbox, result handling, state machine, booking confirmation, expiry, nudge and screens
are built and tested. Kafka itself is not connected yet, in line with the other feeds: two HTTP
endpoints stand in for the adapters and do exactly what the adapters will do.

| Endpoint | Stands in for |
|----------|---------------|
| `POST /api/outbox/relay` (administrator) | The relay: returns the unpublished events in order and marks them published |
| `GET /api/outbox` (administrator) | Looking at the request topic |
| `POST /api/feeds/transfer-results` `{ "records": [...] }` | The result consumer; answers with `applied`, `duplicates`, `ignored` and `rejected` |
| `GET /api/transfers` | The user's requests with status, reason and how they were confirmed |
| `POST /api/set-aside/payday/:id` `{ "action": "transfer" }` | Start a request for the open payday (202) |
| `POST /api/payments` | Start a payment or a transfer between own accounts from the Pay page (202) |

**Payments from the Pay page.** `POST /api/payments/check` reads the order and returns what will
happen without asking anything; `POST /api/payments` sends it. The order carries a `key` (a uuid the
page makes per review), stored as `client_key` with a unique index, so sending twice asks the bank
once. A payment to someone else is confirmed with the user's password (wrong attempts count with
the sign-in attempts) and, when the name check was not a match, with `acceptName`. The request and
its outbox event are written in one transaction, as above.

**Scheduled payments.** A payment planned for a later date or repeating is stored as a payment order
(origin `app`) and becomes a request on its date: the daily run writes one request per due date, with
`scheduledPaymentId` and `dueOn` added to the event. A unique index on (`commitment_id`, `due_on`) makes
sure a run that happens twice asks once. A refused or expired date is skipped so the order goes on. A
standing order at a real bank would be carried out by the bank itself; here the app asks on each date,
so the payment service needs nothing new.

**The emulated bank.** For accounts of the example data (`NL..DEMO`, `NL..SYNT`) a stand-in for the
payment service answers by itself: after about a second it marks the event published and reports
`ACCEPTED`, after another one and a half it either reports `REJECTED` with `INSUFFICIENT_FUNDS` or
books the payment (both sides for own accounts) and reports `EXECUTED` with a bank reference. It uses
the same path as the result consumer, so the screens behave exactly as with a real bank. Requests
from real accounts are left alone.

The same request carries a bill that does not fit: purpose `bill_cover`, from the account the user
chose to the account the payment is taken from, for the missing amount. A cover that is rejected,
fails or expires leads to a push message instead of the general nudge. See
[the API notes](api.md#bills-that-dont-fit-cover-from-another-account).

**Followed in Camunda.** When the installation is connected to Camunda 8, every request is also
followed as a BPMN process, fed from the same outbox; see [camunda.md](camunda.md). Every change of
status is written to the outbox as `transfer.status_changed` for that, in the same transaction.

Under **Admin → Transfer requests** an administrator can publish waiting requests and answer as the
bank (accept, execute, reject) to try the whole flow. The stand-in result endpoint accepts outcomes
for the signed-in user's requests only; the Kafka consumer will find the user through the `requestId`.
