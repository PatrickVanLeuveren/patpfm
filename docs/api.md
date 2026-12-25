# API of the first version

> The machine-readable description of every path is [openapi.yaml](openapi.yaml) (OpenAPI 3.1). This page gives the background per topic.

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
  404 or 429 (too many sign-in attempts). A 400 about one field names it: `{"error": "…", "field":
  "targetAmount"}`.
- **The contract.** For the routes in `packages/api-contract` (signing in and out, `/api/me`,
  `/api/look`, `/api/categories`, savings goals and setting aside) the request is checked against
  its schema before anything happens: a field of the wrong kind is refused, also a number sent as
  text (`"1000"` for `1000`), with the sentence for that field. Fields the schema does not name are
  ignored. A request without a session gets 401 before its body is looked at. `docs/openapi.yaml`
  shows these schemas exactly.

## Endpoints

| Method and path | Purpose |
|---|---|
| `POST /api/login` | Body `{"password": "…"}`. Sets the session cookie |
| `POST /api/logout` | Clears it |
| `GET /api/me` | Name, currency, today's date and the time zone it is counted in (`timeZone`, default `Europe/Amsterdam`); `products: { mortgage, investment }` says whether one is filled in, so the menu shows the Mortgage and Investments pages only then |
| `GET /api/home` | Everything the Home screen shows, in one call |
| `GET /api/insights` | Spending or income per category level and per merchant, with comparison and trend |
| `GET /api/outlook` | Predicted payments and incomes and the projected balance |
| `POST /api/afford` | "Can I afford this?": an amount on a day against the predicted balance |
| `GET /api/allowances` | The check on Home: care, rent and childcare allowance the user gets or may be missing, the student travel product and the tax return |
| `POST /api/allowances/answer` | Body `{"kind": "rent", "answer": "applied"}`: what the user says about one, for this year |
| `GET /api/transactions` | Search and page through the ledger |
| `PATCH /api/transactions/{id}` | Body `{"categoryId": "…"}`. Corrects the category |
| `GET /api/recurring` | Detected recurring payments and incomes |
| `PATCH /api/recurring/{id}` | Body with `status` (`active`, `paused`, `rejected`), `purpose` (text, at most 60 characters) and/or `endDate` (the last payment, today up to 40 years ahead); `null` clears one. A wrong one gives 400 with `field`. See [What a pattern is for and when it ends](#what-a-pattern-is-for-and-when-it-ends) |
| `GET /api/categories` | The category tree |
| `GET /api/accounts` | Your accounts with balances: payment accounts, savings accounts and credit cards (`type`), each with `ref` (the IBAN), `name` (your alias), `source` (`internal`, or `psd2` for an account at another bank), `brandName`, `logoUrl` and `connection` ([accounts at other banks](#accounts-at-other-banks-psd2)) |
| `PATCH /api/accounts/{id}` | Body with any of `name`, `balance` (cents), `inFreeToSpend`, `source`, `brandName`, `logoUrl` (https; empty text clears it) |
| `POST /api/transactions/batch` | Upload transactions |
| `GET /api/calculations` | All calculations (built in and your own) with their current value |
| `GET /api/calculations/{id}` | One calculation: its graph, result, the value of every block, and who uses it |
| `GET /api/calculations/catalog` | What the editor's palette offers: block types (each with `hint`, and `how` it is worked out where that is not plain arithmetic or logic), option lists, existing calculations |
| `POST /api/calculations/preview` | Evaluates an unsaved graph: on your own data, or with `example` on an [example person](#trying-a-calculation-on-an-example-person) |
| `POST /api/calculations`, `PUT /api/calculations/{id}` | Create; save a new version |
| `DELETE /api/calculations/{id}` | Archive (refused with 409 while another calculation uses it) |
| `GET /api/nudges`, `POST /api/nudges/seen`, `DELETE /api/nudges/{id}` | The inbox with the unread count, each nudge with its [actions](#nudge-actions); mark all as seen; dismiss one |
| `POST /api/nudges/{id}/helpful` with `{ "helpful": true }` | The answer to *Did this help?* under a nudge; it can be changed. The inbox gives each nudge its `helpful` (true, false or null) |
| `POST /api/nudges/{id}/acted` | The user followed one of the nudge's actions: its state becomes `acted` (404 for someone else's or a dismissed one) |
| `GET /api/nudge-rules`, `GET /api/nudge-rules/{id}` | Your rules, with how often each has fired |
| `GET /api/nudge-rules/options` | What the rule form offers: events, comparison operators, message placeholders |
| `POST /api/nudge-rules/test` | Evaluates an unsaved rule on today's numbers: would it fire, and with what text |
| `POST /api/nudge-rules`, `PUT /api/nudge-rules/{id}` | Create; save a new version |
| `PATCH /api/nudge-rules/{id}`, `DELETE /api/nudge-rules/{id}` | Switch on or off (`{"enabled":false}`); delete |
| `GET /api/transactions/{id}`, `PATCH /api/transactions/{id}` | One transaction with all details; change its `categoryId` and/or `tags` |
| `GET /api/tags` | All tags in use, with count and amount spent |
| `POST /api/recurring`, `DELETE /api/recurring/{id}` | Add a pattern by hand; delete one you added (detected ones are dismissed with `PATCH … {"status":"rejected"}`) |
| `GET /api/expected`, `POST /api/expected`, `DELETE /api/expected/{id}` | One-off payments or incomes planned for a future date |
| `GET /api/placements?slot=`, `PUT /api/calculations/{id}/placements` | Calculation results pinned to a screen (`home.tiles`, `insights.tiles`, `outlook.tiles`) |
| `POST /api/accounts` | Add an account: `name`, `ref`, `type`, optional `balance`, `source`, `brandName`, `logoUrl` (`PATCH` also takes `type` and `status`). An account at another bank is shown under its brand name with your alias next to it, an internal one under the alias. `ref` is unique per user: 409 when you already have it, while the other holder of a joint account adds the same one in their own app |
| `GET /api/admin/users`, `POST /api/admin/users`, `PATCH /api/admin/users/{id}` | Administrators only: list, add, rename, change role, block, set a new password |
| `GET /api/experience`, `PUT /api/experience` | How much of the app you see: your group (`essentials`, `guided`, `planner`, `expert`), who chose it and the groups to choose from; `PUT` with `{"type"}` chooses one. `GET /api/me` carries the group and its layout as `experience` |
| `GET /api/admin/layouts`, `POST /api/admin/layouts`, `PUT /api/admin/layouts/{id}`, `DELETE /api/admin/layouts/{id}` | Administrators only: the pages with their elements, the groups, the layouts and the users; make a layout as a copy (`name`, `copyOf`, optional `forUser`), change it (`name`, `description`, `nav`, `pages`), remove it (409 while a group uses it) |
| `PUT /api/admin/experiences/{group}/layout`, `PATCH /api/admin/users/{id}/experience` | Administrators only: give a group a layout (`layoutId`, or `builtin:<group>` for the one that comes with the app); set a user's group (`type`) or a layout for them alone (`layoutId`, `null` for the group's) |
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
                 "status": "expected", "name": "StreamMax", "cadence": "monthly", "seriesId": "…", "seenTwice": false,
                 "categoryId": "…", "category": "Leisure › Subscriptions" }],
  "missed": [{ "date": "2026-12-05", "amount": -2995, "status": "missed", "name": "FitPoint", "…": "…" }],
  "billDays": [{ "date": "2026-12-15", "total": 2140, "items": [{ "name": "WaterNet Regio", "amount": 2140 }] }],
  "incomeDays": [{ "date": "2026-12-20", "total": 29150, "items": [{ "name": "Child Benefit Office", "amount": 29150 }] }],
  "months": [{ "month": "2026-01-01", "spent": 366767, "income": 332173 }],
  "monthToDate": { "now": 149138, "before": 187600 },
  "history": [{ "at": "…", "previous": null, "value": 116392, "cause": "forecast_missed", "detail": {} }]
}
```

`freeToSpend` is the stored result of the system calculation `sys.free_to_spend`; `history` is its
change log with the cause of each change (`transaction`, `recurring_detected`, `forecast_missed`,
`day_passed`, `settings`). `monthToDate` compares this month so far with the same days last month.
`upcoming` holds what is expected in the next 30 days, payments (a negative `amount`) and incomes
(a positive one), in order of date and 60 at most; Home shows it as a list, as in and out, and per day.
`billDays` and `incomeDays` are the days from today until `periodEnd` on which money goes out or
comes in, for the marks in the per-day view: the expected items that free to spend counts as
`expectedPayments` and `expectedIncome` (accounts that count, not the shares others pay back),
grouped per day, largest first, amounts positive. One that is late but still expected is on today;
the income on `periodEnd` itself is the next income and not in the list. Together they add up to
`breakdown.expectedPayments` and `breakdown.expectedIncome`.

### `GET /api/free-to-spend/explain`

Free to spend opened up. `breakdown`, `amount`, `perDay` and `daysLeft` are the stored result; the
rest is the data behind each line, read with the same selection as the calculation blocks so that
it adds up to those totals:

| Field | Behind which line |
|---|---|
| `accounts` | *In your account*: every active account with `counted` (in free to spend or not) and its balance |
| `income`, `payments` | *Still coming in* and *Bills on the way*: the expected items before `period.end`, with `seriesId` (opens the prediction), `seenTwice` (its pattern was found after two payments), `nominal` when moved to a banking day, and `source` |
| `dayToDay` | *Everyday spending*: `perDay`, `days`, and the last six months with `total`, `perDay`, `used` and `partial`; the amount per day is the median of the used months. Everyday spending is everything but transfers between own accounts and fixed costs (what `fixed` of the `day_to_day` block counts). A month counts when the bank data covers at least nine tenths of it (`days` is then the days it covers); the month the bank data starts in is `partial` and left out when it starts later than that |
| `goals` | *Set aside for goals*: the goals with a monthly amount, and the latest payday with its status |
| `bills` | *Set aside for yearly bills*: per bill the `reserve` and `dueThisPeriod`; empty while bill smoothing is off |
| `buffer` | *Safety buffer* |
| `period` | `end` (first day after the period), `lastDay`, the financial month mode and `why` in words |

The web app shows it at `#free-to-spend`, opened from the amount on Home: a waterfall from the
balance down to the amount, and one section per line that opens to the underlying rows.

![Free to spend opened up](app/free-to-spend-explained.png)

### `GET /api/insights?from=&to=&direction=out|in&parent=<categoryId>&accounts=<id,id>`

Optional: `prevFrom` and `prevTo` name the period to compare with (otherwise the period before of the
same length), and `financial=1` returns `trend` per financial month (`label`, `from`, `to`, `amount`)
instead of per calendar month.

Covers all your accounts together; `accounts` narrows it to the ones listed (also accepted by
`GET /api/transactions`). Money moved between your own accounts is a transfer and never counts as
spending or income.


Without `parent` it returns the top level; with `parent` the level below that category, which is
how the screen drills down through the levels. Defaults: this month, `out`.

```json
{
  "from": "2026-11-01", "to": "2026-11-30", "previousFrom": "2026-10-01", "previousTo": "2026-10-31",
  "direction": "out", "total": 357665, "previousTotal": 327900,
  "trail": [],
  "categories": [{ "id": "…", "name": "Living", "amount": 199200, "count": 21, "previous": 195300, "drill": true }],
  "merchants": [{ "id": "…", "name": "Woonstad Housing", "amount": 101250, "count": 1 }],
  "trend": [{ "month": "2025-12-01", "amount": 318400 }],
  "moments": [{ "id": "…", "path": "living.groceries", "name": "Groceries", "amount": 62856, "count": 9 }]
}
```

`moments` is *Your month in moments*: the largest three of the categories that have a photo in the
app (groceries, restaurants, takeaway, coffee, going out, hobbies and sport, public transport, bike),
largest first, each with everything below it, with the booked amount and the number of payments in
the period, and the bike as a fourth whenever something was spent on it and it is not among those three. Only for spending without `parent`; the accounts chosen still count. Otherwise empty.

It reads only the rollup tables (`spend_daily`, `spend_monthly`), never the ledger. Transfers
between own accounts are left out.

`trend` in the outlook is the balance without its monthly heartbeat (`apps/backend/src/trend.ts`):

```json
"trend": { "window": 30, "averageNow": 216612, "averageBefore": 297208, "monthsBack": 3,
           "perMonth": -26865, "aheadPerMonth": -20100,
           "days": [{ "date": "2026-06-13", "balance": 323868, "average": 341296, "ahead": false }] }
```

`days` runs from six months back to 90 days ahead, whatever `days` the request asks for.
`balance` is the end-of-day balance of the accounts that count for free to spend: in the past
today's balance with the transactions taken off again, ahead the projection. `average` is the
mean of the 30 days up to that day, so every day of a pay cycle is in it once and the jump on
payday disappears; it is `null` until there are 30 days. `perMonth` is the change of that average
per month over the last three months (or two or one when history is shorter), `aheadPerMonth`
the same over the days ahead.

![Where your balance is heading](app/balance-trend.png)

`trendTo=<day>` keeps the twelve months of `trend` ending at that day when `from` and `to` are
one month picked from it; the web app sends it when a bar is chosen, so the bars stay where they
are while the categories, merchants and tags are those of the chosen month.

![One month chosen in Insights](app/insights-month.png)

### `GET /api/outlook?days=60`

`days` between 14 and 92.

```json
{
  "today": "2026-12-09", "days": 60, "balance": 184250, "buffer": 10000, "dayToDayPerDay": 5394, "periodEnd": "2026-12-24",
  "items": [{ "date": "2026-12-24", "amount": 328000, "name": "Employer BV", "cadence": "monthly", "certainty": 0.96, "…": "…" }],
  "missed": [],
  "projection": [{ "date": "2026-12-09", "balance": 184250 }, { "date": "2026-12-10", "balance": 178856 }],
  "lowPoint": { "date": "2027-01-23", "balance": 95970 },
  "totals": { "income": 685150, "payments": 381404 },
  "events": [{ "date": "2027-03-01", "text": "Rate ends +€371/mo", "name": "Hypotheekbank Nederland", "seriesId": "…", "change": 37083 }]
}
```

`events` are days a payment changes, such as the end of a fixed mortgage rate ([mortgages](#mortgages-and-other-products-behind-a-pattern)).

### `POST /api/afford`

"Can I afford this?": checks `{ "amount": 25000, "on": "2026-12-24" }` (a positive amount in cents, a
day from today up to 85 days ahead) against the predicted balance. Nothing is stored.

```json
{ "amount": 25000, "on": "2026-12-24", "verdict": "tight",
  "lowest": { "date": "2027-01-23", "balance": 31200 }, "lowestWithout": { "date": "2027-01-23", "balance": 56200 },
  "buffer": 50000, "room": 6200, "until": "2027-02-13",
  "freeToSpend": 18400, "withinFreeToSpend": false, "dayToDayPerDay": 2300 }
```

The amount is put into the same balance line as `GET /api/outlook` draws (the accounts in free to
spend, what is expected on them, the usual day-to-day spending every day), until 31 days after the
day and at least 60 days ahead. `lowest` is the lowest balance from the day on with the payment,
`lowestWithout` the same without it. `verdict` is `yes` when `lowest` stays at or above the safety
buffer, `tight` when it stays at or above zero, `no` below zero. `room` is the most that fits on
that day with the buffer kept. When the day is before the next income, `freeToSpend` is free to
spend now and `withinFreeToSpend` whether the amount fits it (free to spend also keeps apart what
is set aside for goals and bills, the balance line does not); after the next income both are null.
A day in the past or further ahead gives 400 with `field: "on"`. To keep the payment, the web app
posts it to `POST /api/expected`.

### `GET /api/outlook/step`

One step when the balance is sliding. `perMonth` is how the level of the balance (its average over
30 days) changed per month, `falling` whether that is a fall of €20 or more. Then `step` is one of:

```json
{ "kind": "budget", "categoryId": "…", "name": "Eating out", "icon": "🍽️", "now": 36000, "usual": 9000, "amount": 9000, "saves": 27000 }
{ "kind": "subscriptions", "count": 4, "perMonth": 5300 }
```

`budget` is the category of everyday spending (as in the budget proposal, without a budget yet)
where the last 30 days were furthest above a usual 30 days (the 90 days before, divided by three),
by €20 or more; `amount` is the budget the web app sets with `PUT /api/budgets/:categoryId`.
Without such a category the step points at the subscriptions; without those `step` is null.

### `GET /api/allowances`

The allowances check: for care allowance (`care`), rent allowance (`rent`) and childcare allowance
(`childcare`), whether the user gets it or may be missing it. A signal from the bank data, not a
calculation of what someone is entitled to.

```json
{ "year": 2026, "partner": false, "incomePerYear": 2280000, "assets": 717000, "open": 2,
  "url": "https://www.belastingdienst.nl/toeslagen",
  "items": [{ "kind": "care", "name": "Care allowance", "status": "possible",
              "why": "You pay a health insurance and get no care allowance. About €22,800 a year comes in after tax, well below the limit of €40,857 before tax: it can be up to €129 a month.",
              "receivedPerMonth": null, "maxPerMonth": 12900, "conditions": "You are 18 or older …", "answer": null }] }
```

What the app looks at, over the last three months unless said otherwise:

- **What is paid**: a health insurance (category `living.health.insurance`), rent
  (`living.housing.rent`; with a mortgage and no rent, rent allowance is `not_applicable`) and
  childcare (`living.children.childcare`). Without the cost the allowance is `not_applicable`.
- **What comes in**: an incoming payment whose description names `ZORGTOESLAG`, `HUURTOESLAG` or
  `KINDEROPVANGTOESLAG` makes that allowance `received`, with the last amount. Money from the
  allowances office that names none of them means no allowance is called `possible` (it may be that
  one): `check` instead.
- **Income** (`incomePerYear`): what came in on the accounts in free to spend in the last six full
  months with bank data, in categories of income, without the allowances themselves, per month
  times twelve. This is income after tax; the limits are on income before tax. At or above the
  limit: `unlikely`. Below 65% of the limit: `possible` (close to the limit the allowance is a few
  euros). In between, or without a full month of data: `check`. Rent under €450 a month, or rent
  whose description says *kamer* (room), is `check` at most: a room gets no rent allowance.
- **Savings** (`assets`): the balances of all accounts together; above the limit of an allowance it
  is `unlikely`.
- **Partner**: a confirmed life event *living together* or *wedding* means the limits for two.

The limits are the final figures of `year` (`FIGURES` in `apps/backend/src/allowances.ts`; 2026:
care allowance up to €40,857 income alone and €51,142 together, savings up to €146,011 and
€184,633, at most €129 and €246 a month; rent allowance savings up to €38,479 and €76,958, without
a fixed income limit). A year whose figures are not in yet uses the latest year known: add a year
to `FIGURES` when the Tax Office publishes its final figures. Childcare allowance has no income
limit: paid childcare without the allowance is `possible`.

Two more lines stand in the same list (`apps/backend/src/reminders.ts`). Every line carries `label`
(what the status means there, or null for the usual words), `url`, `actionLabel` and `doneLabel`.

- **`student_travel`**, the student travel product, from incoming payments that say
  `STUDIEFINANCIERING` in the last 200 days. Came in at least twice and not in the last 45 days:
  `possible` with the label *Stop it in time* (the product does not stop by itself and DUO fines
  every half month it stays on the card; the app names no amount). Still coming in and €40 a month
  or more paid for public transport (`transport.public`, last three months): `check`. Otherwise
  `not_applicable`.
- **`tax_return`**, the return over last year, from 1 March up to and including 30 April, for a user
  with salary (`income.salary`) in that year; outside those days `not_applicable`. Less than
  €14,000 of salary in the year, or salary in ten months or fewer while the bank data covers the
  whole year: `possible`, *You may get money back*. Otherwise `check`, *Open until 1 May*.

`open` counts the items that are `possible` or `check` and not answered. `POST
/api/allowances/answer` with `{ "kind": "care" | "rent" | "childcare", "answer": "applied" |
"not_for_me" | null }` keeps what the user said for that year (table `allowance_answer`); null
takes it back.

The daily refresh (step *Allowances*) adds the rule `allowance_possible` and sends the nudge *You
may be missing out on …* once a year for each allowance that is `possible` and not answered; it
opens Home. `check` gives no nudge. The same step sends *Stopped studying? Stop your student travel
product* (rule `student_travel_stop`) once for each time the student finance stops, and for the tax
return (rule `tax_return_due`) one nudge when the period opens and one from 17 April, unless the
user answered that line. An answer counts for the calendar year.

### `GET /api/income/rhythm`

For income that is not the same every month.

```json
{ "months": [{ "month": "2026-08-01", "income": 220000 }, { "month": "2026-09-01", "income": 80000 }, { "month": "2026-10-01", "income": 85000 }],
  "average": 128333, "lowest": 80000, "highest": 220000, "careful": 80000, "varies": true,
  "monthlyCosts": 95000, "carefulLeaves": -15000, "buffer": 0, "suggestedBuffer": 15000 }
```

`months` are the full calendar months with bank data, six at most, with what came in on the
accounts in free to spend (categories of income, not money between own accounts). `careful` is the
lowest month, from three months on. `varies` is true when the lowest is more than a fifth below
the average; the web app shows the card on Home only then. `monthlyCosts` is the fixed costs and
usual day-to-day spending of the year ahead's usual month. `suggestedBuffer` is what a careful
month is short, rounded up to €50, when that is more than the buffer set now. Free to spend itself
is not changed: it counts only income expected from a pattern.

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
   "occurrences": 24, "confidence": 0.83, "status": "active", "seenTwice": false, "confirmed": false,
   "category": "Living › Housing › Energy", "account": "Current account" }]
```

`status` is `candidate` (found, not certain enough: ask the user), `active` (used in predictions),
`paused`, `rejected` or `ended` (no payment for more than one and a half cycle; for a pattern seen
twice, see below).

Most patterns need three payments (a weekly one five, a yearly one two). A fixed cost going out
(the categories of fixed costs, or a merchant marked as a subscription) and a salary or benefit
coming in make a monthly pattern after two payments, when they are 26 to 34 days apart (also
across February) and their amounts are within a tenth of each other. Such a pattern has
`seenTwice: true` until the third payment, or until the user confirms it. On the example data the
third payment came as predicted 97 times out of 100 for fixed costs, 100 for benefits and 80 for
salaries (most others came on the day at another amount: holiday pay, a job with changing hours);
other payments only half of the time, so they still need three
([design](designs/two-payment-patterns.md)). A pattern seen twice is never reported as missed: no
`missed` item and no `recurring.series_missed` event. It ends without a word once its third payment
is more than five days late, or when its payments no longer make a monthly rhythm. `seenTwice` is
also on the items of `GET /api/home` and `GET /api/free-to-spend/explain`, and on
`GET /api/recurring/:id/prediction`.

A pattern is the regular payments to one counterparty on one account. An extra bill from the same
counterparty in between (a health insurer's deductible bill, a yearly settlement) is left out: of two
payments going out closer than half a period, the one nearer the usual amount stays, and the rhythm
is found again without the other.

### Predictions and banking days

A pattern with a monthly or longer rhythm is checked for a fixed day of the month
(`dayPattern` in `apps/backend/src/recurring.ts`). The dates of its last twelve transactions are
compared with every day 1 to 31 under three rules:

| Rule | When the day is a weekend or TARGET holiday | Typical for |
|---|---|---|
| `before` | the banking day before it | salary |
| `after` | the next banking day | direct debits, mortgage, rent |
| `none` | it stays on that day | card subscriptions |

The day and rule that explain most dates win, and must explain at least 60% of them. When the day
never fell on a non-banking day there is no evidence yet: income is then assumed to come earlier and
a payment to go later. The next payment is predicted from the day it is *meant for*
(`recurring_series.next_nominal`) and then moved by the rule, so one early salary does not shift all
later predictions. Forecast items carry `nominal` and `why` when they were moved. Patterns without a
fixed day, weekly ones and the ones a user added keep the earlier behaviour.

`GET /api/recurring/:id/prediction` explains one pattern: its rhythm, `dayOfMonth` and `dayRule`,
`amountFrom` (how many of the latest amounts set the expected amount), `upcoming` (the next four dates
with `nominal` and `why`) and `transactions` (the latest 24 behind it, each with `nominal`, `moved`,
`why`, `offDay` and `usedForAmount`), with `category` (its name), `categoryPath` (such as
`transport.bike`) and `icon`. The web app opens it from every prediction on Home and Outlook
and from Recurring.

![How a prediction is explained](app/prediction.png)

### Calculations

How calculations are stored, combined and executed, and where results go, is in
[calculations.md](calculations.md).

A calculation is a graph: blocks (`nodes`), connections (`edges`, each into a named input `port`
of the target block) and the block that is the result (`output`). Free to spend is the built-in
calculation `sys.free_to_spend` and is evaluated by the same engine; built-in calculations are
read-only.

```json
{
  "name": "Spending vs last month",
  "description": "Am I spending more than at this point last month?",
  "graph": {
    "nodes": [
      { "id": "now",    "type": "spending", "params": { "period": "this_month" }, "x": 40, "y": 30 },
      { "id": "before", "type": "spending", "params": { "period": "same_days_last_month" }, "x": 300, "y": 30 },
      { "id": "change", "type": "percent_change", "x": 560, "y": 30 }
    ],
    "edges": [ { "from": "now", "to": "change", "port": "a" }, { "from": "before", "to": "change", "port": "b" } ],
    "output": "change"
  }
}
```

A value is `{"type": "money" | "number" | "percentage" | "boolean", "value": …}`; money is in
cents, and `value: null` means "no value", with `why`: the reason in a sentence (too little bank
data, a division by zero, nothing to read; see *Too little bank data* below). A block that gets no
value from an input passes its reason on. Preview and detail return the value or the problem of
every block, which the editor shows on the block:

```json
{
  "result": { "value": { "type": "percentage", "value": -20.49 } },
  "nodes": {
    "now":    { "value": { "type": "money", "value": 149138 } },
    "before": { "value": { "type": "money", "value": 187563 } },
    "change": { "value": { "type": "percentage", "value": -20.49 } }
  }
}
```

A block with a problem has `{"error": "Connect \"B\""}` instead of a value. Saving is refused
(400) while the result has a problem or when a calculation would end up using itself.

Block types (`GET /api/calculations/catalog` is the authoritative list):

| Group | Types |
|---|---|
| Your money | `spending`, `income`, `transaction_count` (params `period`, optional `category`), `net_cashflow`, `savings_rate` (`period`), `necessity_spending` (`period`, `necessity`: `essential` or `non_essential`), `merchant_spending` (`period`, `merchant`), `tag_spending` (`period`, `tag`), `balance` (`scope`), `account_balance` (`account`), `day_to_day` (*Usual spending per day*: `months` `3`, `6` or `12` full months back, default `6`; `measure` `median`, a typical month, or `average` over all the days, default `median`; `spending` `day_to_day` (without fixed costs), `fixed` (fixed costs only: payments that belong to a recurring pattern, and payments in the categories of fixed costs, housing, phone, health insurance, childcare, car insurance and road tax, subscriptions, loans and taxes, or to a merchant marked as a subscription, also before they are a pattern), `all`, `essential` or `non_essential`, default `day_to_day`; without settings it is the number free to spend uses) |
| Your habits | `average_per_day`, `average_payment`, `largest_payment`, `no_spend_days` (`period`, optional `category`), `latest_payment`, `days_since_payment` (optional `category`), `fixed_costs`, `regular_income` (optional `category`: only the patterns in those categories), `irregular_bills_monthly` |
| Your money (added) | `average_balance` (the balance averaged over the last 30 days; `scope` `free_to_spend`, the default, or `all`), `balance_trend` (change of that average per month; `scope` as before, `months` `3` (default), `6` or `12`; with a shorter history as far back as there is one, in whole months; negative when it goes down). No value with less than 30, or 60, days of bank data |
| What is coming | `bill_reserve`, `projected_spending`, `seasonal_expected`, `seasonal_high`, `seasonal_low` (optional `category`), `projected_balance`, `lowest_balance`, `expected_payments`, `expected_income` (`window`, optional `category`), `days_left`, `safety_buffer`, `goal_reservations` |
| Your goals | `goal_balance`, `goal_target`, `goal_remaining`, `goal_progress`, `goal_pace`, `goal_expected`, `goal_needed_per_month`, `goal_days_left`, `payday_set_aside` (optional `goal`, not for the last one: without it all goals together, or in a goal nudge the goal it is about) |
| Numbers | `constant` (`value`, `unit`), `calendar` (`what`: `day_of_month`, `days_in_month`, `days_left_in_month`, `weekday`, `month`, `day_of_year`, `days_left_in_year`), `bank_data_months` (full calendar months of bank data before this month, from the first transaction on any account, counted as the guard counts them; `0` without a full month or without bank data, never no value) |
| Math | `add`, `subtract`, `multiply`, `divide`, `percent_change`, `percent_of`, `min`, `max`, `abs`, `fallback` (A, or B when A has no value), `round` |
| Logic | `compare` (`op`: `gt`, `gte`, `lt`, `lte`, `eq`, `neq`), `between` (ports `a` value, `b` low, `cond` high), `has_value`, `and`, `or`, `not`, `if` (ports `cond`, `a`, `b`) |
| Calculations | `calculation` (`calculation`: id of another calculation) |

Periods: `today`, `yesterday`, `this_week`, `last_week`, `last_7_days`, `previous_7_days`, `this_month`,
`last_month`, `same_days_last_month`, `last_30_days`, `previous_30_days`, `last_90_days`, `this_quarter`,
`last_quarter`, `avg_3_months`, `avg_6_months`, `avg_12_months`, `same_month_last_year`, `this_year`,
`same_days_last_year`, `last_year`, `last_12_months`. The catalog also lists the merchants you paid, your
tags, accounts and goals, for the blocks that take one.

Two-input blocks use ports `a` and `b`. The engine checks kinds: amounts and plain numbers cannot
be added together, an amount times a percentage is an amount, comparisons give true/false.

#### Categories, income pattern and the financial month in blocks

- **Several categories.** Every block with a *Categories* parameter takes one category id or a list
  of ids (`"category": ["…", "…"]`); nothing chosen means all. A category counts with everything
  below it, and a transaction is counted once even when a category and its parent are both chosen.
  Calculations saved with a single id keep working. The catalog marks such a parameter with
  `multiple: true`; the editor shows a list to tick.
- **Your income pattern** (group *Your habits*) reads one fact about the regular income:
  `follows_month` (yes/no: one clear monthly income), `regular_incomes`, `main_income`,
  `main_income_day`, `days_since_income`, `second_income_share`.
- **Today in the calendar** also knows `day_of_financial_month`, `days_in_financial_month` and
  `days_left_in_financial_month`.

#### Named outputs

A calculation has one result and, next to it, up to 12 **named outputs**: values of other blocks in
the same graph that are offered under a name. They are stored in the graph:

```json
{ "nodes": [...], "edges": [...], "output": "left",
  "outputs": [{ "name": "spent", "node": "b1" }, { "name": "budget", "node": "b2" }] }
```

- Names are lower case with digits and `_` (30 characters at most); `result` stands for the result itself.
- Every endpoint that evaluates a calculation returns `fields` (name → value or error) next to
  `result`; a calculation is only saved when all its named outputs evaluate.
- The **Calculation** block takes an optional `field`, so another calculation can use one named
  output instead of the result. The catalog lists each calculation's `fields` with their kind.
- In the editor: *+ Name this output* under a block.

#### Too little bank data, and a guard

Blocks never guess when the bank data is too short; they give no value with the reason:

| Block | No value when |
|---|---|
| Every block with a `period` (spending, income, number of payments, left over, savings rate, essentials, merchant, tag, spending per day, average payment, round-ups, largest payment, days without spending) | The bank data (from the first transaction) covers less than nine tenths of the period: *Only 1 of 3 months of bank data*, or *Your bank data starts on 15 Oct 2026, after this period starts (1 Jan 2025)* |
| `day_to_day` | No full month with spending of the chosen kind: *Needs a full month of bank data; it starts on …*, or *There is no bank data yet*. A month counts when the bank data covers at least nine tenths of it, as for the periods above; the month the data starts in is left out when it starts later. With fewer months than asked, it uses the ones there are |
| `average_balance`, `balance_trend` | Less than 30 days, or 60 days, of bank data |
| `projected_spending` | The bank data starts after this month did |
| `seasonal_expected`, `seasonal_high`, `seasonal_low` | No full month of bank data |
| `income_pattern` (`main_income`, `main_income_day`, `second_income_share`, `days_since_income`) | No regular income found (`main_income` was €0 before) |
| `savings_rate`, `average_payment`, `latest_payment`, `days_since_payment`, goal percentages and `goal_days_left` | No income, no payment, or no (open) goal |

Free to spend counts *usual spending per day* as €0 until there is a full month of bank data, as
before; its graph now does that with a `fallback` block, so the reason shows when it is opened.

A **guard** is what a calculation needs as a whole before its outcome counts, stored in its graph:

```json
{ "nodes": [...], "edges": [...], "output": "month",
  "guard": { "months": 3, "income": true, "otherwise": "sentence", "sentence": "Back once there are three months of bank data" } }
```

- `months`: at least this many full calendar months of bank data (1 to 24); `income`: a regular
  income found. At least one of them.
- `otherwise`, when it is not met: `nothing` (the result and the named outputs have no value, with the
  reason as `why`; widgets stay away and rule conditions are not true), `sentence` (the same, with
  `sentence` as `why`, which widgets show instead of their picture; without one, the reason), or
  `calculation` (the result and the named outputs of `calculation`, which must give the same kinds;
  saving is refused otherwise, and it counts as a calculation this one uses).
- The blocks keep their values, so the editor still shows them. Preview and detail answer `guard`:
  `{ "met": false, "why": "Only 1 of 3 full months of bank data so far", "otherwise": "sentence" }`.
- `GET /api/widgets` gives a widget on such a calculation `notice` (the sentence) and no `data`.

These calculation routes are in the API contract (`packages/api-contract/src/calculations.ts`):
`GET /api/calculations`, `GET /api/calculations/{id}`, `POST /api/calculations`,
`PUT /api/calculations/{id}` and `POST /api/calculations/preview`.

#### Trying a calculation on an example person

A calculation has to work for every user, also one with little bank data or no regular income.
`POST /api/calculations/preview` takes an `example` to work the graph out for an example person
instead of your own data:

```json
{ "graph": { ... }, "example": { "person": "working_home", "data": "two_months" } }
```

- `person`: a key from `GET /api/prototypes`. `data`: how much bank data they have, counted back
  from today: `two_years` (all of the example data), `six_months`, `two_months`, `three_weeks`, or
  `none` (no accounts and no bank data yet; only their buffer and goals).
- The person is made up for the request in a transaction of its own (`onExample` in
  `src/examples.ts`): the prototype's data cut to that start, loaded as history and worked out like
  a real user (patterns, outlook, free to spend), so every block and the guard read them as they
  would read someone in that situation. The once-a-day work (scheduled rules, measures, payments
  due) is left out. Then everything is rolled back: nothing of them is committed, no one else sees
  them, they get no nudge or push.
- Calculation blocks use your own calculations and the built-in ones.
- It takes about 0.7 to 2 seconds. One try at a time per user: another while one is running is
  answered `429 { "error": "Still trying the previous change" }`. The editor sends one at a time.
- A person that does not exist: `400 { "error": "Choose an example person", "field": "example.person" }`.

#### Widgets from your own calculations

A widget shows one calculation on a screen as a card with a picture. Each part of the picture is
filled by the result or a named output.

| Picture | Parts |
|---|---|
| `number` | `value` |
| `progress` | `value`, `target` |
| `compare` | `a`, `b` |
| `band` | `value`, `low`, `high` |

| Endpoint | Purpose |
|---|---|
| `GET /api/custom-widgets/options` | The pictures with their parts, and the screens (`home`, `insights`, `outlook`, `goals`) |
| `GET /api/custom-widgets?calculation=<id>` | The user's widgets, each with `problem` when it cannot be drawn now |
| `POST /api/custom-widgets`, `PUT /api/custom-widgets/:id` | `{ calculationId, screen, title, body, visual, fields: { value: "spent", target: "budget" }, showWhen }` |
| `DELETE /api/custom-widgets/:id` | Removes it |

- `body` and `title` may quote outputs: `Spent {{spent}} of {{budget}}`.
- `showWhen` names a yes/no output; the widget shows only while it is yes.
- The parts of one picture must be of the same kind, and not yes/no.
- `GET /api/widgets?screen=` returns these after the measures, with `custom: true`, `visual` and
  `data` (part → value with a label). A widget whose calculation lost an output is left out and
  reports the problem in the list.
- In the web app: the *Widgets* section under a saved calculation.

![A widget made from a calculation with named outputs](app/custom-widget.png)

### `POST /api/transactions/batch`

Stand-in for the Kafka consumers. Safe to repeat: a transaction with a known
`source` + `externalId` is skipped.

```bash
curl -X POST https://pfm.example.com/api/transactions/batch \
  -H "Authorization: Bearer $INGEST_TOKEN" -H "content-type: application/json" \
  -d '{"source":"mybank","transactions":[{"externalId":"t-1","accountRef":"NL00DEMO0000000001","bookingDate":"2026-12-09","amount":-4590,"description":"BEA NR:1 09.12 TANKPUNT PAS012","counterpartyName":"TANKPUNT"}]}'
```

```json
{ "received": 1, "inserted": 1, "duplicates": 0, "unknownAccount": 0, "booked": 0, "freeToSpend": 111802, "pending": true }
```

An unknown `accountRef` creates a current account with that reference and a zero starting balance.
Optional fields per transaction: `currency`, `counterpartyName`, `counterpartyAccount` (when it is
one of your own accounts the transaction is treated as an internal transfer), `status`. Set
`"historical": true` on the request for a backfill. At most 50,000 transactions per call. A
transaction that misses a field is refused with the sentence of that field (`field` is
`transactions`).

Each call categorises and stores the transactions and updates the rollups, in one database
transaction: they are in the lists and totals at once. What follows from them (recurring
patterns, the predictions, free to spend, nudges) is worked out a moment later from a queue, once
for everything that came in for that user meanwhile. The answer then has `"pending": true` and
`freeToSpend` as it was before these transactions (null when it was never worked out).
`RECOMPUTE_DELAY_MS` (default 2000) is how long a user waits after the first transaction of a
burst; with `0` everything is worked out in the request and `pending` is false, as it always is
for a backfill. `POST /api/feeds/transactions` answers `pending` in the same way.

### Nudge rules

A rule says when to look, what must be true, and what to tell you.

```json
{
  "name": "Running low before payday",
  "trigger": { "type": "schedule", "every": "day" },
  "condition": { "match": "all", "checks": [{ "calculation": "<calculation id>", "op": "lt", "value": 100 }] },
  "message": { "title": "Heads up: {{value}} left until payday", "body": "That's {{per_day}} a day." },
  "firingMode": "edge",
  "cooldownDays": 3,
  "offer": { "offer": "screen", "label": "Plan {{free_to_spend}}", "screen": "goals", "item": "payday" }
}
```

- `trigger`: `{"type":"event","event":"transaction_received"}`, with one of the events that
  `GET /api/nudge-rules/options` lists, or
  `{"type":"schedule","every":"day" | "week" | "month"}` with `weekday` (1 = Monday) or
  `dayOfMonth` (1–28). Scheduled rules are checked once per day, when the day changes.
- `condition` (optional): any calculation, built in or your own, compared with a value. Money in
  euros, percentages in percent. For a calculation that is true or false, leave out `op` and
  `value`. Without a condition the rule fires every time its trigger does.
- `message`: placeholders are `{{value}}`, `{{free_to_spend}}`, `{{per_day}}` and, for missed
  payments, `{{name}}`, `{{amount}}`, `{{date}}`. Goal events add `{{goal}}`, `{{milestone}}`,
  `{{balance}}`, `{{target}}`, `{{remaining}}`, `{{progress}}`, `{{pace}}`, `{{expected_by_now}}`,
  `{{needed_per_month}}`, `{{target_date}}` and `{{days_left}}`.
- `firingMode`: `edge` fires when the condition becomes true, `level` every time it is checked
  and true. After firing, the rule stays quiet for `cooldownDays`.
- `offer` (optional): the button its nudges get ([nudge actions](#nudge-actions)).
  `{"offer":"event"}`, the default, keeps what the event offers; with a `label` its main button
  gets that text. `{"offer":"screen","label":…,"screen":…,"item":…}` gives one button that opens
  a screen, optionally at one of its parts (`screens` in `GET /api/nudge-rules/options` lists both,
  with the names the form shows). `{"offer":"none"}`: no button. A `label` (40 characters at most)
  can hold the message's placeholders. Amounts and accounts are never part of a rule: a payment to
  fill in comes from the nudge's own event. The choice is stored with the rule version
  (`nudge_rule_version.action`); left out, a new version keeps what the event offers.

Rules are evaluated in the same database transaction as the recalculation that triggered them.
A backfill (`"historical": true`) does not fire `transaction_received` rules. A calculation that
a rule uses cannot be deleted. A new household starts with three rules: a payment that did not
arrive, running low before payday, and spending more than last month.

Conditions: a rule takes one to five checks, joined with `"match": "all"` or `"any"`:

```json
{ "match": "all", "checks": [
  { "calculation": "<id>", "op": "lt", "value": 100 },
  { "calculation": "<id>", "op": "gt", "compareTo": "<other calculation id>" } ] }
```

`{{value}}` is the first check's calculation, `{{value2}}` the second, and so on.

The rule is described in the API contract (`NudgeRules` in `packages/api-contract/src/nudges.ts`).
A rule that is not filled in well is answered `400 { error, field }`, `error` being the sentence the
rule form shows ("Choose a day of the month (1 to 28)"). `POST /api/nudge-rules/test` takes the same
rule and answers `outcome`, `error` (why the condition could not be worked out, or `null`),
`values` (each condition's value today, as text), `title`, `body`, `actions` (the buttons as the
nudge would get them) and `filled` (the event brings a payment of its own, which the button fills
in on Pay). A rule in `GET /api/nudge-rules` carries its `offer`, `fired` (nudges sent) and `acted`
(how many of those were followed: one of their buttons was used). Changing, switching or
deleting a rule that is not yours, or no longer there, answers 404.

### Nudge actions

Every nudge in `GET /api/nudges` (and in `nudges` on `GET /api/home`) carries `actions`: what the
user can do about it, at most two, the main one first. An action names a screen, and where needed
a part or an item of it, or a payment to fill in on Pay with the nudge's own numbers, so nothing
has to be typed. The user still checks and confirms the payment.

```json
{ "label": "Try again", "screen": "pay",
  "payment": { "from": "<account id>", "iban": "NL91ABNA0417164300", "name": "Landlord", "amount": 2000, "description": "Rent" } }
{ "label": "Check or pause it", "screen": "recurring", "item": "<recurring payment id>" }
{ "label": "Adjust your goal", "screen": "goals", "item": "<goal id>" }
{ "label": "Pause or move it", "screen": "pay", "item": "scheduled" }
```

- `screen`: `home`, `pay`, `recurring`, `goals`, `preferences`, `insights`, `outlook`,
  `mortgage`, `free-to-spend`, `picture` or `investments`. `item` is what the nudge is about, or a
  part of the screen:
  - what it is about: on Recurring the id of the recurring payment (a loan, an insurance, an
    investment plan too); on Goals the id of the goal (`goal_checked`) or of the life event
    (`home_bought_seen`); on Mortgage the id of the loan part (`mortgage_rate_ending`,
    `mortgage_savings_target`, `mortgage_end_date`: the id of its recurring payment);
  - a part: on Pay `scheduled`, `asked`, `owed`; on Goals `payday`; on Preferences `accounts`,
    `cover`, and a group (`free-to-spend`, `saving`, `your-financial-month`, `predictions`).

  The web app opens `#<screen>/<item>`. Recurring opens that payment; any other screen scrolls to
  the element with the id `<screen>-<item>` (the goal's card, the loan part's row, the part) and
  marks it for a moment. Pay with a payment opens as `#pay?from=…&iban=…&name=…&amount=…&desc=…`.
- `payment`: any of `from` (your account), `iban` (your own account or someone else's), `name`,
  `amount` (cents) and `description`.
- Where they come from: the part of the app that raises the event, when it knows the numbers (a
  failed transfer or scheduled payment: the same payment again; a scheduled payment or bill that does
  not fit: what is short, into its account; a request someone sent you: the amount, to them).
  Otherwise the event's own action (a missed payment opens that recurring payment). A rule on a
  schedule opens the screen of its measure's widget, or of the app's number it looks at (free to
  spend). Events that only tell (a bill was covered, a payment went through) have none. Rules you
  make yourself get the action of their event the same way, unless the rule chose otherwise
  (`offer`: its own text, a screen of its own, or no button).
- The actions are stored with the nudge when it is sent. A nudge from before actions existed gets
  those of its event or measure. They are also in the `nudge.created` and `push.requested` events.

### Reporting and the admin side

`GET /api/reporting` is what the *Reporting* screen shows. An administrator gets all users,
anyone else only their own.

| Part | What it holds |
|---|---|
| `runs` | The last 60 recalculations: user, what triggered it (`cause`, `detail`), start, duration, the time per step (find recurring patterns, predict payments and income, work out free to spend, check nudge rules), counters (`transactionsRead`, `groupsExamined`, `patternsFound`, `activePatterns`, `predictionsWritten`), free to spend before and after, and every nudge rule that was checked with its outcome and why it did or did not send |
| `rounds` | The last 10 rounds over all users (at start and when the day changes): users, how many at the same time, how long the round took, the added-up work and how many failed |
| `changes`, `results` | Stored calculation results that changed (old value, new value, cause) and the latest stored results |
| `nudges` | The last 40 nudges with the rule and event behind them |
| `messages` | The last 100 events in the outbox: topic, key (the user), type, payload, and whether the relay handed them over |
| `method` | How predictions are made today: `refreshConcurrency`, the data read (`all booked transactions`) and `preparedData: false` |

A run is recorded in the same transaction as the work, so a run that failed leaves no row. Runs
and rounds are kept for 30 days.

**Predictions: when, how long, how many at once.** Predictions are made again for one user
whenever that user's data changes. A change the user makes is worked out inside the request.
Transactions from a feed queue their user (`recompute_queue`), and `REFRESH_CONCURRENCY` workers
(default 4, at most 8) bring the users in the queue up to date, each in its own transaction.
After the day changes every active user is put in that queue at a moment of their own within
`DAY_ROLL_SPREAD_MINUTES` (default 60); at start only the users who did not have their day yet. A
user whose first request of the day comes before their turn is brought up to date in that request.
Of the predictions only those that changed are written (`predictionsChanged` in a run's counters).
After a feed, pattern detection reads only the counterparties that got transactions; once a day
and after other changes it reads the user's whole booked history. `queue` in the answer says how
many users wait now, how long the longest is past their moment, and how many jobs were given up
after five attempts; `method` has the two settings.

**Events.** Besides transfer requests, the app now writes these to the outbox on `pfm.events.v1`,
keyed by user: `free_to_spend.updated`, `recurring.series_detected`, `recurring.series_ended`,
`recurring.series_missed`, `nudge.created`, `account.refresh_requested` and `account.consent_renewed`. Every payload carries `historical`. There is still
no Kafka: `POST /api/outbox/relay` (administrators) stands in for the relay and now hands over
these events as well as the transfer requests.

**Who sees the admin side.** Calculations, nudge rules, Reporting and Admin are marked as admin
in the app (amber, with a strip on top of each page). `GET /api/admin-access` returns
`{ access, canChange }`; an administrator sets it with `PUT /api/admin-access` and
`{ "access": "everyone" | "administrators" }`. The default is `everyone`. With `administrators`,
other users no longer see those pages and `/api/reporting`, `/api/calculations`,
`/api/custom-widgets` and `/api/nudge-rules` answer 403 for them; their own widgets, tiles and
nudges keep working. `GET /api/me` returns `adminParts` and `adminAccess`. Your own accounts moved
from Admin to Preferences, because they are yours and not part of managing the app.

![The reporting screen](app/reporting.png)

### Care: how well the app looks after its users

An admin page (`#care`, `apps/web/src/care.tsx`, `apps/backend/src/care.ts`) that states what the
app is for and measures it. It follows the setting for who sees the admin side.

`GET /api/care` returns today's scores; `POST /api/care/refresh` works them out again for every
active user first.

```json
{ "today": "2026-12-10", "average": 78, "answer": 84, "outcome": 73, "label": "Well arranged",
  "bands": [{ "label": "Well arranged", "users": 7, "share": 88 }],
  "questions": [{ "key": "spend", "question": "Can I spend this?", "answer": "…", "where": ["Home"], "stress": "…",
                  "weight": 18, "score": 94, "scoreAnswer": 98, "scoreOutcome": 88, "users": 8, "low": 0 }],
  "calm": [{ "title": "One honest number", "how": "…", "where": "Home" }],
  "users": [{ "id": "…", "name": "…", "total": 80, "answer": 86, "outcome": 75, "label": "Well arranged",
              "parts": [{ "key": "spend", "score": 100, "answer": 100, "outcome": 100,
                          "indicators": [{ "label": "A regular income is recognised", "value": "one monthly income", "points": 100, "side": "answer" }] }],
              "traits": { "income": "One monthly income", "housing": "Pays rent" } }],
  "well": [{ "trait": "fixed", "traitName": "Fixed costs", "value": "40 to 60% of income", "users": 3, "share": 38,
             "score": 90, "difference": 12, "strongest": "Do I keep my spending in hand?", "weakest": null }],
  "improve": [], "buckets": [], "history": [{ "day": "2026-12-10", "score": 78, "users": 8 }] }
```

**Two sides.** Every indicator belongs to one of two sides. *The app's answer* (`answer`) is what
the app does: it found the income, it has a prediction, its categories were right. *How users
fare* (`outcome`) is what happens to the user: no days below zero, goals on pace, spending within
the usual. A question, a user and the whole page each get a score per side next to the score of
both together, so a question can read "the app answers it well, yet users are not better off".
In a question's entry the two are called `scoreAnswer` and `scoreOutcome`, because `answer` there
is the text of the answer.

**The questions and what is measured.** A question's score is the average of its indicators that
apply; the total is the average of the questions weighted as below. An indicator that cannot be
judged yet (no spending, too little history) is left out instead of counting as zero or as full.
A question without any indicator that applies (*What do I owe* for a user without a loan,
*Are we square* for a user who shares no costs) has no score for that user and does not count in
their total; `users` in a question's entry says for how many users it counts.

| Question (weight) | The app's answer, each 0 to 100 | How users fare, each 0 to 100 |
|---|---|---|
| Can I spend this? (18) | A regular income is recognised (one monthly 100; otherwise 85 once income came in during three full months, so the app can name a careful month; else several or not monthly 60, none 0); free to spend is worked out | Free to spend is not negative (negative 30) |
| Will I make it to payday? (18) | The balance is predicted for the next 60 days; a buffer is set | Lowest predicted balance in 60 days (at or above the buffer 100, above zero 60, below 0); days below zero in the last 90 (none 100, up to 3: 60, up to 10: 30) |
| Where does my money go? (12) | Share of spending in the last 90 days with a category; share at a recognised merchant (100% gives 100, 50% or less gives 0); categories the user did not have to correct (none corrected 100, 10% of payments corrected 0) | |
| What is coming up? (12) | Recurring patterns found (3 or more 100, some 50); their average certainty; recurring payments of the last six months that came within a few days of the usual gap and within 10% of the amount (100% gives 100, 70% or less gives 0; from three payments) | Expected payments that did not come (none 100, one 50) |
| Am I getting ahead or falling behind? (8) | Enough history to show a trend | Trend of the balance per month (not falling 100, down to 0 at a fall of 10% of income); savings rate against the rate aimed for |
| Will I reach what I am saving for? (8) | Has a goal | Share of goals on pace |
| Do I keep my spending in hand? (5) | Has a budget (100), or two months of history so the app can propose one (60) | Spending this month against the usual by this day of the month (up to 100% of usual 100, 150% gives 0), which needs no budget; share of budgets not exceeded |
| Can I stop thinking about it? (7) | Nudges in 30 days (up to 3 a week 100, up to 6: 60, more 20); nudges followed, of those the user followed or put away in 90 days; nudge rules the user silenced (none 100, up to 2: 70, more 40) | Nudges the user said helped, of the answers to *Did this help?* in 90 days; nothing left open (missed payments, ended bank permissions) |
| What do I owe, and when am I rid of it? (5) | Loans shown with the user's own figures instead of an example | Loan payments as a share of income (up to 10% gives 100, to 20%: 70, to 30%: 40, more 10) |
| Are we square? (3) | Repayments of a split payment the app recognised by itself | Shares paid back or still within their expected day; requests to the user that are past their date (none 100, one 50) |
| Can I afford this step? (4) | A year of history to predict from (100, six months 60, less 30); has planned a one-off payment or a life event | What is planned fits: the lowest predicted balance stays above the buffer (above zero 60, below 0) |

75 and up reads *Well arranged*, 50 to 74 *Partly arranged*, below that *Needs attention*.

**Groups.** Each user gets characteristics from their own data: kind of income, income per month
(under €1,000, to €2,500, over), housing (rent, mortgage, none), costs for children, savings,
fixed costs as a share of income, history in the app (under or over six months) and whether there
are accounts at other banks. Per group: number and share of users, average score, the difference
with the average of all users, and the question on which the group is furthest behind (or ahead
of) everyone. A group is listed under *do well* or *need to improve* from three points difference;
a characteristic that every user shares is not listed. With few users one person moves a group,
and the page says so under 20 users.

**Kept per day.** The daily round stores the score of every user in `care_score`
(`user_id`, `day`, `total`, `parts`, `traits`), 400 days back, so scores and the make-up of the
groups can be analysed later. A score stored before the questions changed is worked out again
when the page is opened. The score reads only what the app already keeps (no screen views are
recorded for it) and is not shown to the user.

![Questions and answers](app/care-questions.png)

![Who we do well for](app/care-groups.png)

### Users and sign-in

`POST /api/login` takes `{"password"}` for the first user (the password set as `APP_PASSWORD`) or
`{"name","password"}` for a user added under Admin. A wrong or missing password gives 401; a name
or password that is not text gives 400. Each user has their own accounts,
transactions, calculations and nudge rules. Passwords of added users are stored as salted scrypt
hashes. A blocked user is signed out at the next request.

### Accounts at other banks (PSD2)

An account with `source: "psd2"` is read at another bank with the user's permission (consent).
That permission lasts 180 days and then has to be given again. `GET /api/accounts` and
`GET /api/home` give such an account a `connection`; for an account held here it is `null`.

| Field | Meaning |
|---|---|
| `refreshedAt` | When the other bank was last asked for balance and transactions |
| `consentExpiresAt` | Until when the permission runs |
| `daysLeft` | Whole days until then; zero or less when it has ended |
| `state` | `ok`, `expiring` (14 days or less left), `expired`, or `unknown` when no end date is known |
| `emulated` | `true` for the made-up accounts of the demo and example data |

| Call | What it does |
|---|---|
| `POST /api/accounts/{id}/refresh` | Asks for the latest. Writes the event `account.refresh_requested` and sets `refreshedAt`. Refused with 409 when the permission has ended, with 400 for an account held here. Returns the connection and `transactions`, the number that came in |
| `POST /api/accounts/{id}/consent` | Gives the permission again for 180 days and writes `account.consent_renewed` |

There is no connection to a real bank. The refresh request is an event for the service that would
talk to the banks; its answer comes in through the [transaction feed](#data-feeds-the-kafka-records-by-hand).
For made-up accounts (`emulated`) the answer is made up on the spot: a payment on about half of
the days since the last refresh, 30 days at most, the same every time for the same account and
day. Renewing would, with a real bank, send the user to that bank to approve.

The nudge event `consent_expiring` fires once when a permission comes within 14 days of its end
and once when it has ended (placeholders `{{name}}`, `{{when}}`, `{{valid}}`, `{{date}}`,
`{{days}}`); the rule *Permission for an account at another bank runs out* is added the first
time it is needed. It is checked at the daily round. Home shows the last refresh under each such
account and a warning when the permission is ending; Preferences has **Refresh** and **Renew**.

An account that is added as, or changed to, `psd2` starts with a permission of 180 days.

![Accounts with their connection](app/account-connections.png)

### The financial picture

`GET /api/picture?months=12` (3 to 36, default 24) gives everything the *Picture* screen shows.
The last month in `months` is the running one: it counts for the balances, not for in and out.

```json
{ "today": "2026-12-10", "months": ["2025-12-01", "…"],
  "worth": { "payment": [], "savings": [], "other": [], "total": [] },
  "income": [], "spending": [], "fixed": [], "saved": [],
  "categories": [{ "id": "living", "name": "Living", "icon": "🏠", "spending": [] }],
  "goals": [{ "id": "…", "name": "…", "target": 180000, "balance": 104000, "targetDate": "2027-04-09",
              "progress": 58, "expectedByNow": 100000, "neededPerMonth": 19300, "daysLeft": 120 }],
  "goalTotals": { "target": 320000, "balance": 135000, "neededPerMonth": 41400 },
  "facts": ["Together your accounts hold €12,600 today. A year ago that was €11,854: €746 more now."] }
```

Every array has one value per month, in cents.

- `worth` is the balance at the end of each month, per kind of account. It is worked back from
  today's balances: the balance a month earlier is the balance minus what the transactions of
  that month added. A balance that was changed in another way is not seen.
- `income` and `spending` come from the monthly rollup and leave out money between the user's own
  accounts. `fixed` is the part of the spending that belongs to a recurring series, `saved` what
  went into the savings accounts.
- `categories` are the top-level categories, largest first.
- `facts` are the sentences under *What stands out* (`observations` in
  `apps/backend/src/picture.ts`). They are read from all the months there are, up to 36, whatever
  period is asked. The last six complete months are compared with the same months a year earlier
  when there are that many months, otherwise with the six before, so holiday pay or December do
  not show up as a trend. The three categories that moved most are mentioned, from €25 a
  month; the heaviest months only when they are well above a usual month. The sentences give
  numbers and carry no verdict: there is no good or bad colour on the screen either.

On the screen each chart has one axis, a legend with the latest values, a tooltip that lists all
lines for the month under the pointer (arrow keys work too) and a table with the same numbers.

![The financial picture](app/picture.png)

### Example data to start with

Six made-up people between 18 and 30, each with their own income and spending behaviour
(`apps/backend/src/prototypes.ts`). A prototype brings a current and a savings account, two years
of transactions ending today, a buffer and one or two goals. Where the table below names them, it
also brings what the example user wrote on their payments (purpose, end date), their products
filled in with example figures (mortgage parts, an investment plan with its funds, insurance,
loans) and their home.

| Key | Who | What stands out |
|---|---|---|
| `student_home` | 19, studying, living with parents | A basic grant, a delivery job with changing hours (more in summer), tuition in ten terms |
| `working_home` | 21, working, living with parents | A full-time wage, board paid to the parents, a first car on a personal loan at KredietBank (€194.90 a month since May 2025, purpose *Car*) and €50 a month to Flexkrediet Noord revolving credit since May, both filled in with example figures; a fixed amount saved each month, less while repaying |
| `student_room` | 22, studying, renting a room | A grant with a loan and a café job; the month is tight and savings are sometimes used |
| `starter_shared` | 25, first job, sharing a flat | A salary with a raise after a year, a student loan at DUO being paid off (filled in as study debt), two trips a year, paying back the parents €150 a month with a payment order at the bank that ends this month, a standing order of €200 a month to the own savings account, €50 a month to Flux Beleggen for half a year that the app asks about, and health and home insurance it has not been told about |
| `couple_renting` | 28, living together, renting | One salary plus a monthly contribution from the partner, a car, saving for a house; €250 a month to an index fund plan at Indexfonds Direct by standing order since February 2025, €1,000 extra in January, with example values; health insurance with two deductible bills and next year's premium, car insurance renewing on 1 March, and a home package the app asks about |
| `family_baby` | 30, married, a baby, own house | Two salaries and a mortgage; since the birth a lower second salary, childcare and its allowance, child benefit; €89.50 a month to Warmtefonds named *Solar panels*, last payment in October 2035, filled in as an energy-saving loan; two adults on one health policy (a €770 deductible, €385 used this year) and a home package covering liability, contents, home and life that renews on 1 January |
| `single_saver` | 34, single, renting an apartment | A good salary, no debts and €1,300 a month to savings by standing order: €38,200 in savings, well past a buffer and the goals, and no investment plan, so the nudge *You could start investing* comes ([room to invest](designs/ready-to-invest.md)) |

| Call | What it does |
|---|---|
| `GET /api/prototypes` | The list: `key`, `name`, `age`, `home`, `summary` (in the API contract, `Reference.prototypes`). The calculation editor also [tries a calculation](#trying-a-calculation-on-an-example-person) on them |
| `POST /api/admin/users` with `"prototype": key` | Adds the user with that example data (administrators), the same as *Start again* with that example: products and home included. Without it the user starts empty |
| `POST /api/data/reset` with `{ "prototype": key }` | Replaces your accounts, transactions, goals and budgets by the example |
| `POST /api/data/reset` with `{}` | Removes your transactions and everything worked out from them (patterns, predictions, nudges, results); accounts, goals and budgets stay |

Preferences, rules, calculations and the sign-in are kept in both cases; the buffer is set by the
example. The data is loaded as history, so it sends no nudges of its own; the first recalculation
follows right after. The same prototype on the same day gives the same transactions; the opening
balance is chosen so that the current account never went below a small amount. Account numbers
are made up (`NL.. SYNT ...`). Preferences has *Start again* for the last two calls.

The examples use nine categories and some twenty merchants that are added to existing
installations at start-up: Mortgage, Children, Childcare, Study, Bike, Going out, Home and
furniture, Insurance, and Investing (counted as money set aside, like a transfer).

![Adding a user with example data](app/user-example-data.png)
![Start again, in Preferences](app/start-again.png)

### Tags and filters

`GET /api/transactions` filters on `q`, `category`, `merchant`, `account`, `tag`, `series`,
`direction` (`in`/`out`), `from` and `to`. Tags are lower case, at most 30 characters and at most
10 per transaction. `GET /api/insights` also returns `tags`: the amount per tag in the period.

### Data feeds: the Kafka records, by hand

Until the Kafka consumers exist, the same records can be posted or typed in under Admin → Data feeds.
They go through the handlers a consumer would call. Each call takes `{"records": [...]}` with 1 to 5000 records
and reports per record what was refused.

| Endpoint | Topic it stands in for | Record |
|---|---|---|
| `POST /api/feeds/transactions` | `pfm.transactions.v1` | `transactionId`, `accountRef`, `bookingDate`, `amount` (cents, negative = payment), `description`; optional `currency`, `status` (`BOOKED`/`PENDING`), `counterpartyName`, `counterpartyAccount`, `category` (a category record without `transactionId`). Add `"backfill": true` next to `records` for history (no nudges). |
| `POST /api/feeds/categories` | `pfm.transaction-categories.v1` | `transactionId`, `scheme` (`pfm`), `code` (category path such as `living.groceries`); optional `confidence`, `sourceSystem`, `decidedAt`. A category you chose yourself is kept. A category for a transaction that has not arrived waits for it for 30 days. |
| `POST /api/feeds/merchants` | `pfm.merchants.v1` | `name`; optional `logoUrl`, `website` (https), `latitude` + `longitude`, `address`, `city`, `country`, `categoryCode`, `descriptors` (texts on the statement), `subscription`. Administrators only. Earlier payments without a merchant that carry a descriptor get this merchant. |

| `POST /api/feeds/direct-debits` | `pfm.direct-debits.v1` | `directDebitId`, `accountRef`, `creditorName`, `amount` (cents), `collectionDate`; optional `currency`, `creditorId`, `mandateId`, `description` or `invoiceRef`, `operation` (`UPSERT`, `CANCEL`). |
| `POST /api/feeds/payment-orders` | `pfm.payment-orders.v1` | `orderId`, `accountRef`, `counterpartyName`, `amount` (cents), `executionDate` (first or next date); optional `frequency` (`once`, `weekly`, `four_weekly`, `monthly`, `quarterly`, `half_yearly`, `yearly`), `endDate`, `counterpartyAccount`, `description`, `operation`. |

**Reservations and bookings.** A transaction record with `status: PENDING` is a reservation: it lowers the balance but is not counted as spending yet.
The same `transactionId` sent again with `status: BOOKED` turns it into the booking, with the final date and amount. A booking is final; later records for that id are ignored.

**Announced and scheduled payments.** An open direct debit or payment order is shown in the outlook on its date(s) with its exact amount, and counts in free to spend.
- *Against a prediction:* when it belongs to a detected recurring pattern (same account and merchant or counterparty), the predicted payment nearest to its date is taken out, so the payment is counted once, with the invoiced amount.
- *Against the booking:* when the booking arrives, the announcement is settled and leaves the outlook. A booking settles it when it names it (`directDebitId` or `paymentOrderId` on the transaction record), or when account, amount and counterparty match within 7 days before to 14 days after the date. A repeating order then moves to its next date.
- A reservation for it hides the announcement, because the balance already reflects it.

`GET /api/commitments` lists them with what they replaced and how they were settled; `DELETE /api/commitments/:id` cancels one.

`GET /api/feeds` returns the topic names, your account references and whether you may send merchants.

### Merchants

`GET /api/merchants?q=` lists the directory with what you spent at each; `GET /api/merchants/:id` gives one with its statement texts.
`POST /api/merchants` and `PATCH /api/merchants/:id` take a merchant record (administrators only).

`GET /api/merchants/{id}/overview` is the page of one merchant for the signed-in user: `merchant` (name, logo, website, place, usual category), `count`, `first` and `last` of the user's payments there, `thisMonth`, `thisYear` and `lastYear` (calendar periods, without what others pay back), `average` (a payment over the last twelve months, or null), `received` (what came back in those months, such as a refund), `months` (the last twelve calendar months with `amount` and `count`, this month last), `recurring` (the active patterns at this merchant with `cadence`, `amount` and `next`) and `payments` (the ten latest transactions, newest first). A reversed payment is left out. The merchant is shared by all users; every figure is the user's own. 404 for a merchant that does not exist and for the placeholder of payments the app could not name.
`GET /api/transactions/:id` carries `merchantLogo`, `merchantWebsite`, `merchantAddress`, `merchantCity`, `latitude`, `longitude` and `externalId`;
the page shows an OpenStreetMap map when the location is known (the map is loaded from openstreetmap.org by the browser).

### Seasonal forecast and rhythm

`GET /api/seasonal?direction=out|in&category=<id>&months=6` returns complete months of history (three years at most), a forecast per month
with `expected`, `low` and `high`, the factor per calendar month, `certainty` (0–1) and `shape` (`too_short`, `steady`, `seasonal`, `trending`, `irregular`).
The range is meant to hold about 8 months in 10: it follows how far past months strayed from the pattern, and widens with a short history and further ahead.

`GET /api/rhythm?direction=&category=` looks inside the months over the last year: totals per week with the next four weeks and their range,
the average per day of the month with how much of a month is usually done by each day, the pace of the running month (`projected`, `low`, `high`),
the average and usual range per weekday, and `spikiness` (share of the total on the heaviest tenth of days: `even`, `mixed`, `spiky`).

Calculation blocks `seasonal_expected`, `seasonal_high` and `seasonal_low` give this month's expectation and range for use in calculations and nudge rules,
for example "spending this month is above the upper limit for the time of year".

### Savings goals

A goal has a name, an optional category, a target amount, a start date, a target date and a balance.

| Endpoint | Purpose |
|---|---|
| `GET /api/goals` | Your goals with their progress: `progress` (% of target), `remaining`, `expectedByNow`, `pace` (% of `expectedByNow`), `neededPerMonth`, `daysLeft`, `milestone`, `nextMilestone`, `state` (`reached`, `ahead`, `on_track`, `behind`, `overdue`, `not_started`) and, for a goal that is behind, `laterDate`: the day the target is reached at the pace so far (what was added since the start, per day; else what is set aside each month), null when there is no pace to go by |
| `POST /api/goals` | Add: `name`, `targetAmount` (cents), `targetDate`; optional `categoryId`, `startDate` (default today), `balance` (cents saved so far), `monthlyReservation` (cents kept out of free to spend each month) |
| `PATCH /api/goals/{id}` | Change any of those fields; `balance` sets what is saved, `deposit` adds to it (negative takes out; not together with `balance`). Returns how many nudges it caused |
| `DELETE /api/goals/{id}` | Remove |

**Pace.** A steady saver follows a straight line from the start date to the target on the target date
(`expectedByNow`). The line starts at zero, or at what was already saved when the goal was added with a
start date of today or later. `pace` is the balance as a percentage of that line: 100 is exactly on
schedule, 90 to 110 counts as on track, lower is behind.

**Nudges.** Two events run a rule once per goal, with its own "becomes true" and quiet period per goal.
In their conditions a goal block without a chosen goal looks at that goal.
- `goal_milestone` fires when a balance change takes a goal past 25, 50, 75 or 100% of its target. What
  was already saved when the goal was added does not count. Taking money out lowers the mark, so a
  milestone can be reached again on a later day.
- `goal_checked` runs every day for each goal that is not reached yet. Use it with a condition, for
  example pace below 90.

**Example configuration.** Added to a household with its first goal (and for the demo household), and
editable under Calculations and Nudges:

```json
{ "name": "Savings pace",
  "graph": { "nodes": [ { "id": "pace", "type": "goal_pace", "params": {} } ], "edges": [], "output": "pace" } }
```
```json
{ "name": "Savings milestone reached",
  "trigger": { "type": "event", "event": "goal_milestone" },
  "condition": null,
  "message": { "title": "{{goal}}: {{milestone}} saved 🎉", "body": "That's {{balance}} of your {{target}} target. Keep it up!" },
  "firingMode": "level", "cooldownDays": 0 }
```
```json
{ "name": "Savings pace too low",
  "trigger": { "type": "event", "event": "goal_checked" },
  "condition": { "match": "all", "checks": [ { "calculation": "<id of Savings pace>", "op": "lt", "value": 90 } ] },
  "message": { "title": "{{goal}} is falling behind 🐢",
               "body": "You're at {{value}} of where you should be by now. Setting aside {{needed_per_month}} a month gets you to {{target}} by {{target_date}}." },
  "firingMode": "edge", "cooldownDays": 14 }
```

A goal that is 4 months into a 9-month plan for €1,400 with €310 saved should be at €622: pace 50%,
so the second rule sends "New laptop is falling behind 🐢" once, and again only after the pace has
recovered and dropped again (or the rule is changed), at most every 14 days. Variations: nudge only
at the finish with a condition *Goal progress* (`goal_progress`) ≥ 100 on the milestone rule; or warn
when *Needed per month* (`goal_needed_per_month`) is more than what is *Left over* (`net_cashflow`,
average of last 3 months).

### Pay yourself first and bill smoothing

| Endpoint | Purpose |
|---|---|
| `GET /api/set-aside` | The latest `payday` (status `open`, `done` or `skipped`, with its `plan` per goal), the `plan` for the next payday, `nextIncome`, per goal the monthly amount next to what is needed, and `bills` (the quarterly, half-yearly and yearly bills with `monthly` share and `reserve`, whether `smoothing` is on, and what is `reserved` now) |
| `PATCH /api/set-aside` | `{ "smoothBills": true }` switches bill smoothing on or off and recomputes free to spend |
| `POST /api/set-aside/payday/{id}` | `{ "action": "done" }` adds the planned amounts to the goals (`amounts: { "<goalId>": cents }` changes them), `{ "action": "skip" }` lets this month pass, `{ "action": "transfer" }` asks the bank to move the total to the savings account (202; refused with 409 while one is under way or without a savings account) |
| `GET /api/transfers` | The transfer requests with `status` (`requested`, `accepted`, `executed`, `rejected`, `failed`, `expired`), `reason`, `confirmedBy` (`result event`, `booking`, `timeout`) and `publishedAt` |
| `POST /api/feeds/transfer-results` | Outcomes from the bank: `{ "records": [{ "requestId", "eventId", "status": "ACCEPTED" \| "EXECUTED" \| "REJECTED" \| "FAILED", "reasonText"? }] }`. Safe to send again |
| `GET /api/outbox`, `POST /api/outbox/relay` | Administrators: the outgoing events, and the stand-in for the relay that publishes them |

### Pay and transfer

| Endpoint | Purpose |
|---|---|
| `GET /api/payments` | `accounts` (with `canPayFrom`, `canPayOthers`, `emulated`), `payees`, `transfers`, `examples` (the made-up payees of the example data) and `maxAmount` |
| `POST /api/payments/check` | Reads an order (`fromId`, `amount` in cents, `description`?, and `toAccountId`, `payeeId` or `name` + `iban`) and returns what will happen: `from`/`to` with balances before and after, `nameCheck` (`result`, `holder`), `freeToSpend` now and after, `confirm` (`password` or `none`) and `warnings`. Asks nothing |
| `POST /api/payments` | Sends it: the order plus `key` (uuid; the same key again returns the first request with `repeated: true`), `password` for someone else, `acceptName` when the name check was `close_match` or `no_match` (otherwise 409 with the review), `savePayee`. 202 with the transfer; 403 when the password is wrong |
| `POST /api/payees/check` | `{ name, iban }`: whether the IBAN is valid (`formatted`) and the name check |
| `GET /api/payees`, `POST /api/payees` | Your payees; add one with `{ name, iban }` (409 when the IBAN is in the list) |
| `PATCH /api/payees/{id}`, `DELETE /api/payees/{id}` | Rename (`{ name }`) or remove a payee |

**Scheduled payments.** An order with `schedule: { start, cadence?, end? }` is not sent but scheduled
(201 with `scheduled`); a first date of today without `cadence` is a payment now. `cadence` is one of
`weekly`, `four_weekly`, `monthly`, `quarterly`, `half_yearly`, `yearly` (or `once`/null). The check
returns `when` with `timesThisPeriod` (how many dates fall before the end of the period; only those
change free to spend now) and the first `nextDates`.

| Endpoint | Purpose |
|---|---|
| `GET /api/payments` → `scheduled` | The open payment orders: `origin` (`app`, or `bank` for the ones your bank told about), `nextDate`, `cadence`, `endDate`, `paused`, `nextDates`, `lastRequest` (status and reason of the latest date asked for) |
| `PATCH /api/scheduled/{id}` | `paused`, `amount` (with `password` for someone else), `description`, `nextDate`, `cadence`, `endDate`. Only for `origin: app` (409 otherwise) |
| `DELETE /api/scheduled/{id}` | Cancel; dates already carried out stay |

A scheduled payment is a payment order (`payment_commitment`, kind `payment_order`, origin `app`), so
the outlook, *Coming up* and free to spend count it like an order the bank announced. A transfer to an
own account is also counted as arriving on that account. Each day (and right away for a date of
today) the app writes one transfer request per due date (`commitment_id`, `due_on`, unique), exactly as
for a payment now. The booking settles the date and the order moves to its next date; a date the bank
refused or did not answer is skipped at once, with the usual `transfer_failed` nudge. Paused orders are
left out of the outlook; on resume, dates that passed are skipped.

Three nudge rules are added the first time they apply: `scheduled_payment_soon` (the day before, when
the account a scheduled payment comes from does not hold enough; several on one day share the balance),
`scheduled_payment_done` (paid, with the next date) and `scheduled_payment_failed` (refused or no
answer; the date is skipped and the message says the next one). A failed scheduled date sends this
message instead of the general `transfer_failed` one.

**Quick pay.** `#pay?from=&iban=&name=&amount=&desc=` opens Pay filled in (the address bar is cleaned
afterwards); an IBAN of a payee or of an own account picks that one. The transaction detail
(`GET /api/transactions/{id}`, now with `accountId`) offers *Pay again*, an account row on Home offers
*Transfer*, and items of `/api/home` → `upcoming` carry `origin` (`app` for payments scheduled in the app).

An IBAN is checked on its length per country and its check digits (mod 97). The name check ignores
case, accents, dots and legal forms such as B.V., allows a few typing errors, and treats initials
(*J. de Vries* for *Jan de Vries*) as close. With the example data the made-up payees and the names
in your transactions stand in for the bank's register; otherwise the result is `not_possible`. A
savings account pays out only to your own accounts and a credit card not at all. One transfer can be
at most €999,999.99, as a guard against typing errors.

`GET /api/set-aside` also returns `transfer` (the latest request for the payday) and `transferFrom` / `transferTo` (the account names, `null` without a savings account). The design, record formats and failure handling are in [transfer-requests.md](transfer-requests.md).

**Pay yourself first.** Each goal can have a monthly amount (`monthlyReservation`). Until payday that
amount is kept out of free to spend. When the main income arrives (the largest recurring income; not
during a backfill), a payday is opened with the amount per goal, never more than a goal still needs, and
rules on the event `income_received` run. The example rule *Pay yourself first* is added with the first
payday:

```json
{ "name": "Pay yourself first",
  "trigger": { "type": "event", "event": "income_received" },
  "condition": null,
  "message": { "title": "Payday 💸 Move {{set_aside}} to your goals first",
               "body": "Your {{income}} is in. Set aside {{set_aside}} for {{goals}} now, and spend what is left without the guilt. Tick it off under Goals." },
  "firingMode": "level", "cooldownDays": 0 }
```

Placeholders for this event: `{{income}}`, `{{set_aside}}`, `{{goals}}`, `{{left_after}}`,
`{{bills_per_month}}`. The payday is closed by "I moved it" on the Goals screen, or by itself when
transfers to your own accounts since payday add up to at least the planned amount. Either way the
amounts are added to the goals (milestone nudges included) and free to spend stops keeping them apart
until the next payday. The app does not move money: the transfer itself is made at the bank. An
unanswered payday is closed as skipped when the next income arrives.

**Bill smoothing.** For every active outgoing pattern with a quarterly, half-yearly or yearly rhythm on
an account that counts in free to spend, the reserve is the bill times the part of its cycle that has
passed (a yearly €412 bill due in 79 days: €323). With smoothing on, free to spend subtracts the
reserve of all bills that are not due before the next income (block `bill_reserve`, shown on Home as
"Set aside for yearly bills"); a bill that is due before then is already counted in full as an expected
payment. So free to spend drops a little every day and does not fall off a cliff in the month the
bill lands. Switching it on lowers free to spend at once by what should have been put by so far.

### What a pattern is for and when it ends

Bank data shows who is paid, not what for or until when. A recurring pattern carries both:

- `purpose`: the user's own name for it, such as *Solar panels* for a payment to Warmtefonds.
- `endDate`: the last payment. The forecast (`forecast_item`, the outlook and `upcoming`) stops
  after it. Until then the payment counts in free to spend, once.
- `endSource`: `bank` when it comes from the bank, `user` when the user gave it.
- `bankOrder`: the payment order or direct debit matched to the pattern (`kind`, `origin`, `status`,
  `amount`, `nextDate`, `endDate`, `cadence`, `counterparty`).

**A scheduled payment comes before the detection.** A repeating payment order (at the bank, or
scheduled under Pay) is matched to a pattern on the same account with the same merchant, the same
counterparty text, or a transaction of the pattern in the last 400 days to the same account number
or name; with several, the closest amount. The order is then the pattern as the bank knows it:
- its dates and amount replace every predicted payment of the pattern, so nothing is counted twice,
  and `upcoming` on the prediction lists the order's dates;
- its end date is the pattern's last payment. `PATCH … {"endDate": …}` gives 409: the date is
  changed where the order is;
- an order that ran out (`collected`) or was cancelled still ends the pattern at its last payment,
  unless payments went on after it.

**Transfers between your own accounts are predicted on both sides.** A payment order to the account
number of one of your own accounts gets `to_account_id`, like a transfer scheduled under Pay. Each
date is then expected twice: going out on the account it leaves (label *To Savings account*) and
coming in on the account it arrives on (*From Current account*), both in category *Between own
accounts*. A pattern of the incoming money on the receiving account follows the order as well
(linked, its own predictions make way), so each side counts once. Forecast items carry `account`,
`counts` (whether that account is in free to spend) and `between` (`from`, `to`), also for a
transfer pattern found without an order. `GET /api/outlook` adds `elsewhere`: what is expected on
accounts outside free to spend, such as the arriving side on savings, not in the totals or the
projection. The prediction of such a pattern has `otherSide`, the pattern on the other account.

![The arriving side of a standing order to savings, under On your other accounts](app/own-transfer-outlook.jpg)

![The savings side of the transfer, with a link to the other side](app/own-transfer-phone.jpg)

**Direct debits** (and patterns without an order) take the user's details: `purpose` and `endDate`.
An announced direct debit replaces the predicted payment around its date and counts even after a
last payment the user gave, because the creditor said it will collect. Sending `endDate: null`
clears the user's date.

In the month before the last payment the event `pattern_ending` fires once per pattern, with a
nudge such as *Your last payment for Solar panels (Warmtefonds) is in 12 days*. Placeholders:
`{{headline}}`, `{{what}}`, `{{after}}`, plus `{{name}}`, `{{amount}}` and `{{date}}`.

![A payment to Warmtefonds named Solar panels, with its last payment](app/pattern-details.jpg)

![Changing what it is for on a payment order: the last date is the order's](app/pattern-details-form.jpg)

![On a phone: a payment order at the bank, with its last date](app/pattern-details-phone.jpg)

### Mortgages and other products behind a pattern

Bank data shows the payment to a lender, not the mortgage. A product (`financial_product`) hangs on
a recurring pattern and holds the facts the user enters; the design and why it was chosen are in
[designs/mortgage.md](designs/mortgage.md). A mortgage was the first kind, an
[investment plan](#investment-plans) the second, [insurance](#insurance) the third and [loans](#loans-debts-paid-off-from-outside) the fourth.
When the user said it is not one, `dismissed` is `true` and `dismissedKind` says which question it answered.

**Adding one.** The Mortgage and Investments pages are in the menu only when `GET /api/me` says
`products.mortgage` or `products.investment`. To add one, `GET /api/products/start?kind=mortgage`
(or `investment`) lists the payments it can be behind: payments going out, not between own accounts,
still expected and not already a product; monthly only for a mortgage. `likely` are the ones that look
like it, `others` the rest, largest first:

```json
{ "kind": "mortgage",
  "likely": [{ "id": "…", "name": "Hypotheekbank Nederland", "cadence": "monthly", "purpose": null,
               "amount": 84500, "lastSeen": "2026-12-01", "category": "Living › Housing › Mortgage" }],
  "others": [ … ] }
```

`kind=insurance` lists every payment going out, with premiums to an insurer as likely (not a lender).
For a mortgage and an insurance the answer also has `homeBought`: the day of a confirmed
[life event](#life-events) *bought a home*, or `null`. Payments that started from a month before it
count as likely (for an insurance, not the ones to a lender): the payment to the lender and the premium
of the term life insurance start around then.

`GET /api/recurring/{id}/prediction?as=mortgage` (or `as=investment`, `as=insurance`) then asks for
that product (`suggest`) on the chosen payment, whatever it looks like and also after an earlier
*it is not*; `PUT /api/recurring/{id}/product` saves it as before.

When buying a home was worked out on a confirmed life event (`PUT /api/life-events/{id}/purchase`),
the prediction of a monthly payment that can be a mortgage has `fromPlan`: the mortgage of that
calculation as facts to fill in (`type` `annuity`, `balance` after the payments made since the day of
buying, `ratePct`, `fixedUntil` the day of buying plus the fixed years, `homeValue` the price), or
`null` without one. An insurance has `lifeFromPlan` (`insured`, `years`, `premium`, `example`): the
term life insurance of that calculation, while no other insurance in the app covers life; `null`
otherwise and after *it is not*.

`GET /api/recurring/{id}/prediction` adds:

```json
{
  "suggest": "mortgage", "dismissed": false, "exampleNewRate": 3.8,
  "example": { "balance": 38004200, "ratePct": 1.9, "fixedUntil": "2027-03-01", "homeValue": 47100000, "newRatePct": null },
  "product": {
    "id": "…", "kind": "mortgage", "example": true, "updatedAt": "…",
    "facts": { "balance": 38003300, "ratePct": 1.9, "fixedUntil": "2027-03-01", "homeValue": 47100000, "newRatePct": null },
    "view": { "payment": 156800, "interest": 60172, "repayment": 96628, "monthsLeft": 306, "payoffDate": "2052-06-04",
              "rateEnded": false, "monthsToRateEnd": 3, "newRatePct": 3.8, "newRateIsExample": true, "balanceAtRateEnd": 37809891,
              "newPayment": 193883, "change": 37083, "ltv": 81, "equity": 9096700 }
  }
}
```

`suggest` is `mortgage` for a monthly payment in the Mortgage category or to a lender with
*mortgage* or *hypotheek* in its name, as long as the user has not answered. `example` holds figures
that fit the payment (1.9% fixed until the first of the month three months ahead, 306 months left).
`upcoming` items after the end of the fixed rate carry the new amount and a `note`.

| Call | What it does |
|---|---|
| `PUT /api/recurring/{id}/product` with `{ "kind": "mortgage", "facts": {…}, "example": false }` | Stores the facts (cents and percent a year): `balance`, `ratePct` (0–15), `fixedUntil`, optional `homeValue` and `newRatePct`. A wrong fact gives 400 with `field`. Only for a monthly payment going out (409 otherwise). A pattern that was *Not sure* becomes active |
| `PUT /api/recurring/{id}/product` with `{ "kind": "mortgage", "dismissed": true }` | *It is not*: the app stops asking |
| `DELETE /api/recurring/{id}/product` | Forgets the facts or the answer: an ordinary pattern again |
| `PUT /api/recurring/{id}/simulate` with `{ "on": true, "mode": "payment" }` | Shows extra repayments as processed by the lender, or not (`on`); `mode` `payment` (a lower payment over the same term, the default) or `term` (the same payment, repaid sooner), left out keeps it. The facts and `updated_at` stay. The outlook is worked out again. 400 for a wrong value, 404 without an active mortgage |

**The Mortgage page.** `GET /api/mortgage` puts the loan parts together: every pattern with an active
mortgage is a part, the largest first, with its figures as on its card (`view`), what it costs in
interest over the next twelve payments (`interestYear`) and when it is repaid (`repaidOn`,
`leftAtEnd`). `totals` adds them up (`net` is what is left minus what savings mortgages saved;
`freeOn` is the last payment of all parts, or null when a part is not repaid by its payments).
`years` has, now and at the end of every year, what is left of each part (`balances` by pattern
id), and the interest and repayments of that year. The schedule follows the card's rules: before
the fixed rate ends at today's rate, after it at `newRatePct` (3.8% as an example when it is not
given), an annuity then with the payment that repays the rest in the same time; linear with the
same repayment every month; interest only repaid at once on `endDate` (without one, the schedule
shows 30 years of interest); a savings mortgage paid off by its savings on the target date, and
what the savings hold above the loan is paid out. With the simulate switch on, a part counts as
processed. `candidates` are monthly payments that look like a mortgage and are not filled in.

```json
{ "today": "2026-12-13",
  "parts": [{ "id": "…", "name": "Hypotheekbank Nederland", "type": "annuity", "balance": 20480600, "payment": 84500, "ratePct": 1.9,
              "fixedUntil": "2027-03-01", "newRatePct": null, "repaidOn": "2052-06-04", "leftAtEnd": 0, "interestYear": 704283, "example": true, "simulated": false, "view": { "…": "…" } }],
  "totals": { "balance": 40770600, "savings": 5760000, "net": 35010600, "payment": 165740, "interest": 93996, "repayment": 71744, "freeOn": "2052-06-04" },
  "years": [{ "year": null, "balances": { "…": 20480600 }, "total": 40770600, "savings": 5760000, "interest": 0, "repaid": 0 },
            { "year": 2027, "balances": { "…": 19971017 }, "total": 40261017, "savings": 6229035, "interest": 1443099, "repaid": 509584 }],
  "candidates": [] }
```

**The home as collateral.** One home per household, for all loan parts:

| Call | What it does |
|---|---|
| `PUT /api/mortgage/home` with `{ "name": "Our home", "marketValue": 54500000, "valuedOn": "2025-04-01", "valuation": "appraisal", "wozValue": 51200000, "wozYear": 2026, "nhg": false, "energyLabel": "B", "builtYear": 1998 }` | Fills in or changes the home. `marketValue` (cents above 0) and `valuedOn` (not after today, at most 30 years back) are needed; `valuation` is `appraisal`, `woz` or `own_estimate` (the default); `energyLabel` A++++ to G; the rest may be null. 400 with `field` for a wrong value |
| `DELETE /api/mortgage/home` | Forgets it (404 when there is none) |

`GET /api/mortgage` then has `home`, `ltv` (`now`: the whole loan as a percentage of the market
value; `class`: the risk class it is in, up to 60, 70, 80, 90 or 100%, the steps most lenders use
for the surcharge on the rate; `steps`: from which month, `YYYY-MM`, it drops into each lower class,
0 being repaid) and per year `ltv`. The value is kept as it is; savings in a savings mortgage are not
taken off, as most lenders count the whole loan. Without a home, `homeSuggest` is the largest home
value filled in on a part. The example family has a home with example figures.

**Repay extra from the Mortgage page.** `GET /api/mortgage/extra?part=<id>&amount=<cents>` works out
what an extra repayment on one part does. It starts from the part as it is now (with the simulate switch
on, earlier extra repayments are already off). `freeEachYear` is 10% of the part (what most lenders let
you repay without a fee); `paidThisYear` the booked payments to the lender's account outside the monthly
pattern since 1 January; `freeLeft` what is left; `aboveFree` the part of the amount above it.
`before`, `lowerPayment` (the lender lowers the payment: the same end date) and `shorterTerm` (the same
payment, done sooner; null for interest only) each have `balance`, `payment`, `interest`, `monthsLeft`,
`payoffDate` and `interestLeft`; the two after it also `interestSaved`, `monthsSooner` and `paymentDown`.
`pay` holds the lender's account from the bank data (null when not known), the name, the amount and a
description, to fill in Pay. 400 with `field` for a missing part or an amount below €1 or above what is
left; 404 without a mortgage on the part; 409 for a savings mortgage (the lender puts extra money in the
blocked savings by its own rules), a repaid part, or one without a next payment.

```json
{ "part": { "id": "…", "name": "Hypotheekbank Nederland", "type": "annuity", "ratePct": 1.9, "fixedUntil": "2027-03-01", "simulated": false },
  "amount": 1000000, "freeEachYear": 2048060, "paidThisYear": 0, "freeLeft": 2048060, "aboveFree": 0,
  "before": { "balance": 20480600, "payment": 84500, "monthsLeft": 306, "payoffDate": "2052-06-04", "…": "…" },
  "lowerPayment": { "payment": 80375, "paymentDown": 4125, "monthsSooner": 0, "interestSaved": 559125, "…": "…" },
  "shorterTerm": { "payment": 84500, "paymentDown": 0, "monthsSooner": 18, "payoffDate": "2050-12-04", "interestSaved": 1282679, "…": "…" },
  "pay": { "iban": "NL81LEND0004475052", "name": "Hypotheekbank Nederland", "amount": 1000000, "desc": "Extra repayment Hypotheekbank Nederland" } }
```

**Break the fixed rate.** Calculations with example rates of a fictional lender (as of `rates.asOf`)
or the ones the user fills in; the lender's offer decides.

| Call | What it does |
|---|---|
| `GET /api/mortgage/break?part=<id>&years=10[&compare=3.6][&rate=3.75]` | The penalty and the ways to break. `years` is the new fixed period: 5, 10, 15 or 20. `compare` (today's rate for the rest of the fixed period) and `rate` (the new rate) are optional, in percent: left out, the example rate for the risk class (the whole loan against the home value; with NHG a little lower) is used. 400 with `field`; 404 without a mortgage on the part; 409 for a savings mortgage (its savings rate changes with the loan rate), a repaid part or one without a next payment |
| `POST /api/mortgage/break` with `{ "part": "…", "years": 10, "ratePct": 3.75, "way": "pay", "penalty": 287269 }` | Records the new contract once the lender has confirmed it: the part gets the rate and a fixed period of `years` from the month of the next payment, and `facts.contract`, so the new payment counts from the next payment (the card, the page and the outlook) until the user fills in the lender's figures. `way` is `pay` or `average` |
| `DELETE /api/mortgage/break?part=<id>` | Undo: the rate, fixed period and payment as before the first recorded contract (404 when there is none) |

The penalty is the usual present value: for each payment until the fixed rate ends, the old rate minus
`compare` on the balance (as it comes down) minus `free` (10% of the part minus what was paid extra
this year), discounted at `compare`; 0 when the old rate is not higher. `pay` takes the new rate and
pays the penalty at once (`breakEven`: the month the lower interest has paid it back, or null);
`average` (null without a penalty) adds `surchargePct`, rounded up to 0.01, whose interest over the new
fixed period, discounted at the new rate, equals the penalty. `keep`, `pay` and `average` are compared
over `window`: the longer of the current and the new fixed period, with the new rate after a fixed
period ends; `cost` is the interest plus a penalty paid at once, `saved` what is less than keeping it.

```json
{ "part": { "id": "…", "name": "Woningfonds Hypotheken", "type": "interest_only", "ratePct": 4.6, "fixedUntil": "2033-12-01", "balance": 5220000, "payment": 20000, "contract": null },
  "rates": { "asOf": "2026-12-01", "classKnown": true, "class": 80, "nhg": false, "compare": 3.6,
             "periods": [{ "years": 5, "ratePct": 3.55 }, { "years": 10, "ratePct": 3.75 }, { "years": 15, "ratePct": 3.95 }, { "years": 20, "ratePct": 4.05 }] },
  "yours": { "compare": false, "rate": false },
  "fixed": { "from": "2027-01-04", "until": "2033-12-01", "months": 83 },
  "window": { "from": "2027-01-04", "until": "2037-01-04", "months": 120 },
  "compare": { "years": 6, "ratePct": 3.6 }, "free": 522000, "penalty": 287269,
  "keep": { "ratePct": 4.6, "payment": 20000, "interest": 2264411 },
  "newContract": { "years": 10, "ratePct": 3.75, "fixedUntil": "2037-01-01" },
  "pay": { "ratePct": 3.75, "payment": 16313, "paymentDown": 3687, "interest": 1957560, "cost": 2244829, "saved": 19582, "breakEven": "2033-06-04" },
  "average": { "ratePct": 4.42, "surchargePct": 0.67, "payment": 19227, "paymentDown": 773, "interest": 2307240, "cost": 2307240, "saved": -42829, "breakEven": null } }
```

**Extra repayments, simulated as processed.** The app sends payment orders; the lender lowers the
balance later. `product.simulation` lists the booked payments to the lender's account (the account
of the pattern) outside the pattern, made after the facts were last saved (`updated_at`), and the
figures before and after the lender processes them; see
[designs/simulate-extra-repayment.md](designs/simulate-extra-repayment.md).

```json
"simulation": { "on": true, "mode": "payment", "extras": [{ "date": "2026-12-13", "amount": 500000 }], "total": 500000,
  "possible": true, "reason": null, "modeMatters": true,
  "before": { "balance": 20480600, "payment": 84500, "interest": 32428, "monthsLeft": 306, "payoffDate": "2052-06-04", "interestLeft": 11452201 },
  "after":  { "balance": 19980600, "payment": 82438, "interest": 31636, "monthsLeft": 306, "payoffDate": "2052-06-04", "interestLeft": 11172637 } }
```

`possible` is false with a `reason` when nothing was paid extra or for a savings mortgage. An annuity
in `payment` mode keeps the number of payments (the payment is rounded up so the term never grows);
in `term` mode it keeps the payment. Linear: `payment` spreads the lower balance over the same
months, `term` keeps the repayment. Interest only drops the interest on what was paid
(`modeMatters` false). `interestLeft` is the interest until repaid at the expected rate after the
fixed period, null when it is never repaid. With `on` and `possible`, `product.view`, the
`upcoming` items, the forecast (a `step` from the next payment with the note *simulated: your extra
repayment as processed by your lender*, then the changes of the processed mortgage) and the
extra repayment offer use the processed figures.

**Ways of repaying.** `facts.type` is one of four:
- `annuity` (the default): the same payment every month.
- `linear`: the same repayment every month. The repayment is today's payment minus today's
  interest. The payment falls by `view.monthlyDrop` each month, and the forecast gives each of the
  next 15 months its own lower amount.
- `interest_only`: `view.repayment` is 0. An optional `endDate` (after today, within 40 years)
  makes the whole loan due at once. The forecast puts the loan plus that month's interest in the
  month of `endDate` and nothing after it. `view.interestOnly` holds `endDate`, `dueAtEnd`,
  `monthsToEnd` and `saveMonthly`. The nudge rule `mortgage_end_date` fires two years, one year and
  three months before.
- `savings`: see below.

Annuity and linear payments stop in the forecast after the last payment. `examples` in the
prediction holds example figures for each type that fit the payment.

**A savings mortgage (ROH + ROS).** With `"type": "savings"` the facts also hold `savings`:
`balance` (in it now, 0 up to the target), `ratePct`, `target` and `targetDate` (after today, within
30 years). Each wrong value gives 400 with a `field` such as `savings.targetDate`. The loan is
interest only, and the rest of the payment is the deposit. `view.savings` holds:
- `deposit`, `earned` (savings interest this month) and `netCost` (interest paid minus interest
  earned);
- `monthsToTarget`, `projected` (what the savings hold at the target date, with the payment in the
  target month included), `shortfall` (positive when short) and `depositNeeded`;
- `paysOff`, `loanLeft` and `paymentAfter`.

`ltv` and `equity` count the loan minus the savings. The forecast makes two changes:
- At the end of the fixed rate only the interest changes.
- From `payoutFrom` (the first day of the month after the target date) the savings have paid off
  the loan. The deposit (`depositStops`) stops, and so does the interest on what they paid off
  (`interestStops`). The payment is gone (`Paid off by savings` in `events`) or becomes
  `paymentAfter`, the interest on `loanLeft`.

The prediction lists these as `changes` (`from`, `kind` `rate` or `payoff`, `before`, `amount`,
`note` in the user's language, and `paidBy` `savings` or `loan` where the app knows what pays it
off), also when they are years ahead.

**The tax at the payout (KEW, SEW, BEW).** A savings part taken out before 2013 can be a
*kapitaalverzekering*, *spaarrekening* or *beleggingsrecht eigen woning*. Its payout is free of
income tax up to an exemption. `savings.tax` holds `product` (`kew`, `sew` or `bew`), `startedOn` (not
after today), `partner` (both fiscal partners are beneficiaries), `premiumsPaid` (optional, from the
yearly statement) and `exemptionUsed` (optional, 0 by default). Wrong values give 400 with a `field`
such as `savings.tax.startedOn`. `view.savings.taxView` then holds, by the rules of the
Belastingdienst for 2026:
- `eligible` (started before 2013), `year` of the payout and `exemptionKnown` (false past 2026: the
  2026 amount is used, it rises with inflation);
- `exemption`: €207,500 per person (€204,000 in 2025, €202,000 in 2024), twice with a partner, less
  what was used; `available`: that, but never more than what the payout repays of the loan;
- `payout` (a projection up to €1,000 over the loan counts as the loan: the rounding of the deposit)
  and `repays`;
- `premiums` (paid so far plus the deposits to come), `interest` (payout minus premiums) and
  `taxable`: the accrued interest taxed in box 1, (payout − available) / payout × interest. It is 0
  within the exemption, all the interest when not eligible, and null without `premiumsPaid`;
- `taxFree` and `conditions` (`key` `started`, `yearly`, `band` or `repays`; `ok` true, false or null
  when the bank data can't show it; `text`).

The nudge rule `mortgage_savings_target` fires a year and a month before the target date, saying
whether the savings will be enough, and with tax facts whether the payout is tax-free. The prediction carries `exampleSavings`: figures that fit the
payment and are on track. The example family has an annuity part and a savings part, both filled
in with example figures.

The payment is taken as an annuity: interest is the balance times the monthly rate, the rest is
repayment, and the months left follow from the payment. From `fixedUntil` the forecast uses the
payment that repays what is left then over the remaining months at `newRatePct` (3.8% when left
out), with certainty 0.5 and a `note`; Outlook, Coming up and `/api/outlook` → `items` show it.
`/api/outlook` returns `events` (`date`, `text`, `name`, `seriesId`, `change`) for the chart marker,
and `/api/recurring` rows carry `product` (`mortgage` or `null`). The nudge rule
`mortgage_rate_ending` is added the first time it applies and fires six, three and one month before
the fixed rate ends, once each (the pattern is the subject).

### Life events

What changes in someone's life and changes their money with it: moving in together
(`living_together`), buying a home (`home_bought`), getting married (`wedding`) and a baby on the way
(`baby`). The user adds them under Goals, planned or past, and each comes with a plan: what to save
for, what to arrange, and what changes every month from the event on (counted in the year ahead on
Outlook, [designs/life-events-year-ahead.md](designs/life-events-year-ahead.md)). The design and why it was chosen are in
[designs/life-events-plan.md](designs/life-events-plan.md); the app's question about a bought home in
[designs/life-events.md](designs/life-events.md).

| Call | What it does |
|---|---|
| `GET /api/life-events` | `{ events, kinds }`: the questions (`state` `asked`) first, then the planned ones (`planned`, soonest first), then what happened (newest first). `kinds` lists the life events there are, with `icon`, `planned` (*Buying a home*) and `happened` (*Bought a home*) |
| `POST /api/life-events` | Body `{ "kind": "home_bought", "on": "2027-06-14" }`: planned or past, at most five years ago and up to ten years ahead. The same kind on the same day again confirms it. 201 with `id` |
| `PATCH /api/life-events/{id}` | Any of `{ "state": "confirmed" \| "dismissed", "on": "2027-07-01", "done": ["advice"], "changes": { "childcare": 45000 } }`: answers the app's question, moves the day (400 when the same event is already on that day), sets which points of the plan are done (the full list), or sets your own amounts for monthly changes of the plan (by key, in cents, at most €20,000; the sign follows the change, 0 switches it off, keys left out keep what they had; 400 for a key the plan does not have) |
| `GET /api/outlook/year` | The year ahead: `months` (twelve, this one first: `month`, `income` and `fixedCosts` per month from the recurring patterns on the accounts in free to spend without transfers to your own accounts, `dayToDay` for the days of the month, `plans` counted in it, `usual` and `leftOver`) and `changes` (the monthly changes of confirmed life events whose first day is still to come, with `eventId`, `icon`, `event`, `key`, `name`, `amount`, `from`, `every` 1 or 3, `way`, `why`, `own`). A change counts in the month of its first day and every month or quarter after; once its day has passed it is no longer counted, as the user's own payments show it. Not in the projected balance or free to spend |
| `PUT /api/life-events/{id}/purchase` | Buying a home worked out. Body `{ "price": 37500000, "income": 5200000, "partnerIncome": 4100000, "ratePct": 3.8, "fixedYears": 10, "label": "a_b", "starter": true, "premium": null }` (cents; `partnerIncome` and `premium` may be null; `fixedYears` 1, 5, 10, 15, 20 or 30; `label` `unknown`, `e_g`, `c_d`, `a_b`, `a1_a2`, `a3` or `a4`). Answers what was filled in with `result`: `loan` (the lower of `byIncome`, energy label included, and `byValue`, 100% of the price; `limitedBy`), `testRatePct` (at least 5% when fixed for less than ten years), `housingSharePct`, `testIncome`, `labelExtra`, `nhg`, `costs` (`transferTax`, `nhgFee`, `notary`, `valuation`, `advice`, `total`), `priceAboveLoan`, `ownMoney`, `monthly` (`gross`, `interest`, `deduction`, `net`), `lifeInsurance` (`insured`, `years`, `premium`, `example`) and `monthlyTotal`. Kept on the event: the goal for the costs of buying takes `ownMoney`, and the monthly changes `mortgage` and `life_insurance` take the net payment and the premium (own amounts set before for those two are cleared). 400 for another kind of event or a field that is wrong. An indication by the lending norms of 2026, simplified; not advice |
| `DELETE /api/life-events/{id}/purchase` | Clears it: the plan goes back to its examples |
| `DELETE /api/life-events/{id}` | Removes a life event the user added; goals saved for it stay, without the link. A question the app asked is answered with no instead |

An event:

```json
{ "id": "…", "kind": "home_bought", "icon": "🏡", "label": "Buying a home", "on": "2027-06-14", "planned": true,
  "source": "told", "state": "confirmed", "evidence": null,
  "goals": [{ "key": "buying_costs", "name": "Costs of buying a home", "amount": 1500000, "categoryId": "…",
              "targetDate": "2027-06-14", "why": "The costs a mortgage does not cover: …",
              "goal": { "id": "…", "target": 1200000, "balance": 0, "progress": 0 } }],
  "checks": [{ "key": "life_insurance", "text": "Take out a term life insurance, …", "href": null, "done": false },
             { "key": "mortgage", "text": "Once you have the keys, add your mortgage in the app.", "href": "#mortgage", "done": false }] }
```

- `goals` are what to save for, with an example amount. `targetDate` is the day of the event when that
  is a month or more away, otherwise a year from today. `goal` is the goal made for it, while it is
  there: `POST /api/goals` with `lifeEventId` and `planKey` makes one (400 for a life event of
  someone else). `GET /api/goals` gives each goal its `lifeEventId`.
- `checks` are what to arrange; `href` is where in the app it is done. Once a home was bought (the day
  has come), `mortgage` and `life_insurance` are `done` by themselves when the app has a mortgage, or an
  insurance that covers life.
- `changes` are what changes every month from the event on (counted in the year ahead).
- `purchase` is buying a home worked out (`PUT /api/life-events/{id}/purchase`): what was filled in and
  its `result`; null until then and for other events.
- While the app asks (`asked`), `goals`, `checks` and `changes` are empty and `purchase` is null.

The plans are in `apps/backend/src/lifeplans.ts`: general points for the Netherlands, not advice.
Buying a home is worked out in `apps/backend/src/homebuy.ts` (the figures of the lending norms are in
`NORMS` there; the design and its choice in [designs/home-purchase.md](designs/home-purchase.md)).

**Signs of a bought home**, looked for in every recalculation that is not a historical load, only
while there is no mortgage, over the last 120 days:
- a payment of at least €500 whose counterparty, merchant or description names a notary;
- a monthly payment going out that looks like a mortgage and started in that window.

On the earliest sign the app keeps a `life_event` (`detected`, `asked`, with the sign as `evidence`)
and sends the nudge *Did you buy a home?* once (event `home_bought_seen`). It asks nothing new while
there is a bought home, told, planned or asked, from 120 days before that sign. Its action, **Answer
under Goals** (screen `goals`), opens the question. Adding the mortgage uses the latest confirmed
bought home that is not in the future.

### Investment plans

The bank shows what goes to an investment provider, not what it is worth. An investment plan is a
product (`kind: "investment"`) on the recurring pattern of the deposits: the app adds up what went in
from the transactions, and the user adds the value read in the provider's app. The design and why it
was chosen are in [designs/investing.md](designs/investing.md). Payments to the top category
`investing` (kind `transfer`) are money set aside: they stay in the forecast and free to spend as
payments, but not in spending, Insights or the budgets.

`GET /api/recurring/{id}/prediction` adds, for a pattern going out in the `investing` category or to a
name with *belegg*, *invest*, *indexfonds* or *broker* in it:

```json
{
  "suggest": "investment", "dismissed": false, "dismissedKind": null,
  "investment": { "putIn": 40000, "takenOut": 0, "deposits": 8, "firstOn": "2026-05-10", "value": null, "valueOn": null,
                  "netAtValue": null, "difference": null, "sinceValue": 0, "stale": false },
  "exampleInvestment": { "value": 38000, "valueOn": "2026-12-01", "history": [] }
}
```

Once it is a plan, `product` is `{ id, kind: "investment", facts, example, updatedAt, view }` with
`facts` `{ value, valueOn, history: [{ on, value }] }` and `view` as `investment` above:
- `putIn`, `takenOut` and `deposits`: what went to the provider from the pattern's account (the same
  merchant, the pattern's own transactions, or the same counterparty name) and what came back, in cents.
- `netAtValue` and `difference`: put in minus taken out up to `valueOn`, and the value minus that.
- `sinceValue`: put in after `valueOn`, not in the value yet.
- `stale`: the value is more than 92 days old.

`exampleInvestment` is 8% over what was put in up to the first of the month, read on that day.

| Call | What it does |
|---|---|
| `PUT /api/recurring/{id}/product` with `{ "kind": "investment", "facts": {} }` | *Yes, keep count*: a plan without a value yet |
| `PUT /api/recurring/{id}/product` with `{ "kind": "investment", "facts": { "value": 742000, "valueOn": "2026-12-01" }, "example": false }` | Stores a value in cents (0 to €100 million) and the day it was read (not in the future, at most five years ago). The earlier value moves to `history` (up to 24, one per day). A wrong value gives 400 with `field`; money coming in gives 409 |
| `PUT /api/recurring/{id}/product` with `{ "kind": "investment", "dismissed": true }` | *It is not*: the app stops asking |
| `DELETE /api/recurring/{id}/product` | Forgets the plan or the answer |

**The Investments page.** The index funds behind the plans. The split is the user's, the deposits come
from the bank, and the prices come from an emulated price feed: per fund a growth line from 2015 with
swings around it that are pulled back towards it, the same on every run (with a seed picked so the
example plan stays above what was put in from 2026 to 2030). The funds are those of a made-up fund house (`Kompasroos`), each with an
asset class (`shares`, `bonds` or `property`), a region spread (North America, Europe, Asia-Pacific,
emerging markets) and ongoing charges.

| Call | What it does |
|---|---|
| `GET /api/investments` | The plans with their holdings, the totals, the spread and the fund list (below) |
| `PUT /api/investments/{id}/funds` with `{ "funds": [{ "fund": "world", "weight": 70 }, { "fund": "globalbond", "weight": 30 }] }` | How each deposit of the plan on pattern `{id}` is split: one to six funds from the list, whole percentages adding up to 100. An empty list forgets the split. 400 with `field: "funds"`; 404 without a plan. A new value through `PUT /api/recurring/{id}/product` keeps the split |

Each deposit buys the funds by the split at that day's price; money that came back sells the same share
of every fund (and lowers what was put in by that share). `funds` is null on a plan without a split.
`composition` shares the value by fund, asset class and region (a fund's region spread weighed by its
value), largest first, with past four parts the rest as `other`. `costsYear` is the ongoing charges
on today's value. `yours` is the user's own last value of the plan.

`history` is the worth and what was put in, every week back from today to the first deposit (the plans
with a split, with the split as it is now for every deposit). `returns.moneyWeightedPct` is the
money-weighted return a year (the rate at which every deposit, grown to today, adds up to the worth
now: XIRR), only after a year of deposits; `returns.year` is the last 12 months: worth now minus worth
then minus what was put in since.

```json
"history": [{ "date": "2025-02-02", "value": 25000, "putIn": 25000 }, { "date": "2026-12-13", "value": 707521, "putIn": 675000 }],
"returns": { "since": "2025-02-02", "moneyWeightedPct": 5.1, "year": { "from": "2025-12-14", "valueThen": 277334, "putIn": 400000, "gain": 30188 } }
```

```json
{ "today": "2026-12-13", "pricesOn": "2026-12-13", "emulated": true,
  "plans": [{ "id": "…", "name": "Indexfonds Direct", "example": true, "monthly": 25000, "putIn": 675000, "firstOn": "2025-02-02",
              "funds": [{ "fund": "world", "name": "Kompasroos World Equity Index", "asset": "shares", "weight": 70, "units": 19.6099,
                          "price": 25690.12, "value": 503782, "putIn": 472500, "result": 31282 }],
              "value": 707522, "result": 32522, "yours": { "value": 702000, "on": "2026-12-01" } }],
  "totals": { "value": 707522, "putIn": 675000, "result": 32522, "costsYear": 877 },
  "composition": { "byFund": [{ "key": "world", "label": "Kompasroos World Equity Index", "value": 503782, "pct": 71.2 }],
                   "byAsset": [{ "key": "shares", "label": "Shares", "value": 572571, "pct": 80.9 }],
                   "byRegion": [{ "key": "north_america", "label": "North America", "value": 433527, "pct": 61.3 }] },
  "funds": [{ "id": "world", "name": "Kompasroos World Equity Index", "asset": "shares", "ter": 0.12,
              "regions": { "north_america": 74, "europe": 15, "asia_pacific": 11, "emerging": 0 }, "price": 25690.12, "yearAgo": 23870 }] }
```

Two nudge rules are added the first time they apply, checked once a day:
- `investment_value_old`: the value is more than three months old, once for each value.
- `investment_new_year`: between 1 and 14 January, once a year, when there is no value for 1 January
  (the tax return asks for it).

**Room to invest**, before there is a plan ([design and choice](designs/ready-to-invest.md)):

| Call | What it does |
|---|---|
| `GET /api/investments/room` | Whether there is money in savings to start investing with, and the sums behind it (below) |

```json
{ "savings": 2500000, "goals": 300000, "monthlySpending": 200000, "keptPerMonth": 100000, "months": 6,
  "debts": [], "investing": false, "bufferMonths": 3, "buffer": 600000, "room": 1600000, "reasons": [], "ready": true }
```

- `savings` is the balance of the savings accounts, `goals` what is put aside for active goals.
- `monthlySpending` and `keptPerMonth` are averages over the last six full months with data
  (`months`), transfers between own accounts not counted.
- `buffer` is three months of spending; `room` = savings − goals − buffer, and can be below zero.
- `reasons` says why it is not time yet:
  - `history`: fewer than three months of data;
  - `debt`: a running loan of kind `personal`, `revolving` or `other`, named in `debts`;
  - `room`: less than €1,000 left;
  - `kept`: more went out than came in.
- `ready` is true with no reasons and no investment plan (`investing`).

When `ready`, the daily refresh (step *Room to invest*) adds the rule `ready_to_invest` and sends
*You could start investing 📈*, with the action *See what it takes* to Investments. At most once
every half year: the subject is the half year (`2026-07-01` for July to December).

`/api/recurring` rows carry `product: "investment"`. `/api/picture` → `worth.invested` is what was
put into `investing` minus what came back, up to each month end, and is counted in `worth.total`;
`investments` lists the plans with a value (`name`, `value`, `valueOn`), and a fact sentence names them.

### Insurance

The bank shows the premium going to an insurer, not the policy. An insurance is a product
(`kind: "insurance"`) on the recurring pattern of the premium: the user says what it covers, and the
app adds what follows from the transactions. The design and why it was chosen are in
[designs/insurance.md](designs/insurance.md). The app states facts; it does not say whether a cover is
needed.

`GET /api/recurring/{id}/prediction` has `suggest: "insurance"` for a pattern going out in an insurance
category (`finance.insurance`, or a category path ending in `.insurance`) or to a name with *verzeker*,
*insur*, *assur* or *polis* in it, unless it looks like a mortgage. `exampleInsurance` holds facts that
fit the pattern. Once it is an insurance, `product.facts` is:

```json
{ "covers": ["health"], "renewsOn": null, "deductible": 38500, "newPremium": 15995, "newFrom": "2027-01-01" }
```

and `product.view`:

```json
{ "covers": ["health"], "amount": 15280, "perYear": 183360,
  "history": [{ "on": "2026-01-28", "before": 14495, "after": 15280, "pct": 5.4 }],
  "next": { "amount": 15995, "from": "2027-01-01", "change": 715, "perYearChange": 8580 },
  "deductible": { "year": "2026", "amount": 38500, "used": 22450, "left": 16050, "bills": [{ "date": "2026-04-20", "amount": 12840 }, { "date": "2026-09-23", "amount": 9610 }] },
  "renewal": { "date": "2027-01-01", "health": true, "switchUntil": "2026-12-31" } }
```

- `history`: the last three changes of the premium in the pattern's own payments, where the new
  amount stayed for the next payment and the old one had been there for the payment before.
- `deductible`: bills this calendar year from the same insurer on the same account whose description
  says *eigen risico*, *deductible*, *own risk* or *eigen bijdrage*.
- `renewal`: for health always the next 1 January, with `switchUntil` 31 December; otherwise
  `renewsOn` rolled forward a year at a time to today or later.

| Call | What it does |
|---|---|
| `PUT /api/recurring/{id}/product` with `{ "kind": "insurance", "facts": {…}, "example": false }` | Stores the facts. `covers` is one or more of `health`, `liability`, `contents`, `home`, `car`, `travel`, `legal`, `life`, `funeral`, `other`. `renewsOn` is optional (within ten years of today). `deductible` and `newPremium` are optional, in cents up to €10,000. `newFrom` is required with `newPremium` and must be within a year from today. A wrong fact gives 400 with `field`; money coming in gives 409 |
| `PUT /api/recurring/{id}/product` with `{ "kind": "insurance", "dismissed": true }` | *It is not*: the app stops asking |
| `DELETE /api/recurring/{id}/product` | Forgets the facts or the answer |

The forecast uses `newPremium` from `newFrom` (certainty 0.5, note *the new premium from your
insurer*). The prediction lists it in `changes` with `kind: "premium"`, and `/api/outlook` →
`events` marks the day (*New premium +€7/mo*). `/api/recurring` rows carry `product: "insurance"` and
`insurance: true` for every premium that is an insurance, or looks like one and was not dismissed.

Two nudge rules are added the first time they apply, checked once a day:
- `insurance_health_switch`: from 15 November to 31 December, once a year for each health insurance.
  It gives next year's premium when `newFrom` is the next 1 January, or else asks for it, and says
  you can switch until 31 December.
- `insurance_renewal`: within 30 days of the renewal of another insurance, once for each renewal day.

### Loans: debts paid off from outside

A loan here is a debt paid off to someone outside the app: a personal loan or revolving credit from
another lender, an energy-saving loan (Warmtefonds), study debt at DUO, or money from family. The app
does not lend money. The bank shows the repayment, not the debt. A loan is a product
(`kind: "loan"`) on the recurring pattern of the repayment. The design and why it was chosen are in
[designs/loans.md](designs/loans.md).

`GET /api/recurring/{id}/prediction` has `suggest: "loan"` for a pattern going out in the Loans
category (`finance.loan`), or whose name or purpose has *lening*, *loan*, *krediet*, *DUO*,
*Warmtefonds*, *terugbetaling*, *paying back* or *pay back* in it. Not when it looks like a credit card
bill, a mortgage or an insurance. `exampleLoan` holds facts for the kind it looks like, and
`exampleLoans` holds facts for each kind. Once it is a loan, `product.facts` is:

```json
{ "kind": "personal", "balance": 496800, "balanceOn": "2026-12-13", "ratePct": 7.9, "limit": null }
```

and `product.view`:

```json
{ "kind": "personal", "balance": 496800, "payment": 19490, "cadence": "monthly", "ratePct": 7.9,
  "interest": 3271, "repayment": 16219, "paymentsLeft": 28, "lastPayment": "2029-03-21", "lastAmount": 19384,
  "lastSource": "computed", "interestLeft": 48814, "leftAtEnd": 0,
  "paid": { "count": 19, "amount": 370310, "since": "2025-05-20" }, "extra": { "count": 0, "amount": 0, "last": null },
  "limit": null, "available": null, "note": null }
```

- `balance`: `facts.balance` less each booked repayment of the pattern after `balanceOn`, each less
  a period's interest on what was left. The server sets `balanceOn` to the day the facts are saved.
- `extra`: extra repayments, other booked payments to the same account of the lender (the latest
  `counterparty_account` of the pattern) that are not part of it. After `balanceOn`, or on that day
  when booked after the facts were saved, each comes off `balance` in full.
- `lastPayment`: with an end date on the pattern (bank order or user), the last expected payment on
  or before it (`lastSource: "end_date"`). `leftAtEnd` is then what the payments up to that date do
  not repay. Without an end date it is worked out from the balance, the rate and the payment
  (`"computed"`), or `null` when the payment does not cover the interest or it takes more than 50
  years.
- `note`: a sentence for study debt (DUO sets the amount, what is left is waived), revolving credit
  (2% of the limit counts for a mortgage), an energy-saving loan (early repayment), an amount left at
  the end date, or a payment below the interest.

| Call | What it does |
|---|---|
| `PUT /api/recurring/{id}/product` with `{ "kind": "loan", "facts": {…}, "example": false }` | Stores the facts. `kind` is one of `personal`, `revolving`, `energy`, `study`, `family`, `other`. `balance` is required, in whole cents up to €500,000. `ratePct` is 0–25 (empty is 0). `limit` only for `revolving`, at least `balance`. A wrong fact gives 400 with `field`; money coming in gives 409 |
| `PUT /api/recurring/{id}/product` with `{ "kind": "loan", "dismissed": true }` | *It is not*: the app stops asking |
| `GET /api/loans` | All loans together: `items` (series, name, purpose, kind, balance, payment, `perMonth`, rate, last payment and its source, payments left, limit), `balance`, `perMonth`, `interestLeft`, and `debtFree` (the last of the last payments, when every loan has one) |

For a computed last payment, the forecast lowers the last payment to `lastAmount` (a `step`, from
half a period before) and then stops the payment (`payoff` with amount 0, from half a period after,
note *the loan is paid off*). The prediction lists the `payoff` in `changes`, and `/api/outlook` →
`events` marks it as *Loan paid off*. An end date already stops the pattern by itself.

`/api/recurring` rows carry `product: "loan"` and `loan: true` for every repayment that is a loan,
or looks like one and was not dismissed. `/api/transactions` items carry `product` and `purpose` of
their pattern, so the list can tag a repayment *loan · car*.

The nudge rule `loan_last_payment` is added the first time it applies and is checked once a day. It
fires within 31 days of a computed last payment, once for each date. A last payment from an end date
gets `pattern_ending` instead.

The nudge rule `loan_figures_asked` asks *What do you still owe …?* once for each repayment: for an
active recurring payment that the app would ask *Is this a debt you are paying off?* about (it looks
like a loan, not like a mortgage, an insurance or an investment plan, and the user has not answered),
and for a loan whose figures are still an example. It is checked once a day and opens the payment
under Recurring (`Fill in what is left`), where the form has the payment and its rhythm from the bank
data.

### Payment requests: split a payment

A payment can be split over people who pay you back; only your own share counts as spending. The
choices behind it, including reminding other patpfm users and the legal side, are in
[designs/payment-requests.md](designs/payment-requests.md).

| Call | What it does |
|---|---|
| `PUT /api/transactions/{id}/split` with `{ "shares": [{ "name": "Sam", "amount": 3000, "iban": null }], "expectedOn": "2026-12-20", "note": "Pizza night" }` | Splits a payment going out (409 for money coming in or between your own accounts). 1–20 people, a name of up to 60 characters, an amount in cents above 0, an optional IBAN (checked), `expectedOn` from today up to half a year ahead, a note of up to 80 characters. Together no more than the payment minus shares already paid back. A wrong value gives 400 with a sentence and `field`. Replaces the shares not paid yet; returns `shares` and `own` |
| `DELETE /api/transactions/{id}/split` | Removes the shares not paid back yet |
| `PUT /api/transactions/{id}/parts` with `{ "parts": [{ "categoryId": "…", "amount": 2000, "note": null }] }` | Divides a payment going out over categories (409 for money coming in or between your own accounts): cash from a machine that went to groceries and a restaurant, or one receipt for two kinds of things. 1–10 parts, each a spending category once and not the category of the payment itself, an amount in cents above 0. Together no more than the payment minus what others pay back; what gets no part stays in the payment's own category. Replaces the parts there were; returns `parts` and `rest`. The payment keeps its amount, account and day: only where its money is counted changes, in Insights, budgets and everything else that reads the totals per category |
| `DELETE /api/transactions/{id}/parts` | Makes it one payment again |
| `GET /api/transactions/{id}/receipt` | The photo of the receipt kept with the transaction: `image` (a `data:` address, to show as it is), `bytes` and `addedAt`. 404 when there is none; the transaction itself and the list say so with `hasReceipt` |
| `PUT /api/transactions/{id}/receipt` with `{ "image": "data:image/jpeg;base64,…" }` | Keeps a photo with the transaction, in place of the one there was. One photo per transaction: JPEG, PNG or WebP, at most 800 KB (the web app makes a phone photo smaller before it sends it). What it is, is read from its first bytes, not from what the address says: anything else is refused with 400 on `image` |
| `DELETE /api/transactions/{id}/receipt` | Removes the photo (404 when there is none) |

**Trips.** A trip is a name and its days. Payments made on those days get the trip's tag (the name
in lower case) by themselves, when the trip is added and when a payment comes in later, up to two
weeks after the last day. Left out: money coming in, money between own accounts and fixed costs (a
payment of a recurring pattern). The tag is an ordinary tag: a payment on another day that gets it
by hand (`PATCH /api/transactions/{id}`) counts for the trip, and one on the trip's days that loses
it by hand stays out.

| Request | What it does |
|---|---|
| `GET /api/trips` | The user's trips, the latest first: `name`, `tag`, `startsOn`, `endsOn`, `days`, `state` (`upcoming`, `now`, `over`), `total` and `count` of the payments with the tag |
| `GET /api/trips/{id}` | The summary: `trip`, the total as `before`, `during` and `after` the days, `perDay` (what was paid on the days, per day that has passed), `usualPerDay` (the same kind of payments per day over the twelve weeks before, null with less than four weeks of payments), `categories` (largest first; a divided payment counts per part), `byDay` and the five largest `payments` |
| `POST /api/trips` with `{ "name": "Lisbon", "startsOn": "2027-05-01", "endsOn": "2027-05-05" }` | Adds a trip (201) and tags the payments of its days. A name of at most 30 letters, digits, spaces or dashes; at most 92 days; 409 when the user has a trip of that name |
| `PUT /api/trips/{id}` with the same fields | Other days or another name. Payments of days that are no longer part of it lose the tag, the new days get it, and a new name replaces the tag everywhere |
| `DELETE /api/trips/{id}` | Removes the trip and takes its tag off the payments; the payments themselves do not change |

**What you own and owe.** `GET /api/net-worth` puts everything on two sides: `assets` and `debts`,
each largest first, with `totalAssets`, `totalDebts` and `net`. A line has a `source`: `accounts`
(an own, active account: what is on it is owned, what it is in the red is owed), `investments` (a
plan at today's prices, else the user's own figure, else what was put in; `note` says which),
`home` (the value given with the mortgage), `mortgage` (what is left, and what a savings mortgage
has built up as something owned), `loans` (what is left of each loan) and `own`: what the user
added. `link` is the page that shows it. `types` lists what a user can add per side.

| Request | What it does |
|---|---|
| `POST /api/net-worth/items` with `{ "side": "asset", "type": "crypto", "name": "Bitcoin", "amount": 125000 }` | Adds something the app cannot see (201, answers the whole list). `side` is `asset` or `debt`; `type` one of `types` for that side (`crypto`, `investments`, `savings`, `vehicle`, `other`; `study`, `pay_later`, `credit_card`, `family`, `other`); `amount` in cents, above 0 |
| `PUT /api/net-worth/items/{id}` with the same fields | Changes it. Another amount is a figure of today (`valuedOn`); the same amount keeps its day |
| `DELETE /api/net-worth/items/{id}` | Removes it |

**The review of a month or a year.** `GET /api/review?period=2026-11` (a month) or `?period=2026`
(a year); without `period` the last month that is complete. Calendar months and years; a period
that still runs counts up to today (`period.complete` is false) and is compared with the same
stretch of the one before. It gives `income`, `spent`, `kept` and `keptPct`, `previous` (what was
spent the period before and `changePct`), `payments`, `noSpendDays` (days without a payment apart
from fixed costs), `fixedPct`, the five largest main `categories` with their share, the five
`merchants` most was paid to, the `biggest` payment and the `busiestDay` (all three without fixed
costs), `months` (with a year), the `trips` that started in it, and `periods`: the months and
years there is something to say about. `highlights` says what stood out in sentences with
amounts; `share` says it for others, in shares and names without any amount: the web app draws
the picture to share from it. 400 for what is no month or year, or lies ahead.

**Ask.** `POST /api/ask` with `{ "question": "What did I spend on groceries last month?" }` (at
most 200 characters) answers a question in plain words from the user's own data. No language
model and no outside service is involved, and nothing is stored: the words are matched against
a set of questions the app knows. It answers `text` (sentences), `facts` (label and value, ready
to show), `links` (places in the web app, such as `#transactions?category=…&from=…&to=…`), `more`
(other questions to try) and `understood`. `GET /api/ask` gives `examples` to start from.
`GET /api/terms` gives the terms Ask can explain, each with `id`, `name`, `text` and a `link` to
the screen that shows the user's own (or null): the web app shows them behind the ? next to a
term on a screen.

| It recognises | From |
|---|---|
| What was spent, on a category (by its name or another word for it), at a shop (the words in the description or the name), or in all | `spend_slice`, compared with the month, the week or the same days of the year before |
| What came in; the largest payment | the transactions of the days |
| Free to spend; whether an amount fits today | the stored free to spend; the same check as `POST /api/afford` |
| Balances, also savings only | the active own accounts |
| What is coming, a named bill or the next income | `forecast_item`, three months ahead |
| Fixed costs; goals | the active recurring patterns, per month; the active goals |
| What a term means (a direct debit, a buffer, free to spend, the financial month, fixed costs, interest on a debt, setting aside, an overdraft) | a fixed text |

The days are read from the question (`today`, `yesterday`, `this week`, `last month`, `in march`,
`in 2025`, `the last 30 days`); without them a question about spending is about this month. What
is not recognised becomes a search in the user's transactions, with `understood: false` when
that finds nothing either.

**Savings pots.** The money in a savings account, divided over what it is for: a goal can be
kept in a savings account, and a pot sets money apart there without a target. What is in no pot
is `free`. Nothing moves at the bank, and the balance of the account does not change. Amounts are
in cents.

| Route | What it does |
|---|---|
| `GET /api/pots` | `accounts`: every active savings account with `balance`, `inPots`, `free` (never below 0), `short` (how much more the pots hold than the account has) and its `pots` (`kind` `goal` or `pot`, `name`, `balance`, `target` for a goal); `loose`: the goals kept in no account |
| `POST /api/pots` with `{ "accountId": "…", "name": "Buffer", "amount": 30000 }` | Adds a pot (201, answers the whole list). `amount` comes from what is free and is 0 when left out; 400 when it is more than that, 404 when the account is not a savings account of the user |
| `POST /api/pots/move` with `{ "accountId": "…", "from": null, "to": { "kind": "goal", "id": "…" }, "amount": 5000 }` | Moves an amount inside one account. `from` and `to` are a pot or a goal in that account, or `null` for what is in no pot. 400 when it is more than the source holds (or than what is free), or when both are the same; 404 when one of them is not in the account. A goal's balance changes with it; `nudges` counts the messages that gave, such as a milestone |
| `PUT /api/pots/goals/{id}` with `{ "accountId": "…" }` | Keeps a goal in a savings account; `null` keeps it in none. Its balance stays |
| `PATCH /api/pots/{id}` with `{ "name": "Taxes" }` | Renames a pot |
| `DELETE /api/pots/{id}` | Removes a pot; what was in it is free again |

**Challenges.** Something short to try: `no_spend_weekend` (the coming Saturday and Sunday, or
today's when it is Saturday, without spending), `week_under_usual` (seven days from today under
what a week costs on average over the eight weeks before) and `save_more_each_week` (four weeks
from today, €5 to a savings account in the first and each week a euro more). Spending is money
going out that is not a fixed cost (a recurring series), not between own accounts and not
reversed, less what others pay back; saving is what is booked onto a savings account.

| | |
|---|---|
| `GET /api/challenges` | `active` (with `progress` in a sentence, `daysLeft`, `donePct`), `offers` (the kinds that do not run, each with `what` it asks, its days and its `target` when started today), `past` (the last ten that ended), `streak` (won in a row up to the last one that ended; a stopped one does not count) and `won` |
| `POST /api/challenges` with `{ "kind": "week_under_usual" }` | Starts it (201, answers the whole list) and fixes its days and amount. 409 when that kind runs already or is not offered: a week under the usual needs payments in at least four of the last eight weeks, saving more a savings account |
| `DELETE /api/challenges/{id}` | Stops one that runs; it stays in `past` as `stopped` |

Each recompute (step *Challenges*) judges the running ones on the fresh transactions: a weekend
or a week is `lost` on the payment that breaks it, saving more when a week that is over fell
short, and each is `won` the day after its last day. One that ends gets the rule `challenge_done`
and one nudge (*You made it: …* or *Not this time: …*), not on a historical load.


`GET /api/transactions/{id}` gives `parts` and `splitOut` (their sum); the list gives `splitOut`.
A split over people comes first: shares can take at most what is not divided over categories.
| `GET /api/payment-requests` | `open` shares with `what`, `late` (days), `payTo` (your IBAN for the reminder, when the account has a valid one) and up to five `candidates` (incoming payments of the same amount that are not linked yet); `settled` in the last 60 days; `totals` (`open`, `people`, `late`) |
| `PATCH /api/payment-requests/{id}` with `{ "status": "paid", "transactionId": "…" }` | Paid, optionally with the incoming payment that paid it (409 if that one is linked already) |
| `PATCH /api/payment-requests/{id}` with `{ "status": "forgiven" }` / `"open"` / `{ "expectedOn": "…" }` | Let it go (your own cost again), open again, or a new date. Unlinking a payment remembers it in `not_matches`, so it is not recognised again |

`transaction.shared_out` is the sum of the open and paid shares. Rollups, budgets, tag totals and
the day-to-day forecast count `|amount| − shared_out`. Transactions carry `sharedOut`; the detail
also `shares` and, for a repayment, `paysBackShare`.

Each recompute first links repayments: an incoming payment of exactly the amount, after the split
payment, from the IBAN given or from a name that fits in the counterparty or the description
(`Sam` fits `S. de Jong`). The repayment goes under `transfers.paid_back` (a transfer, so not
income) unless the user chose its category. Open shares then become `forecast_item`s with source
`payment_request`, `share_id` and certainty 0.6, on the expected date or today once that passed,
for up to 14 days after it. Coming up, the Outlook and `/api/outlook` show them; free to spend,
bill cover, explain and the *short ahead* measure leave them out.

Nudge rules, added the first time they apply:
- `payment_request_due` fires on the expected date (`r1`) and once more 7 to 14 days later (`r2`).
- `payment_request_paid` fires when a repayment is linked.

The example households *First job, sharing a flat* and *Studying, renting a room* each have a split
payment with one share paid back and one open.

#### Request links

An open share can get a link to send with the reminder. Someone who also uses patpfm can add the
request to their own app. Why it works this way is in
[designs/payment-requests.md](designs/payment-requests.md#request-links-as-built).

| Call | What it does |
|---|---|
| `POST /api/payment-requests/{id}/link` with `{ "fromName": "Noor" }` | Makes the link, or opens a withdrawn one again (the same link). `fromName` is the name shown on it, 1–60 characters. 404 for a share that is not yours, 409 when it is not open or the account has no valid IBAN. Returns `link` |
| `DELETE /api/payment-requests/{id}/link` | Withdraws the link (404 when there is no open one) |
| `GET /api/incoming-requests` | Requests you added: `open` (with `late` in days), `done` in the last 60 days, and open ones the sender closed (`closed`: a sentence such as *Noor withdrew the request*), and the senders you `muted` |
| `PATCH /api/incoming-requests/{id}` with `{ "status": "paid" }` / `"dismissed"` / `"open"` and/or `{ "tellSender": true }` | Paid another way, not paying it, open again; whether the sender may see that it is in your app |
| `DELETE /api/incoming-requests/{id}` | Removes it from your app |
| `POST /api/incoming-requests/{id}/mute` | Mutes its sender: no reminders, and their pages no longer offer *Add to my app* (409 when the sender's account is gone) |
| `DELETE /api/request-mutes/{userId}` | Unmutes |

`GET /api/payment-requests` gives each open share `link`: `{ id, fromName, status, createdAt,
addedAt, url }`. `addedAt` is when the first receiver who allowed it added the request, else
null; `url` only while the link is open.

The token in `/r/{token}` is the link's id (22 characters, base64url) followed by 22 characters of
an HMAC over it with `SESSION_SECRET`. Nothing secret is stored; a changed token gives 404.

Pages outside `/api`, without signing in:
- `GET /r/{token}` is a plain page with who asks, the amount, the IBAN, the description and the
  date (200), *not found* (404) or *no longer open* (410). No scripts, `Content-Security-Policy:
  default-src 'none'`, `no-store`, `no-referrer`, `noindex`. Signed in, it shows *Add to my app*.
- `POST /r/{token}/add` (form, `tell=1` to tell the sender) adds it and redirects to `/#pay`.
  It needs an `Origin` of the app itself (else 403). Without a session it redirects to
  `/?r={token}`, which after signing in returns to the page.

Each recompute of the receiver marks a request paid when an outgoing payment of exactly the amount
went to the IBAN after it was added, and turns open requests into `forecast_item`s with source
`request_in`, `request_id` and certainty 0.8, label *Pay back {name}*, for up to 14 days after the
date. Free to spend counts them, as any expected payment. The nudge rule
`payment_request_asked` (*A payment someone asked of you*) fires on the date (`r1`) and once
more 7 days or later (`r2`), not for muted senders. When the sender withdraws, settles or splits
again, the receivers who added it are recomputed at once.

### Measures to save more and avoid running short

Eight ready-made measures are added once to every household. Each is ordinary configuration: a
calculation (folder *Measures*), a nudge rule with a condition on it, and a widget. The widget shows
on a screen for as long as the rule's condition holds, with the rule's own message next to a picture
of the numbers. Change the threshold or the text under Nudges and the widget follows; pause or
remove the rule and the widget is gone.

| Measure | Calculation | Rule fires when | Checked | Widget on | Picture |
|---|---|---|---|---|---|
| Balance dips below your buffer | *Short of your buffer* = safety buffer − lowest balance in the next 30 days | above €0 | daily | Home, Outlook | Predicted balance with the buffer line and the lowest point |
| Spending faster than normal | *Over the normal month* = spending by month end − upper limit of normal for this month | above €0 | daily | Home, Insights | Track with spent so far, where it is heading and the normal band |
| Savings rate is low | *Savings rate, last 3 months* | below 10% | 1st of the month | Insights | Ring with the rate and the level aimed for |
| Goals ask more than is left over | *Goals: short per month* = needed per month for all goals − left over per month (last 90 days); 0 without goals | above €0 | Mondays | Goals | Two bars: goals need, left over |

| Money left over before payday | *Spare before payday* = lowest balance until the next income − safety buffer, in the last five days before that income; 0 earlier | above €25 | daily | Home, Goals | The amount, with the buffer it is measured against |
| Round-ups to set aside | *Round-ups last month* = every everyday payment of last month rounded up to the next euro | at least €5 | 1st of the month | Goals | The amount and the month |
| Balance heads below zero | *Short of zero* = 0 − lowest balance in the next 30 days | above €0 | daily | Home, Outlook | The lowest point and the ways to prevent it, cheapest first |
| A budget is going fast | *Budgets going fast* = number of [budgets](#budgets-per-category) ahead of an even pace or used up | above 0 | daily | Insights, Home | The budgets concerned, each on a track with the pace mark |

The first four are added to every household; the last four were added later and reach existing
households the next time the day changes. Each measure is added once: remove its rule and it stays
away.

**Moving money.** The first two offer *Move it to savings* and *Not this time*:
`POST /api/measures/sweep_spare/answer` or `/api/measures/round_ups/answer` with
`{ "action": "transfer" | "skip" }`. The server works out the amount itself, from the numbers
the widget shows. `transfer` writes a [transfer request](transfer-requests.md) (purpose
`sweep_spare` or `round_ups`, 202); the app still never moves money itself. Either answer hides
the widget for that period (until the next income, or for the month). When the bank rejects the
transfer or it fails or expires, the offer comes back. A requested transfer does not lower free
to spend until the booking arrives.

**Ways out of a dip.** The widget of *Balance heads below zero* lists up to three, in this order:
spend less per day until the lowest point (capped at your usual everyday spending), move money
from a savings account, or pay one expected payment later (the smallest one that covers the gap
alone, otherwise the largest before the dip). Each says whether it is enough on its own. While
this widget shows, *Balance dips below your buffer* does not.

**Round-ups block.** The calculation block *Round-ups* (`round_ups`) takes a period, what to round
up to (`step`: `100`, `200` or `500` cents) and optionally categories. Recurring payments and
transfers are not rounded.

![Ways out of a predicted dip](app/measure-short.png)

`GET /api/widgets?screen=home|insights|outlook|goals` returns the widgets that apply today:
`key`, `ruleId`, `rule`, `title`, `body` (the rule's message, filled in), `threshold` and `data`
(the numbers for the picture). "Hide for today" is kept in the browser.

Example, the first measure as it is stored:

```json
{
  "calculation": {
    "name": "Short of your buffer",
    "graph": {
      "output": "short",
      "nodes": [
        { "id": "buffer", "type": "safety_buffer" },
        { "id": "low", "type": "lowest_balance", "params": { "window": "next_30_days" } },
        { "id": "short", "type": "subtract" }
      ],
      "edges": [ { "from": "buffer", "to": "short", "port": "a" }, { "from": "low", "to": "short", "port": "b" } ]
    }
  },
  "rule": {
    "name": "Balance dips below your buffer",
    "trigger": { "type": "schedule", "every": "day" },
    "condition": { "match": "all", "checks": [ { "calculation": "<id of the calculation>", "op": "gt", "value": 0 } ] },
    "firingMode": "edge", "cooldownDays": 7,
    "message": { "title": "Your balance is heading below your buffer 📉", "body": "In the next 30 days it comes {{value}} short of the buffer you want to keep. Moving a payment or spending a little less now prevents it." }
  }
}
```

![Measure widgets on Home](app/measure-home.png)
![Measure widgets on Insights](app/measure-insights.png)
![Measure widget on Goals](app/measure-goals.png)

### Budgets per category

A budget is an amount per [financial month](#financial-month) for a category, counted with
everything below it. Budgets are on Insights.

| Call | What it does |
|---|---|
| `GET /api/budgets` | `period` (start, end, days, day number, days left), `budgets`, their `total`, and `options`: categories of the first two levels you spent on in the last 90 days and have no budget for yet, with what you usually spend per month |
| `GET /api/budgets/proposal` | `budgets`: at most four categories of everyday spending (second level, none with a fixed cost such as an insurance or a subscription below it, at least €25 a month, none that has a budget itself or above or below it) with `usual` per month over the last 90 days and `amount`, the usual rounded up to €10. Empty with less than two months of spending |
| `POST /api/budgets/proposal` | Sets the proposed budgets as they are now; answers `{ "ok": true, "set": 2 }` |
| `PUT /api/budgets/:categoryId` with `{ "amount": cents }` | Sets or changes the budget of that category |
| `DELETE /api/budgets/:categoryId` | Removes it |

Per budget: `amount`, `spent` (this financial month so far), `left`, `weekly` (what is left spread
over the days left, per week, never more than what is left), `expected` (where an even pace would
be today), `projected` (where this pace ends) and `status`: `over` when more is spent than the
budget, `fast` when spending is more than 10% and more than €5 ahead of an even pace, otherwise
`on_track`. A budget on a category and one on its parent both count the same payments.

Calculation blocks (group *Your goals*): *Budget*, *Left in budget* and *Budget per week*, for
the categories you choose or all budgets together, and *Budgets going fast* (a number). The
measure *A budget is going fast* uses the last one: checked daily, it shows the budgets concerned
on Insights and Home with what per week keeps each within its amount.

![Budgets on Insights](app/budgets.png)

### The shared view

Two users show each other the accounts they choose, for a household or a flat. It is the one place
where a user reads something of another user, and only what that user chose to show.

| Route | What it does |
|---|---|
| `GET /api/shared` | `links` (`id`, `status` `invited` or `active`, `invitedByMe`, `with`, `myAccounts`, `theirAccounts`) and your `accounts` to choose from |
| `POST /api/shared` | `{ "name", "accountIds" }`: asks the user who signs in with that name. 404 when no one does, 400 for yourself or an account that is not yours, 409 when the two of you already share or one has asked |
| `POST /api/shared/{id}/accept` | `{ "accountIds" }`: the one who was asked says yes and chooses accounts. 404 for anyone else |
| `PUT /api/shared/{id}/accounts` | `{ "accountIds" }`: either of the two chooses again which of their own accounts to show |
| `DELETE /api/shared/{id}` | Stops sharing, declines or takes back an invitation: either of the two |
| `GET /api/shared/{id}/view?month=2026-12-01` | The view of one month (default: this month). 404 until it is accepted and for anyone who is not one of the two |

The view has `accounts` (`name`, `type`, `balance`, `owner` `me`, `them` or `both`), `balance`,
`spent`, `paid` (`me`, `them`, `both`, and `myShare`: your percent of what the two of you paid from
accounts of your own), `spending` per main category with the same split, and `upcoming` with
`upcomingTotal`: the bills expected in the next 31 days. Spending is booked payments without money
moved between own accounts. An account both hold under the same account number and both show is
one account (`both`) and counts once, from the copy of the one who looks. Single payments are not
in the view.

### Subscriptions, price rises and extra money

`GET /api/subscriptions` lists the recurring payments that are a subscription: series of type
subscription, plus those in the categories phone, internet and TV, and subscriptions. Per item:
`name`, `cadence`, `amount`, `perMonth`, `perYear`, `since`, `lastPaid`, `nextExpected`,
`payments` and `price`. The reply also has the totals `perMonth` and `perYear` and `shareOfIncome` (percent of your monthly income). Recurring shows
this list above the other patterns.

**Still used, and cancelling.** The app cannot see whether a subscription is used, so it asks.
`PUT /api/subscriptions/{id}` with `{ "used": "yes" | "no" }` keeps the answer; `ask` on the item
is true while there is none, or when it is older than 180 days. Those answered `no` and not
cancelled are counted in `unused` (`count`, `perYear`). `cancel` on each item is how to cancel a
subscription of that kind, as steps in the user's language: an online service, a contract (phone,
internet) or a membership (hobbies and sport). `{ "cancelled": true }` marks it as cancelled today
(`cancelledOn`), `false` takes that back. A payment more than 35 days after that day is
`paidAfterCancel` (`date`, `amount`) and fires the nudge event `cancelled_still_paid` once
(placeholders `{{name}}`, `{{amount}}`, `{{date}}`, `{{cancelled}}`). 404 for an id that is not one
of your subscriptions.

**Free trials.** `POST /api/subscriptions/trials` with `{ "name", "endsOn", "amount", "cadence" }`
(`amount` in cents is what it costs each `monthly`, the default, or `yearly` after the trial; 400
when `endsOn` is in the past) adds a trial, `DELETE /api/subscriptions/trials/{id}` removes it. They
are in `trials` of the list (`daysLeft`, `perYear`) until a week after the end. A trial that ends
within three days fires the nudge event `trial_ending` once (placeholders `{{name}}`, `{{when}}`,
`{{price}}`, `{{date}}`). Both rules are added the first time they are needed.

`price` is set when the latest payment is more than 2% and at least €0.50 above the two payments
before it, and those two were equal within 2%: `{ from, to, pct, date }`. A rise is reported once:
the nudge event `price_increased` fires for it (placeholders `{{name}}`, `{{amount}}`, `{{old}}`,
`{{increase}}`, `{{per_year}}`), and the rule *A subscription raises its price* is added the
first time it is needed.

Extra money is an incoming payment that belongs to no recurring pattern, is no transfer between
your own accounts, and is at least €200 and at least 20% of your main income. It fires the nudge
event `windfall_received` (placeholders `{{name}}`, `{{amount}}`, `{{share}}`, `{{part}}`) with
the rule *Extra money comes in*. While the nudge is unanswered, `GET /api/widgets` for Home and
Goals includes a widget with key `windfall` that offers to move the share set in the preference
`windfallShare` (default 50%) to savings. `POST /api/measures/windfall/answer` with
`{ "action": "transfer" | "skip" }` works as for the other measures that move money.

**Extra repayment.** The widgets `windfall` and `sweep_spare` carry `data.repay` when the same
amount could go to a debt instead ([design](designs/extra-repayment.md)); null otherwise, or when
the preference `offerExtraRepay` is off. It names the debt with the highest rate among the loans,
then the mortgages, whose rate is at least one percentage point above what the savings earn,
leaving out study debt, interest-free loans and savings mortgages; a mortgage only up to 10% of
its balance a calendar year, less what was repaid extra this year. Fields: `seriesId`, `name`,
`product` (`loan` or `mortgage`), `kind`, `ratePct`, `savingsPct` and `savingsSource` (`yours`:
the preference `savingsInterestPct`; `bank`: the interest booked on the savings accounts in the last
365 days, by its description (*rente*, *interest*), against their balance now; `assumed`: 1.5%),
`balance`, `amount`,
`monthlyLess` (interest a month), `interestSaved` and `paymentsSooner` (keeping the same payment;
null when it can't be said), `maxFee` (a personal loan: 1%, or 0.5% in its last year), `freeLeft`
(a mortgage's fee-free part left this year), `iban` (the lender's account from the bank data, or
null) and `note`. `POST /api/measures/{windfall|sweep_spare}/answer` with `{ "action": "repay" }`
works the debt and amount out again, notes the answer (it counts as answered, like `transfer`) and
returns `repay` and `pay` (`iban`, `name`, `amount`, `desc`) to fill in Pay. Nothing is paid until
the user confirms the payment. 409 when no debt is worth it now; 400 for a measure that only goes
to savings.

Both are only checked for new transactions, not while history is loaded.

![Subscriptions on Recurring](app/subscriptions.png)

### Preferences

The parameters a user sets about their own money. One registry (`apps/backend/src/preferences.ts`)
describes every field; the screen, the validation, the calculation block and the history follow from it.

| Endpoint | Purpose |
|---|---|
| `GET /api/preferences` | `fields` (key, group, label, hint, kind, limits, `value`, `shown`) and `history` (the last 30 changes with `from`, `to`, `by`, `at`) |
| `PATCH /api/preferences` | Any of the keys with a new value, amounts in cents: `{ "safetyBuffer": 25000 }`. Recomputes free to spend |

| Key | Kind | Meaning |
|---|---|---|
| `safetyBuffer` | money | Kept out of free to spend; the buffer measure warns when the balance heads below it |
| `smoothBills` | on/off | Bill smoothing |
| `savingsRateTarget` | percentage | The savings rate the user aims for (default 10) |
| `windfallShare` | percentage | The part of extra money the app offers to move to savings (default 50) |
| `offerExtraRepay` | on/off | Also offer to repay extra money on the costliest debt (default on) |
| `savingsInterestPct` | rate (0 to 10, two decimals, or `null`) | The yearly rate the savings earn, for the extra repayment offers. `null` (default): worked out from the interest the bank paid, else 1.5% |
| `missedGraceDays` | number, 0 to 14 | Days an expected payment may be late before it is reported as missed |
| `financialMonth` | `income`, `fixed_day` or `calendar` | When the financial month starts (default `income`) |
| `financialMonthDay` | number, 1 to 28 | The day it starts with `fixed_day`, and when it cannot follow the income |
| `financialMonthShift` | on/off | Start on the last banking day before that day when it falls in a weekend or on a bank holiday (default on) |

- **Calculations:** the block *Your preference* (group Numbers) returns one of these values, so a
  calculation can compare, for example, the savings rate with the target.
- **History:** every change is stored in `preference_change`, whoever made it.
- **Nudges:** rules on the event `preference_changed` run once per changed preference, with the
  placeholders `{{setting}}`, `{{from}}` and `{{to}}`.

### Financial month

The financial month runs roughly from money in until the next money in. The user chooses how it is
set under Preferences (`apps/backend/src/finmonth.ts`):

| Mode | The month starts |
|---|---|
| `income` | The day the main income was booked. Only possible with one clear monthly income |
| `fixed_day` | On `financialMonthDay` (1 to 28); with `financialMonthShift` on the last banking day on or before it |
| `calendar` | On the 1st |

- **Can it follow the income?** Yes with one monthly income that no other regular income comes close
  to (a second one counts from half the size of the main one). Not with no regular income, an income
  every four weeks or week, or several main incomes. While it cannot, `income` behaves as `fixed_day`
  and the endpoint says so in `fallback`.
- **Banking days** are Monday to Friday without the TARGET holidays (New Year, Good Friday, Easter
  Monday, 1 May, 25 and 26 December). A salary due on the 25th that is paid on Friday the 23rd then
  starts the month it is meant for, so no month gets two salaries and the next none.
- **Free to spend** runs until the next main income in mode `income` (as before), and until the end
  of the financial month in the other two modes.
- **Insights** offers *This financial month* and *Last financial month* and draws its bars per
  financial month, unless the mode is `calendar`.
- **Calculations:** periods *This financial month*, *Last financial month* and *Same days last
  financial month* on every block that takes a period.
- **When the income pattern changes** (it can follow the income now, or no longer can), every
  recalculation notices. It fires the nudge event `income_pattern_changed` (placeholders
  `{{what_changed}}`, `{{advice}}`, `{{before}}`, `{{now}}`), adds the example rule *Income pattern
  changed* once, and shows a widget on Home and Preferences that explains before and now and offers
  the fitting setting. The widget goes when the user applies the suggestion or answers *Got it*, or
  when the rule is switched off.

| Endpoint | Purpose |
|---|---|
| `GET /api/financial-months?months=12` | `mode`, `effectiveMode`, `day`, `shift`, `pattern` (`determinable`, `description`), `fallback`, and `months` (`start`, `end`, `label`, `days`, `spent`, `income`, `current`) |
| `POST /api/financial-months/review` | `{ "action": "apply" }` takes over the suggested setting, `{ "action": "dismiss" }` only removes the note |

![The widget that explains a changed income pattern](app/financial-month.png)


### Bills that don't fit: cover from another account

An expected payment (`forecast_item`) that would push the account it is taken from below zero is a
bill that does not fit. Per account the expected payments and incomes are walked in date order
from the current balance; transfers for a cover that are under way count as arrived.

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/bill-cover` | The settings, the accounts that can cover, the bills that will not fit in the next 30 days (`upcoming`), what was done before (`recent`) and the counts over 90 days |
| `PUT` | `/api/bill-cover` | Change `enabled`, `accountId` (or `null`) and `leadDays` (0 to 7). Acts at once on what is due within the lead time |

What happens, each time the user is brought up to date (not while history is loaded):

1. The bills due within `leadDays` that do not fit are found.
2. Covering is on, an account is chosen and it holds the missing amount: a transfer request is
   recorded with purpose `bill_cover`, from the chosen account to the account of the payment, for
   the missing amount only. Its event `transfer.requested` goes to `pfm.transfer-requests.v1` through
   the outbox, as for [any transfer](transfer-requests.md). The event `bill_covered` fires and
   the default rule puts a nudge in the inbox.
3. Otherwise the reason is recorded (`off`, `no_account`, `insufficient`, `same_account`) and the
   event `bill_not_covered` fires. Its nudge has channel `push`: besides `nudge.created`, an
   event `push.requested` (title, body, rule, actions) goes to `pfm.events.v1` for a notification service.
   Its action moves the missing amount by hand, filled in on Pay; when the setting is the reason,
   it first offers to choose the account.
   No such service is connected yet; the web app shows the message as a phone would.
4. A cover the bank rejects, fails or lets expire becomes `not_possible` with reason `failed`,
   and the user gets the push. It is not asked for again.

Each bill is handled once per due date (table `bill_cover`). A bill that could not be covered is
covered after all when that becomes possible, for example after switching covering on.

The calculation block `bill_covers` (parameters `period` and `outcome`: `any`, `covered`,
`not_possible`) gives the number of bills that did not fit in a period, for calculations, widgets
and nudge rules. Placeholders for rules on the two events: `{{name}}`, `{{amount}}`, `{{date}}`,
`{{short}}`, `{{account}}`, `{{from_account}}`, `{{why}}`.

![Bills that don't fit on Home, with the push message](app/bill-cover.png)

![The settings under Preferences](app/bill-cover-settings.png)

### Look: colour theme and light or dark

`GET /api/me` returns `look: { theme, mode }`. `PUT /api/look` with both fields changes it:
`theme` is one of `violet`, `ocean`, `forest`, `sunset`, `rose`, `slate`; `mode` is `system`,
`light` or `dark`. Stored on `app_user` (`color_theme`, `color_mode`). The colours are in the web
app's style sheet: a theme sets four colours on `[data-accent="…"]` and the rest is derived. The
web app keeps a copy on the device to paint in the right colours before the answer is in.

### How much a user sees: groups and layouts

Every user is in one of four groups (`essentials`, `guided`, `planner`, `expert`). `GET /api/me`
returns `experience: { type, personal, layout }`; `layout` is `{ nav: [page], pages: { page:
[{ id, width, variant }] } }`: the pages in the menu and, per page, the elements that are shown,
in order (`width`: `half` or `full`; `variant`: `full` or `simple`). The web app draws exactly
that. Which layout it is: the one made for this user alone (`personal: true`), else the one an
administrator gave the group, else the one of the group that comes with the app. The groups, the
admin routes and how to add an element are in [experience-levels.md](experience-levels.md).

### Language: English or Dutch

`GET /api/me` returns `language` (`en` or `nl`); `PUT /api/language` with `{ "language": "nl" }`
changes it. Stored on `app_user.language`. From then on what the app writes for this user is in that
language: refusals (`error`), sentences and labels in answers, the answers of Ask, and the nudges
written from that moment (a nudge already in the inbox stays as it was written). Amounts inside
such texts follow it too (`€ 1.234,50`). Before signing in, a refusal follows the request's
`Accept-Language` header (Dutch when it starts with `nl`). Field names, enum values and amounts in
cents are the same in both languages. How texts get their Dutch one is in
[language.md](language.md).
