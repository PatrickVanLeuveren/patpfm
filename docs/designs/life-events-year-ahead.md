# Life events: the year ahead

The second step of [life events with a plan](life-events-plan.md). A life event changes what comes in
and goes out every month: a baby brings childcare and child benefit, moving in together shares the
costs of the home, a bought home brings a mortgage instead of rent. This step shows those changes from
the day they start, so a user sees in time whether a month would come up short.

## The three options

### A. Plans as predicted payments in the daily projection

The changes of a planned event become predicted payments in the projected balance and in free to spend,
like the payments of a recurring pattern.

- For: one picture; the projected balance already shows everything.
- Against: the projection looks 92 days ahead, and most events are further away than that, so it would
  rarely show anything. The amounts are estimates, so free to spend, which people act on today, would
  change on a guess. And `/api/outlook` would need reworking first (it is not yet in the contract).

### B. The year ahead on Outlook, per month (chosen)

A new section under the balance trend: per month, for twelve months, what a usual month leaves over
(regular income minus fixed costs and the usual day-to-day spending), and the monthly changes of
confirmed life events counted from the month they start. The daily projection and free to spend stay
on real payments.

- For: a year is long enough to see most planned events; a month is the unit people plan in; estimates
  stay apart from what the app knows from payments, and say so.
- Against: a second view of the future next to the projection. The usual month is an average, so it is
  rougher than the daily projection.

### C. Planned patterns under Recurring

Each change becomes a pattern under Recurring, marked as planned, that the projection then follows.

- For: reuses what is there.
- Against: Recurring is what the bank data shows; planned patterns would clutter it and be counted
  twice once the real payments start.

## Why B

The changes are estimates for months that are mostly beyond the daily projection. A month view a year
ahead shows them where they matter, without touching the figures people act on today. Once a change has
started, the user's own payments show it: the year ahead stops counting it then, and the plan says so.

## How it works

- Each plan in `apps/backend/src/lifeplans.ts` has `changes`: a key, a name, an example amount per
  month (or worked out from the payments for the home: half of it when moving in together, the rent no
  longer paid when buying), after how many months it starts, every month or quarter, and why.

  | Event | Change | Example | From |
  |---|---|---|---|
  | Moving in together | Sharing the costs of the home | half of what you pay for housing now | the day |
  | | Shared bills | +€30 | a month later |
  | Buying a home | Mortgage | −€1,300 | the day |
  | | Rent | the rent you pay now, no longer paid | a month later |
  | | Costs of owning a home | −€250 | the day |
  | | Term life insurance (added with [buying a home worked out](home-purchase.md)) | −€20 | the day |
  | A baby | Costs of a baby | −€250 | the day |
  | | Child benefit | +€280 a quarter | three months later |
  | | Childcare | −€600 | four months later |

- The user can set an amount of their own (`life_event.changes`, key → cents; 0 switches it off).
- `GET /api/outlook/year` (`apps/backend/src/yearahead.ts`) works out twelve months: income and fixed
  costs from the recurring patterns on the accounts in free to spend, without transfers between own
  accounts; day-to-day from the usual spending per day; and the changes of confirmed events whose
  first day is still to come.
- The web app (`apps/web/src/yearahead.tsx`) shows it as bars above and below the line, a dash for a
  usual month in the months that change, the event's icon over the month it starts, a tooltip with how
  it adds up, a list of the changes and a table.

## As built

| Outlook | On a phone |
|---|---|
| ![The year ahead](life-events-year-ahead/outlook-desktop.png) | ![Phone](life-events-year-ahead/outlook-mobile.png) |

| The plan: every month | On a phone |
|---|---|
| ![Every month](life-events-year-ahead/goals-desktop.png) | ![Phone](life-events-year-ahead/goals-mobile.png) |
