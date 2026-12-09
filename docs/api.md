# API of the first version

The web app talks to the backend over JSON on the same origin; the future iPhone app will use
the same endpoints. Everything is under `/api`. This describes what is implemented now; the
target surface (calculations, nudges, screen placements) is in
[technical-spec.md](technical-spec.md).

## Conventions

- **Money** is an integer in minor units (cents): `116392` is € 1,163.92. Transaction amounts are
  signed, negative is outgoing. Totals in insights are positive.
- **Dates** are `YYYY-MM-DD`.
- **Sign-in** sets an HTTP-only cookie that lasts 30 days. Scripts can send
  `Authorization: Bearer <INGEST_TOKEN>` instead.
- **Errors** are `{"error": "message"}` with status 400 (bad input), 401 (not signed in),
  404 or 429 (too many sign-in attempts).

## Endpoints

| Method and path | Purpose |
|---|---|
| `POST /api/login` | Body `{"password": "…"}`. Sets the session cookie |
| `POST /api/logout` | Clears it |
| `GET /api/me` | Name, currency and today's date |
| `GET /api/home` | Everything the Home screen shows, in one call |
| `GET /api/insights` | Spending or income per category level and per merchant, with comparison and trend |
| `GET /api/outlook` | Predicted payments and incomes and the projected balance |
| `GET /api/transactions` | Search and page through the ledger |
| `PATCH /api/transactions/{id}` | Body `{"categoryId": "…"}`. Corrects the category |
| `GET /api/recurring` | Detected recurring payments and incomes |
| `PATCH /api/recurring/{id}` | Body `{"status": "active" \| "paused" \| "rejected"}` |
| `GET /api/categories` | The category tree |
| `GET /api/accounts` | Accounts with balances |
| `PATCH /api/accounts/{id}` | Body with any of `name`, `balance` (cents), `inFreeToSpend` |
| `POST /api/transactions/batch` | Upload transactions |
| `GET /healthz` | Liveness, no sign-in |

### `GET /api/home`

```json
{
  "today": "2026-12-09",
  "freeToSpend": {
    "type": "money", "currency": "EUR",
    "amount": 116392, "perDay": 7759, "daysLeft": 15, "periodEnd": "2026-12-24",
    "breakdown": { "balance": 184250, "expectedIncome": 29150, "expectedPayments": 6098,
                   "dayToDay": 80910, "dayToDayPerDay": 5394, "goals": 0, "buffer": 10000 },
    "computedAt": "2026-12-09T20:02:24.806Z"
  },
  "accounts": [{ "id": "…", "name": "Current account", "type": "current", "balance": 184250, "inFreeToSpend": true }],
  "upcoming": [{ "id": "…", "date": "2026-12-12", "amount": -1399, "min": 1199, "max": 1399, "certainty": 0.97,
                 "status": "expected", "name": "StreamMax", "cadence": "monthly", "seriesId": "…",
                 "categoryId": "…", "category": "Leisure › Subscriptions" }],
  "missed": [{ "date": "2026-12-05", "amount": -2995, "status": "missed", "name": "FitPoint", "…": "…" }],
  "months": [{ "month": "2026-01-01", "spent": 366767, "income": 332173 }],
  "monthToDate": { "now": 149138, "before": 187600 },
  "history": [{ "at": "…", "previous": null, "value": 116392, "cause": "forecast_missed", "detail": {} }]
}
```

`freeToSpend` is the stored result of the system calculation `sys.free_to_spend`; `history` is its
change log with the cause of each change (`transaction`, `recurring_detected`, `forecast_missed`,
`day_passed`, `settings`). `monthToDate` compares this month so far with the same days last month.

### `GET /api/insights?from=&to=&direction=out|in&parent=<categoryId>`

Without `parent` it returns the top level; with `parent` the level below that category, which is
how the screen drills down through the levels. Defaults: this month, `out`.

```json
{
  "from": "2026-11-01", "to": "2026-11-30", "previousFrom": "2026-10-01", "previousTo": "2026-10-31",
  "direction": "out", "total": 357665, "previousTotal": 327900,
  "trail": [],
  "categories": [{ "id": "…", "name": "Living", "amount": 199200, "count": 21, "previous": 195300, "drill": true }],
  "merchants": [{ "id": "…", "name": "Woonstad Housing", "amount": 101250, "count": 1 }],
  "trend": [{ "month": "2025-12-01", "amount": 318400 }]
}
```

It reads only the rollup tables (`spend_daily`, `spend_monthly`), never the ledger. Transfers
between own accounts are left out.

### `GET /api/outlook?days=60`

`days` between 14 and 92.

```json
{
  "today": "2026-12-09", "days": 60, "balance": 184250, "dayToDayPerDay": 5394, "periodEnd": "2026-12-24",
  "items": [{ "date": "2026-12-24", "amount": 328000, "name": "Employer BV", "cadence": "monthly", "certainty": 0.96, "…": "…" }],
  "missed": [],
  "projection": [{ "date": "2026-12-09", "balance": 184250 }, { "date": "2026-12-10", "balance": 178856 }],
  "lowPoint": { "date": "2027-01-23", "balance": 95970 },
  "totals": { "income": 685150, "payments": 381404 }
}
```

### `GET /api/transactions?q=&category=&merchant=&series=&from=&to=&limit=50&offset=0`

`category` includes everything below it in the tree.

```json
{
  "total": 1215,
  "items": [{ "id": "…", "date": "2026-12-09", "amount": -4590, "description": "BEA NR:1 09.12 TANKPUNT PAS012",
              "counterparty": "TANKPUNT", "merchant": "TankPunt", "categoryId": "…", "category": "Transport › Car › Fuel",
              "categorySource": "system", "account": "Current account", "recurring": false, "internal": false }]
}
```

### `GET /api/recurring`

```json
[{ "id": "…", "name": "NoordEnergie", "type": "fixed cost", "direction": "out", "cadence": "monthly",
   "amount": 12600, "min": 9700, "max": 20200, "nextExpected": "2026-12-27", "lastSeen": "2026-11-27",
   "occurrences": 24, "confidence": 0.83, "status": "active", "confirmed": false,
   "category": "Living › Housing › Energy", "account": "Current account" }]
```

`status` is `candidate` (found, not certain enough: ask the user), `active` (used in predictions),
`paused`, `rejected` or `ended` (no payment for more than one and a half cycle).

### `POST /api/transactions/batch`

Stand-in for the Kafka consumers. Safe to repeat: a transaction with a known
`source` + `externalId` is skipped.

```bash
curl -X POST https://pfm.example.com/api/transactions/batch \
  -H "Authorization: Bearer $INGEST_TOKEN" -H "content-type: application/json" \
  -d '{"source":"mybank","transactions":[{"externalId":"t-1","accountRef":"NL00DEMO0000000001","bookingDate":"2026-12-09","amount":-4590,"description":"BEA NR:1 09.12 TANKPUNT PAS012","counterpartyName":"TANKPUNT"}]}'
```

```json
{ "received": 1, "inserted": 1, "duplicates": 0, "unknownAccount": 0, "freeToSpend": 111802 }
```

An unknown `accountRef` creates a current account with that reference and a zero starting balance.
Optional fields per transaction: `currency`, `counterpartyName`, `counterpartyAccount` (when it is
one of your own accounts the transaction is treated as an internal transfer), `status`. Set
`"historical": true` on the request for a backfill. At most 50,000 transactions per call. Each
call categorises, updates the rollups, re-runs recurring detection and the predictions, and
recomputes free to spend, in one database transaction.
