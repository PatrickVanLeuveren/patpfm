# How much a user sees: groups, layouts and making it personal

Not everyone wants the same from a money app. One person wants a single answer ("can I spend
this?"), another wants every figure with how it is worked out. The app therefore puts every user in
one of four **groups**, and each group has a **layout**: the pages in the menu and the elements on
each page, in order. An administrator arranges those layouts on the admin page **Layouts**, makes
new ones, gives one to a group, or gives one to a single user.

This document says who the groups are, what interaction each of them needs, how that became
screens, and how far it can be made personal.

## The four groups

| | Just the basics | Staying on track | Planning ahead | Everything |
|---|---|---|---|---|
| Key | `essentials` | `guided` | `planner` | `expert` |
| Wants | One answer: can I spend this? | A grip, without making it a hobby | To look months ahead | To see and check everything |
| Opens the app | For a moment, a few times a week | Weekly, and when a nudge comes | For a decision: a purchase, a house, a baby | Often, and stays |
| Reads | One figure and a list | A figure, a chart, a list | Charts over time, scenarios | Tables, breakdowns, own calculations |
| Gets in the way | Explanations, charts, settings | Tables, things to configure | Being told without the reasoning | Anything hidden or rounded |
| Trusts the app when | The figure is right every time | It points out what needs attention | It shows what a choice does | It shows where a figure comes from |

The groups go from less to more: each shows at least what the one before it shows
(`apps/backend/test/experience.test.ts` checks that).

## What each group needs from the interaction

**Just the basics.** One figure first and large: free to spend, with what it means per day. Under
it what is coming up and the accounts. Nothing to set up, nothing to open to understand the figure;
*How we got there* is a link, not an open breakdown. A short menu: Home, Pay, Transactions, Nudges.
The app speaks first (nudges at the top) so the user does not have to look for problems. Decisions
are offered as one button on a nudge, not as a screen to study.

**Staying on track.** The same figure, now with how it is made up, because this user wants to
understand it once. Added: where the money went (Insights), budgets, goals, and what recurs. The
widgets at the top of a screen show what needs attention this month. Outlook is not in the menu but
opens from *Coming up* on Home, with the essentials of it: the line, *Can I afford this?* and the
one step to turn a dip around. Forms stay short: a goal is a name, an amount and a date.

**Planning ahead.** Everything about time: Outlook in the menu with the year ahead, the balance
trend and what comes back every year; Picture with the whole financial situation; life events with
their plans; savings pots and challenges on Goals; Mortgage and Investments when there is one. The
interaction is "what if": an amount on a day, a plan with amounts of your own, a scenario against
the usual month. Left out is only what is about the machinery: pinned calculations, and what the
app could not place.

**Everything.** Every page and every element, in full: each breakdown open, why free to spend
moved, pinned calculations and own widgets, coverage. Density over calm; nothing is rounded away
or tucked behind a link. This is the app as it was before there were groups.

| Page | Just the basics | Staying on track | Planning ahead | Everything |
|---|---|---|---|---|
| Menu | Home, Pay, Transactions, Nudges | + Insights, Recurring, Goals | + Outlook, Picture, Mortgage, Investments | the same |
| Home | Nudges, free to spend (simple, the whole row), coming up, accounts (simple), spending | + widgets, free to spend in full, income that varies, money you may be missing, shared | + accounts in full | + coverage, pinned calculations |
| Insights | Where the money went | + widgets, budgets, review | + trips | + pinned calculations |
| Outlook | Key figures, the line, the list | + Can I afford this?, one step to turn it around | + widgets, trend, year ahead, other accounts, seasonal | + pinned calculations |
| Pay | The form, asked of you, scheduled, payees, sent lately | + owed to you | the same | the same |
| Picture | Key figures, what you have, what stands out | + in and out, where it goes, your goals | + own and owe, add a product, the difference | the same |
| Recurring | Subscriptions, announced, income, payments | + insurances, loans, "not sure", planned one-offs | + not used | the same |
| Goals | The goals | + payday and yearly bills, challenges | + widgets, life events, savings pots | the same |

A layout arranges and hides; it does not close anything. A page that is not in the menu still
opens from a link (a nudge, a card on Home), then with the elements the layout gives it. What a
user may read is decided elsewhere and is the same for every group.

![How much you see, under Preferences](app/experience-preferences.png)

## A group per user

Every user has a group (`app_user.experience`), and it says who chose it (`experience_by`):

- **The app** chooses for a new user, and once for everyone who was there before groups existed,
  from what the user has (`suggestExperience` in `apps/backend/src/experience.ts`):

  | The user has | Group |
  |---|---|
  | an investment plan, widgets of their own, or five or more accounts | Everything |
  | a mortgage, a life event, two or more goals, or a goal and a budget | Planning ahead |
  | a goal, a budget, or two or more accounts | Staying on track |
  | none of these | Just the basics |

- **The user** changes it under Preferences, *How much you see*: four choices with a line each,
  or with the list at the top of every screen (`ExperienceSwitch`; on a phone the four bars alone).
  Nothing is lost by choosing less; the app only shows less.
- **An administrator** changes it on **Layouts**, under *Users*. That list also shows what the app
  sees for each user and, when it would now choose differently, offers to use that.

## The admin page Layouts

For administrators (`#layouts`):

- **User groups**: the four groups with who they are for, how many users each has, and the layout
  each gets.
- **Layouts**: the four that come with the app and the ones you made. Choose one to open it:
  - *Menu*: tick the pages and put them in order.
  - A tab per page with elements (Home, Pay, Insights, Outlook, Picture, Recurring, Goals): tick the elements,
    put them in order with the arrows or by dragging, choose half a row or a whole one, and for
    free to spend and accounts *in full* or *simple*. Next to the list the page is drawn as boxes,
    as a user of this layout gets it.
  - **Try it on my screens** shows your own screens in the layout, in this browser tab only,
    until you press *Stop*. Nothing is saved by trying.
  - **Make a copy** starts a new layout from this one. The four that come with the app cannot be
    changed; copy one to change it.
- **Users**: the group of each user, and the layout they get: the one of their group or one of
  their own.

![The admin page Layouts](app/experience-layouts.png)

![Trying a layout on your own screens](app/experience-try.png)

A new layout does nothing until it is given to a group or a user. A saved change is there for its
users from their next screen.

On Pay the form to pay or transfer is the page itself and always there. The cards next to it
(asked of you, owed to you, scheduled, payees) are ticked and ordered; *Sent lately* stays under
them. These have a place of their own, so there is no width to choose (`fixed` in `PAGES`).

Mortgage, Investments, Transactions and Nudges are in or out of the menu as a whole; their
elements cannot be arranged yet (see *What is next*).

## Making it personal

What a user sees is decided in layers, the narrowest that applies wins:

1. **The group's layout that comes with the app.** Nothing to keep up.
2. **Your layout for a group.** Copy, change, choose it for the group under *User groups*.
3. **A layout for one person.** Under *Users*, *Make one for … alone*: a copy of their group's
   layout that only they get (`app_user.layout_id`). Open it under *Layouts* and arrange it for
   that person: the mortgage at the top for one, no budgets for another.
4. **What the user has.** Inside any layout an element shows only when there is something to
   show: no mortgage, no Mortgage page; nothing missed, no card about it; no irregular income, no
   card about a careful month. Two users with the same layout still see different screens.
5. **The user's own choice.** A user who chooses a group themselves gets the screens of that
   group; a layout made for them alone makes way for it.

Layers 1 to 3 and 5 are settings; layer 4 is the data. To arrange the app for one person today:
look at *What the app sees* for them, make a layout for them alone, try it on your own screens,
save.

### What is next

Doing layer 3 by hand does not scale past a few people. These are the steps towards the app doing
it, in the order they build on each other. None of them is built yet.

- **Rules instead of hands.** A layout gets a condition ("has a mortgage and no investments",
  "income varies") and the app gives it to every user it holds for. The signals are the ones
  `suggestExperience` already reads; the conditions could be calculations, as nudge rules use.
- **Moving with the user.** Today the app chooses a group once. It could offer the next group when
  the user grows into it (a second goal, a first investment): as a nudge the user accepts, never
  by changing the screens under them.
- **Following use.** Keep which elements a user opens and which they scroll past, and put what
  they use at the top. This needs a decision on what is recorded and for how long, and the user's
  consent.
- **The user's own hands.** Hide or move an element from the screen itself ("not for me"), kept
  on top of the layout.
- **More to arrange.** Elements for Mortgage, Investments, Transactions and Nudges,
  and a simple variant for more elements.

## How it is built

- `packages/api-contract/src/experience.ts`: the groups, a layout, and the routes.
- `apps/backend/src/experience.ts`: `PAGES` (the pages and their elements), `GROUPS`, `BUILT_IN`
  (the four layouts), the suggestion, which layout a user gets (`experienceOf`) and the admin
  side. `apps/backend/src/routes/experience.ts`: the routes; the ones under `/api/admin` are for
  administrators only, whoever the admin side is shown to.
- Tables: `page_layout` (a layout as JSON), `experience_layout` (the layout of a group; no row:
  the one that comes with the app), and `experience`, `experience_by`, `layout_id` on `app_user`.
- `GET /api/me` carries `experience: { type, personal, layout }`. `apps/web/src/app.tsx` builds
  the menu from `layout.nav`; `apps/web/src/layout.tsx` has `<Arranged page="home" parts={{…}} />`,
  which draws the elements of a page in the layout's order. `apps/web/src/layouts.tsx` is the
  admin page.

**Adding an element to a page**: add it to `PAGES` in the backend (id, name, what it is, its
width), add it under the same id to the `parts` of that page's `<Arranged>`, and add it to the
layouts in `BUILT_IN` that should show it (`all(page)` picks it up by itself). A layout an
administrator made does not show a new element until they tick it.

**Making a page arrangeable**: give it elements in `PAGES` and wrap what it draws in `<Arranged>`.
