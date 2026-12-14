# Life events: plan for what is coming

Big moments change your money: moving in together, buying a home, getting married, a baby on the way.
They are known months ahead, which is when planning helps: saving for what it costs, and arranging
what comes with it (a cohabitation agreement, a term life insurance with a mortgage, the baby on the
health insurance).

The first version of life events ([life-events.md](life-events.md)) only knew a bought home, mostly
from a payment to a notary, as a way into adding the mortgage. The owner meant something else: life
events the user manages, under Goals, to plan for financially. This design does that; the question
after a notary payment stays, in the same place.

## The three options

### A. A life event is a kind of goal

A goal gets a kind (*Buying a home*) and a date. The app suggests an amount for it.

- For: nothing new to learn; it is a goal.
- Against: an event is more than one amount. Buying a home means saving for the costs of buying and
  for moving, and arranging advice and insurance. One goal cannot hold that.

### B. Life events with a plan, under Goals (chosen)

A list of life events under Goals, each planned or past, with a plan:
- **Save for**: the usual costs, each with an example amount and why. One click makes it a goal,
  linked to the event and ready by its day.
- **Arrange**: what to sort out, ticked off, with a link where the app does it (the mortgage).

- For: the plan says what an event means for your money, and the saving runs on the goals that
  already exist (pace, milestones, pay yourself first). The user decides what to save for and how much.
- Against: the plans are fixed texts and example amounts, general for the Netherlands.

### C. A life plan over the years

A timeline of all events, with their costs and how they change income and spending each month, and
the outlook following it (a baby: childcare and child benefit; a home: the mortgage instead of rent).

- For: the whole picture, years ahead.
- Against: much to fill in before it says anything, and every figure is a guess. It is a large step
  to take at once.

## Why B, and then towards C

B gives every event a useful plan straight away and builds on goals. C is where it goes, in steps,
each shipped on its own:
1. **Life events with a plan under Goals** (this step).
2. **The monthly changes in the outlook**: from the day of the event, what changes each month (the
   childcare, the child benefit, the shared rent) is counted in the outlook. Built as the year ahead
   on Outlook: [life-events-year-ahead.md](life-events-year-ahead.md).
3. **Buying a home**: an indication of what you can borrow and the monthly costs, the own money
   needed, and the term life insurance to cover the mortgage; after buying, the mortgage and that
   insurance added in the app. The first half is built: [home-purchase.md](home-purchase.md).

## How it works

- `life_event` takes four kinds, `living_together`, `home_bought`, `wedding` and `baby`, on a day five
  years back at most or up to ten years ahead. A day in the future is planned (*Buying a home*); a
  past one happened (*Bought a home*).
- The plans are in `apps/backend/src/lifeplans.ts`.
  - *Save for* has a key, a name, an example amount, a category and why.
  - *Arrange* has a key, a text and sometimes a screen.
- **Save for it** makes a goal with `life_event_id` and `plan_key`, ready by the day of the event (or
  in a year when that is less than a month away or past). The plan shows the goal while it is there;
  removing the event keeps the goal.
- Ticked points are in `life_event.done`.
- The question *Did you buy a home?* after a notary payment or a new lender works as before; its nudge
  now opens Goals.

## As built

| Adding one | A planned home with its plan | On a phone |
|---|---|---|
| ![Adding](life-events-plan/adding.png) | ![The plan](life-events-plan/plan-desktop.png) | ![Phone](life-events-plan/plan-phone.png) |
