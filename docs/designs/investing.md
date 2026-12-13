# Investing: three designs and the one we kept

The app reads bank transactions (PSD2). For investing that shows only the money going to the
provider, and anything that comes back. What it is worth, which funds it holds and how they did is
at the provider, and PSD2 does not reach it. The question for each design is therefore also where
the value comes from, and how far the app can go without giving investment advice.

Every design uses the same example: an index fund plan at *Indexfonds Direct* (a made-up provider),
€250 a month by standing order since 2 February 2025, plus an extra €1,000 on 20 January 2026. That
is €6,750 put in by December 2026. In the prototypes it is worth €7,420 on 1 December 2026; the
example figure in the app is 8% over what was put in up to that day (€7,020). The couple persona
(`couple_renting`) has this plan. The starter persona (`starter_shared`) started €50 a month at
*Flux Beleggen* half a year ago and has not told the app yet, so the app asks.

The prototypes are static pages with the example figures. Open them in a browser:
[A](investing/investing-a.html), [B](investing/investing-b.html), [C](investing/investing-c.html).

## Design A: Portfolio page

A tab *Investments* like a broker's app: worth now, today's change, the return since the start, a
value chart (1M, YTD, 1Y, All), what you own per fund (units, value, result) and the spread over
shares and bonds. The data comes from linking the provider, or from typing in the holdings.

| Desktop | Phone |
|---|---|
| ![Design A on desktop](investing/a-desktop.jpg) | ![Design A on a phone](investing/a-phone.jpg) |

- For: complete and familiar; everything about the investments in one place.
- Against: needs data PSD2 does not give (holdings, unit prices, daily values), so in practice
  someone types in units and the app needs a price feed. It looks backwards at returns and says
  nothing about the month ahead. It repeats the provider's own app, which has the real figures.

## Design B: Recognised from your payments

The monthly deposit to a provider becomes an investment plan on its recurring pattern, the way a
mortgage did. The app asks *Is this an investment plan?*; after *Yes* it adds up what went in
from the bank transactions, and the user can add what it is worth, read in the provider's app,
with the date. The deposits count as money set aside, not as spending. A nudge comes when the
value is more than three months old, and early in January for the value on 1 January (the tax
return asks for it).

| Step | Desktop | Phone |
|---|---|---|
| The question on the pattern | ![Design B asks](investing/b-desktop.jpg) | ![Design B asks, phone](investing/b-phone.jpg) |
| With a value | ![Design B with a value](investing/b-s3-desktop.jpg) | ![Design B with a value, phone](investing/b-s3-phone.jpg) |

- For: works with the data there is; the deposit stays in the outlook and free to spend like any
  other payment, and the money set aside shows up in the picture. The value is one field and a date.
- Against: the value is only as fresh as the last figure the user typed in; no per-fund detail.

## Design C: Investing planner

*Start investing?* Three checks first (a buffer for setbacks, no expensive debt, money left each
month), then sliders for an amount per month and a number of years, with what it could grow to at
−2%, 4% and 7% a year, the Dutch risk line and a button *Transfer €250 every month*.

| Desktop | Phone |
|---|---|
| ![Design C on desktop](investing/c-desktop.jpg) | ![Design C on a phone](investing/c-phone.jpg) |

- For: the checks are useful and fit the app's data (buffer, debts, what is left).
- Against: projections plus a button to start investing come close to a personal recommendation
  on a financial instrument, which is investment advice under MiFID II and the Wft and needs a
  licence from the AFM. Scenarios with returns are also promotion of investing, which carries its
  own rules (the risk warning, balanced information). And it is about starting, not about the
  plan someone already has.

## How we chose

Scores from 1 (poor) to 5 (good) on the same criteria as for mortgages, with advice weighing more
here because investing is a regulated service.

| Criterion | Why it matters | A | B | C |
|---|---|:-:|:-:|:-:|
| Fits the core of the app | The app is about the month ahead: free to spend, the outlook and nudges | 2 | 5 | 3 |
| Works with the data there is | PSD2 gives the deposits, not the holdings or the value | 1 | 5 | 4 |
| Clear for 18–30 | Few terms, one thing to do | 3 | 5 | 4 |
| Leads to something to do | The user knows what to do and when | 2 | 4 | 4 |
| Reuses what the app has | Patterns, products, forecast, picture, nudge rules | 2 | 5 | 2 |
| Stays clear of advice | Facts and the user's own figures, no recommendation or promotion | 4 | 5 | 1 |
| Effort | Size of the change | 1 | 4 | 3 |
| **Total** | | **15** | **33** | **21** |

**We kept design B.** The deciding points:

1. It needs nothing the bank does not give. What was put in comes from the transactions, the
   value from the user, with the date, and an example figure for anyone without the provider's
   app at hand.
2. It keeps the month ahead right: the deposit is a payment like any other in the outlook and in
   free to spend, and it does not count as spending in Insights or the picture.
3. It shows numbers and gives no advice: no returns to come, no "invest more", no product names
   from the app. That keeps the app outside the rules for investment advice and promotion.
4. It is the same model as the mortgage: the product sits on its recurring pattern, with a
   question, a card, a nudge and the example data.

What we took from the others: the value history and the line in *What you have* from A (as what
was put in, since that is what the bank knows), and a plain risk sentence from C.

## What was built

| The question | The plan on its pattern |
|---|---|
| ![Is this an investment plan? in the app](investing/built-ask.jpg) | ![The investment card in the app](investing/built-card.jpg) |

| Filling in the value | What you have, with investments |
|---|---|
| ![The value form](investing/built-form.jpg) | ![The picture with investments](investing/built-picture.jpg) |

- A new top category *Investing* (📈), counted like money between own accounts: not spending, not
  income. *Indexfonds Direct* and *Flux Beleggen* are known providers in the example data.
- A pattern going out in that category, or to a name with *belegg*, *invest*, *indexfonds* or
  *broker* in it, asks *Is this an investment plan?*. *It is not* stops the question (with undo).
- *Yes, keep count* turns it into a plan. The card shows what was put in so far (the deposits from
  the bank on that account to that provider, the plan's own and any extra, minus what came back),
  the value and the day it was read, the difference against what was put in up to that day,
  what was put in since, and earlier values (up to 24).
- *Fill in an example figure* gives 8% over what was put in, on the first of the month.
- A nudge *What is … worth now?* when the value is more than three months old (once for each value),
  and between 1 and 14 January *Note what … was worth on 1 January* (once a year) when that value is missing.
- *Your financial picture*: *What you have* adds *Investments (put in)*, the net deposits up to each
  month end, and counts it in *Everything together*. A fact sentence gives the amount and the
  user's latest value.
- Recurring tags the pattern *investing*.
- Example data: the couple has the Indexfonds Direct plan by standing order (€250 of the €650 a month
  they set aside), the €1,000 extra from savings in January, and example values for 1 January and
  1 December. The starter has €50 a month to Flux Beleggen without a plan, so the question shows.

The value is the user's figure; the app does not fetch prices and does not compute returns ahead.
The card ends with *These are your own numbers, not advice. Investing carries risk: the value can
go down as well as up.*

## Later: the Investments page (December 2026)

Users asked to see how their portfolio is put together and how its value moves, which is design A's
ground. We added that on top of B rather than replacing it:
- The deposits still come from the bank; the user sets the **split** of each deposit over index
  funds once, as their provider's app shows it. Units follow from each deposit at that day's price.
- There is still no link to providers, so the prices come from an **emulated price feed** of a
  made-up fund house, said plainly on the page; the user's own value from the provider stays next to it.
- It only shows the user's own spread (by fund, asset class and region) and the ongoing charges. It
  makes no suggestion about the spread and shows no returns ahead, so it stays clear of advice.
