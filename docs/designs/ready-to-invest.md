# Ready to invest: a nudge when there is money to spare

Investing starts with money left over: savings you will not need for years. Most people do not go
looking for an *Investments* page; they have savings that keep growing, and only then does investing
matter. This design adds a nudge for that moment, next to *Add your investments* under Picture,
which is for people who already invest.

The usual order, as personal finance guides give it:
1. a buffer for setbacks, often three to six months of spending;
2. expensive debt paid off (a personal loan or revolving credit costs more than investing brings in);
3. money for plans in the next few years kept in savings (the goals);
4. what is left can be invested for the long run.

The app knows each of these from the bank data: the savings balance, the goals, spending per month
and the loans.

## The three options

### A. A measure

Build it as a measure, like *Free to spend*: a calculation of blocks (savings, goals, spending,
loans), with a rule on its outcome and a widget.

- For: the parts can be changed per user in the calculation editor; it shows in Reporting.
- Against: needs new blocks (the expensive loans, a balance per account type) and a measure for one
  question. The steps of the calculation are harder to explain to the user than one sum.

### B. A check with fixed rules, and the sum where you start (chosen)

A step in the daily refresh works out the room: savings minus goals minus three months of spending.
When it is at least €1,000, more comes in than goes out, there is no expensive loan, there are three
months of data and no investment plan yet, it sends a nudge, at most once every half year. The nudge
opens *Investments*, which, before there is a plan, shows the same sum in a *Room to invest* card,
with why it is not time yet when it is not, and how to start.

- For: one sum that fits on a card; the user sees exactly what the app counted. The nudge and the
  card use the same figures.
- Against: the rules are fixed in code (three months, €1,000).

### C. Only a card

Show the *Room to invest* card on the Investments page, without a nudge.

- For: never pushes anyone towards investing.
- Against: nobody sees it. *Investments* is only in the menu once there is a plan, so the card is on
  a page people without a plan do not open. It is not the nudge that was asked for.

## Why B

The nudge was the request, which rules out C. A and B come to the same sum, but B shows it as one sum
the user can check line by line, and needs nothing new in the calculation engine. The fixed numbers
are the common guidance; when someone wants them changed per user, the step can move into a measure
later without changing the card.

The app only does the sums. It does not say what to invest in or whether to: the card and the nudge
say so, and that the value of an investment can go down.

## How it works

- **The room** (`GET /api/investments/room`):
  - savings: the balances of the savings accounts;
  - goals: what is put aside for active goals;
  - the buffer: three times the average spending a month over the last six full months (transfers
    between own accounts not counted);
  - room = savings − goals − buffer.
- **Not yet**, with the reason shown on the card:
  - `history`: fewer than three months of bank data;
  - `debt`: a personal loan, revolving credit or other expensive loan is running (study debt, an
    energy-saving loan and a family loan are cheap, so they do not count);
  - `room`: less than €1,000 left;
  - `kept`: on average more went out than came in.
- **The nudge** *You could start investing 📈* (event `ready_to_invest`, action *See what it takes*
  to Investments) comes when there are no reasons and no investment plan. Once every half year at
  most: it is kept apart per half year (January to June, July to December).
- **The card** shows on the Investments page while there is no plan, above *Add your investments*.

## As built

The example household *Single, renting, saving well* (`single_saver`) has room to invest and gets the
nudge when it is loaded.


| There is room | Not yet: expensive debt | Not yet (phone) |
|---|---|---|
| ![Ready](ready-to-invest/ready-desktop.png) | ![Debt](ready-to-invest/debt-desktop.png) | ![Not yet](ready-to-invest/not-yet-mobile.png) |
