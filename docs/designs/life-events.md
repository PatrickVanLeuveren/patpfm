# Life events: a way into the mortgage

> Since then, life events are managed under Goals, with a plan for each: see
> [life-events-plan.md](life-events-plan.md). The question below stays, in that place.

A mortgage starts with a life event: buying a home. Most people do not go looking for a *Mortgage*
page in an app; they bought a home, and only then does the mortgage matter. This design adds life
events as a second way into adding the mortgage, next to *Add your mortgage* under Picture.

The bank data does not say that someone bought a home, but it shows signs of it:
- a payment to a notary (in the Netherlands a home always changes hands at a notary, and the buyer
  pays the notary's costs and often the deposit through them);
- a new monthly payment to a lender.

## The three options

### A. Detected only

The app watches the bank data. On a sign, it sends a nudge: *Did you buy a home?*, which leads to
adding the mortgage.

- For: nothing to fill in; it comes at the right moment.
- Against: misses people whose signs the app does not see, such as a notary paid from a partner's
  account, or a lender it does not recognise. A user who wants to start from the event cannot.

### B. Told only

A *Life events* card where the user says what changed (*We bought a home*), with the day. That
leads to adding the mortgage, and the day helps the app find the lender's payment.

- For: in the user's hands; clear.
- Against: the user has to think of it. The app's own knowledge (the notary payment) goes unused.

### C. Both, in one place (chosen)

The *Life events* card on Picture does three things:
- shows the app's question when it sees a sign;
- lets the user say it themselves;
- lists what happened.

A detected sign also sends a nudge once, which leads to the card. Answering *Yes* (or telling it)
goes straight to choosing the lender's payment. There, payments that started from a month before the
home was bought are listed first, next to the ones that look like a mortgage.

- For: works for both kinds of user. The answer is kept, so the app asks once and can use the day.
- Against: one more card on Picture; a model (a `life_event` table) for what is, for now, one kind
  of event.

## Why C

Detecting alone misses the people the app cannot see clearly, and telling alone ignores what the app
already knows. C is not much more work than either, because both lead into the same flow: picking the
payment and *Is this your mortgage?*, which existed already. The table keeps the answer, so a *No*
stops the question for that time.

The model takes more kinds later, each leading somewhere: moving in together (a joint account), a
baby (child benefit and childcare), a new job (the income pattern). Only buying a home is built now,
because it is the one that leads to a product the app already has.

## How it works

- **Signs** in the last 120 days, only while there is no mortgage:
  - a payment of at least €500 whose counterparty, merchant or description names a notary
    (*notaris*, *notariaat*, *notariële*, *notary*);
  - a monthly payment going out that looks like a mortgage (the mortgage category, or *hypotheek* or
    *mortgage* in the name), whose first transaction is in that window.
- **Asked once**, on the earliest sign: a `life_event` row (`source` detected, `state` asked, with
  the sign as a sentence) and the nudge *Did you buy a home?* (event `home_bought_seen`). No new
  question while there is a bought home, told or asked, from 120 days before that sign.
- **Answered** under Picture:
  - *Yes, add my mortgage* confirms it and opens the Mortgage page to pick the payment.
  - *No* dismisses it, and the app stops asking about that sign.
- **Told**: *We bought a home* with the day. It is confirmed, and leads to the same place.
- **Adding the mortgage** uses the confirmed day. `GET /api/products/start?kind=mortgage` returns
  `homeBought`. Monthly payments that started from a month before it count as likely, and the page
  says when the home was bought.

## As built

| Question on Picture | The nudge | After *Yes* (phone) |
|---|---|---|
| ![The question](life-events/built-ask.png) | ![The nudge](life-events/built-nudge.png) | ![Done](life-events/built-done-phone.png) |
