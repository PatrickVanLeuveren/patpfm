# A nudge opens at what it is about

## How it was

A nudge's button is a link to a screen (see [Nudge actions](../api.md#nudge-actions)). It goes
there by a part of the screen (`#pay/scheduled`) or by the id of what it is about. Before this
change, only Recurring used such an id: `#recurring/<id>` opens that one payment, and a loan, an
insurance or an investment plan opens with it.

The other screens opened at their top. **Adjust your goal**, from a nudge about one goal that
falls behind, opened Goals without saying which goal. **See your mortgage**, from a nudge about the
fixed rate of one loan part, opened Mortgage without saying which part. **Answer under Goals**,
from *Did you buy a home?*, left you to find the question yourself.

## Options

**A. Scroll to it on the screen it is on, and mark it for a moment (chosen).** The button carries
the id of the goal, life event or loan part. The screen gives that card or row the id
`<screen>-<id>`, and the app already scrolls to such an id for the parts of a screen (Pay ›
Scheduled payments). What the button lands on gets a short outline (a tint on a table row) that
fades after two seconds.

**B. A page of its own per goal or loan part** (`#goals/<id>` shows only that goal). This makes a
new page for each kind of thing. You also lose what is around it: the other goals, the totals of
the mortgage, the other parts whose rate ends at another time.

**C. Open the form or details straight away.** *Adjust your goal* would open the goal's edit form,
and *See your mortgage* would open the part's *Details* (`#recurring/<id>`). This is the fastest
way to change something, but it skips the explanation: the nudge is about what changes for the
whole mortgage, and the goal card shows the pace and what it takes. Both forms are one tap away
from where option A lands.

**Choice: A.** It reuses what is there (the same id scheme as the parts of a screen), works for
goals, life events and loan parts alike, and keeps the context. B adds pages without a clear gain;
C hides the reason for the nudge.

Investments needed nothing new. Its nudges about one plan (*Update the value*, *Add the value*)
already open that plan on Recurring, where the value is filled in. *You could start investing*
is about having no plan yet, so it opens the Investments page itself.

## As built

- `EVENT_ACTIONS` in `apps/backend/src/nudges.ts` gives the subject's id as `item`:
  - `goal_checked`: the goal;
  - `home_bought_seen`: the life event;
  - `mortgage_rate_ending`, `mortgage_savings_target`, `mortgage_end_date`: the loan part, which is
    the id of its recurring payment.

  Without a subject, the button opens the screen at its top. Nudges sent earlier without stored
  actions get these too, because their actions are worked out when they are read.
- In the web app:
  - the goal card is `goals-<id>`, the life event and its question `goals-<id>`, and the loan
    part's row `mortgage-<id>`;
  - `main.tsx` scrolls to the element:
    - it waits until the cards above it have stopped moving (at most 1.5 s);
    - it puts something short, such as a row, in the middle with what is around it, and a card at
      the top below the header;
    - if something loads later and pushes it out of view, it brings it back, unless you are
      scrolling yourself.
  - It marks the element with the class `arrived`. With *reduce motion*, the mark does not fade but
    stays for 2.6 seconds.
- The rule editor says where a button goes: "Adjust your goal opens Goals, at the goal or life
  event it is about."

## Screenshots

From the inbox, a little under a second after tapping the button.

| | Desktop | Phone |
|---|---|---|
| *See your mortgage* on *Your fixed rate ends on 1 Mar* | ![](nudge-opens-what-it-is-about/mortgage-desktop.png) | ![](nudge-opens-what-it-is-about/mortgage-mobile.png) |
| *Adjust your goal* on *New laptop is falling behind* | ![](nudge-opens-what-it-is-about/goal-desktop.png) | ![](nudge-opens-what-it-is-about/goal-mobile.png) |
