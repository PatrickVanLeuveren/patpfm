# Can this architecture carry 300 transactions and 40 queries per second?

Short answer: **the 40 queries per second, yes, almost as it stands. The 300 transactions per second, not as it stands, but the
data model is the right one and the changes are known.** What does not scale is not storing transactions; it is the work the
app redoes for a user every time one of their transactions arrives.

## What the numbers mean

| | Per second | Per day | Per year |
|---|---|---|---|
| Transactions in | 300 | 26 million | 9.5 billion |
| Queries | 40 | 3.5 million | |

At roughly three transactions per person per day, 300 per second is a population of about **eight to nine million active
users**. The design question is therefore less "300 inserts per second" (a small load for PostgreSQL) and more "millions of
users, billions of rows, and derived results that must stay fresh for each of them".

## Measured today

One Node process and one PostgreSQL 16 on a 4-core test machine, demo user with two years of history. These are measurements
of this code, not of production hardware.

| Operation | Result |
|---|---|
| One transaction through the feed, including everything recomputed after it | 250 ms (median), 290 ms (p90) |
| 2000 transactions for one user in one call | 1.1 s, about 1900 records per second |
| Home, outlook, insights, recurring, seasonal, rhythm | 3 to 8 ms server time each |
| Transaction list, 50 rows | 8 ms; with a text search 20 ms |

Reading is cheap because the screens read precomputed results and rollups, per user, through an index. One transaction is
expensive because of what follows it.

## Where it breaks at 300 per second

1. **Everything derived is rebuilt per transaction.** `recompute` reads all booked transactions of the user to re-detect
   recurring patterns, deletes and reinserts every forecast item, re-evaluates free to spend and then the nudge rules. That is
   the 250 ms. Run serially that is 4 transactions per second per worker; with the connection pool of 10, a few tens per second.
   The cost also grows with the length of a user's history.
2. **Rows are written one statement at a time** (idempotency key, transaction, then rollups). Fine for uploads, wasteful in a stream.
3. **One process, one pool of 10 connections**, shared by ingestion and by people using the app. A burst of transactions would make screens slow.
4. **The day change loops over all users in one process.** With millions of users that never finishes.
5. **Data volume.** 9.5 billion rows a year is several terabytes a year with indexes. Monthly partitions (already there) keep
   each month manageable, but one PostgreSQL server will not hold years of this, and `transaction_key` (the duplicate check) is
   one unpartitioned table that would hold every transaction ever received.
6. **Small things that multiply:** the merchant alias list is loaded from the database on every ingest call; the transaction
   list counts all matching rows on every page; pinned calculation tiles are evaluated on every view; failed sign-in counters
   live in the memory of one process.
7. **The stream itself is not built yet.** Records arrive over HTTP; the Kafka consumers, the outbox relay and the
   dead-letter handling in the technical specification are still to be written.

## What already fits

- Idempotent ingestion on `(source, external id)`: redelivery is harmless, which a stream needs.
- Transactions partitioned by month; every query is per user and indexed.
- Rollups per day and month maintained incrementally at write time, so insights never scan transactions.
- Results stored per user (free to spend, forecast), so the home screen is a read, not a calculation.
- The API is stateless (signed session cookie), so more instances can be added behind the proxy.
- The feed handlers are separate from the transport: a consumer can call the same functions in batches.

## What to change, in order of effect

> **Built since this was written** (December 2026): change 2 (a queue per user, `queue.ts`), the
> pattern part of change 3 (only the counterparties with new transactions are re-detected; the
> outlook is still rebuilt in each run), change 4 (the day is rolled from the queue, spread out, or
> at a user's first request), tile results kept until the user's data changes (from change 8), and
> a limit on how much data a published calculation may read. PostgreSQL's JIT compiler is switched
> off for the app's sessions: it took about 185 ms per run to compile one query. The workers still
> run inside the backend process, and the measurements below are from before these changes.

| # | Change | Why |
|---|---|---|
| 1 | Kafka consumers that take micro-batches (a few hundred records) and write them with set-based SQL | Removes the per-row round trips; 300 per second becomes a handful of statements per batch |
| 2 | Take `recompute` out of the write path: publish "user changed" and let workers recompute each user at most once per short interval | Bursts for one user cost one recompute; ingestion no longer waits for it |
| 3 | Make the recompute incremental: re-detect only the pattern the new transaction belongs to; update only the forecast items that changed | Brings a recompute from about 250 ms to a few milliseconds and makes it independent of history length |
| 4 | Roll the day lazily (on first read) or as a partitioned batch job | Removes the all-users loop |
| 5 | Partition workers by user id (Kafka key) and run several | Ordered per user, parallel across users |
| 6 | Separate ingestion from the API (own processes, own pools), put a connection pooler in front of PostgreSQL, add read replicas for the screens | Protects the 40 queries per second from ingestion bursts |
| 7 | Shard by user (Citus, or hash-distributed clusters), hash-partition `transaction_key`, move old partitions to cheaper storage | The volume no longer depends on one server |
| 8 | Cache the merchant directory in memory with invalidation; page the transaction list by key without a total count; cache tile results until the user's data changes (`data_version` exists for this) | Removes the small repeated costs |
| 9 | Metrics, lag alarms, back-pressure and a dead-letter topic | You cannot run a stream you cannot see |

With changes 1 to 5, an estimate: 300 inserts per second is light for a single well-sized PostgreSQL; the recompute load
becomes at most a few hundred cheap user refreshes per second spread over a handful of workers. That fits one primary plus
replicas for a first year. Changes 6 to 8 are what the second year and the growth in data need. These are estimates from the
measurements above and need a load test on target hardware before anyone relies on them.

## The 40 queries per second

At 3 to 20 ms per request, one process serves 40 per second with room to spare, and two instances give redundancy. The risks
are indirect: ingestion using the same pool (change 6), the working set no longer fitting in memory once the data is large
(changes 6 and 7), and the few endpoints that do more work per call (text search over a user's transactions, calculation
previews). None of these is a reason to change the read design.

## Verdict

- Read side: scales to the target with more instances and replicas.
- Write side storage: scales to the target with batching now and sharding later.
- Write side derived work: must be redesigned to be asynchronous and incremental before a stream of this size is connected.
  This is the one real architectural gap.
