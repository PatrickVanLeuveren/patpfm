# Using calculations in screens

How a calculation – a system one that everybody shares, or one a user built – ends up on a screen
of the web app and the iPhone app.

The principle: **a screen never computes a financial number itself.** It shows the result of a
calculation, fetched from the backend. That is what keeps the two apps identical, and it means a
calculation built once can be shown anywhere.

## 1. The three ways a calculation reaches a screen

| Way | Who decides | Example |
|---|---|---|
| **Built into a screen** | The product (developers) | The Free to spend number on Home is `sys.free_to_spend`; *Fixed costs per month* on the Recurring screen is `sys.fixed_costs_per_month` |
| **Placed in a slot by an administrator** | Administrator, for everyone or a segment | "Buffer in months" added to everyone's Home; "Spent vs. usual" shown on every category page |
| **Placed in a slot by the user** | The user, for themselves | Pinning *Car costs per month* to Home, or adding it as an iPhone widget |

All three use the same mechanism underneath; they differ only in who owns the placement.

## 2. Slots and placements

A **slot** is a named place on a screen that can hold calculations. A **placement** puts one
calculation in one slot, with how it should look and which values it gets.

| Slot | Screen | Holds | Context it provides |
|---|---|---|---|
| `home.headline` | Home | 1–2 large tiles | – |
| `home.tiles` | Home | any number of tiles | – |
| `insights.summary` | Insights, top | 1–3 tiles | selected period, selected accounts |
| `insights.category` | Insights, a category page | 1–3 tiles | the category being viewed, selected period |
| `insights.merchant` | Merchant page | 1–3 tiles | the merchant being viewed |
| `outlook.summary` | Outlook, top | 1–3 tiles | – |
| `recurring.summary` | Recurring, top | 1–2 tiles | payments or income |
| `account.detail` | Account page | 1–3 tiles | the account being viewed |
| `transaction.detail` | Transaction page | 1–2 lines | the transaction's merchant and category |
| `widget.small` / `widget.medium` / `widget.lockscreen` | iPhone widgets | 1 / up to 3 / 1 | – |

A placement has:

| Setting | Meaning |
|---|---|
| Calculation | Which one, by reference; it follows the active version |
| Show as | number · number with change · trend · breakdown · progress · yes/no badge |
| Size | small or wide |
| Parameter values | Fixed (e.g. *months = 12*), or **taken from the screen's context** (see section 3) |
| Label | Optional override of the calculation's name |
| Where | Web, iPhone, or both (default both) |
| Order | Position within the slot |
| Owner | System (administrator, with optional audience) or the user |

What the user sees in a slot is the system placements followed by their own; the user can
reorder them and hide system placements they do not want (headline numbers that the product
depends on, such as Free to spend, can be marked as not hideable).

![Web Home while customising](mockups/home.png)

## 3. Context: one calculation, many screens

A slot on a detail screen provides **context**: the category, merchant, account or period the
user is looking at. A placement can bind a calculation's parameters to that context.

Example: the system calculation *Spent vs. usual (category, period)* is placed once, in
`insights.category`, with `category = context.category` and `period = context.period`. It then
appears on every category page, at every level of the tree, each time for that category. The same
works for *Spent at this merchant this year* on the merchant page and the transaction page.

| Parameter binding | Result |
|---|---|
| Fixed value | Same number wherever it is shown – suitable for Home and widgets |
| Context value | Follows what the user is looking at – suitable for detail screens |
| Left to the user | A control on the tile itself (period switch, a stepper), remembered per placement |

A calculation is only offered for a slot when its required parameters can be filled from that
slot's context or have defaults, and when its result type has a matching presentation.

## 4. Presentations

Both apps implement the same small set of presentations, so any calculation renders on both.

| Presentation | Needs a result of type | Shows |
|---|---|---|
| Number | amount, number, percentage, date | The value, formatted for the user's language and currency |
| Number with change | same, with history tracking or a comparison column | Value plus ▲▼ change; colour from the calculation's "higher is better / worse" setting |
| Trend | series, or any tracked calculation | Line or bars over time |
| Breakdown | table | Rows with bars, top N and "other" |
| Progress | amount or percentage with a target parameter | Bar towards the target |
| Yes/no badge | yes/no | A status chip with the label for each outcome |
| Line | any single value | One line of text with the value, for lists and the transaction page |

Formatting, colour and the "no value" state (shown as "–" with a reason) come from the
calculation's display settings, so a tile looks the same wherever it is placed. Tapping any tile
opens the calculation's detail screen: build-up, breakdown, history and settings.

## 5. Where this is visible in the mock-ups

| Screen | Calculations shown |
|---|---|
| Web Home ([mock-up](mockups/home.png)) | `home.headline` and `home.tiles` with system and own calculations; adding and configuring a tile |
| iPhone Home ([mock-up](mockups/iphone-1.png)) | Free to spend headline; *My calculations* tiles |
| iPhone lock screen ([mock-up](mockups/iphone-2.png)) | Free to spend widget; *Savings rate* widget |
| iPhone Recurring ([mock-up](mockups/iphone-3.png)) | *Fixed costs per month* in `recurring.summary` |
| iPhone Insights ([mock-up](mockups/iphone-2.png)) | "vs. your usual month" and the change chips per category |
| iPhone transaction ([mock-up](mockups/iphone-3.png)) | "At this merchant: this month / average per month" in `transaction.detail` |
| iPhone calculation ([mock-up](mockups/iphone-4.png)) | Detail screen with settings and *Show on Home* |

## 6. How a user does it

**Web app**

1. On any screen with slots, choose *Customise*. The slots are outlined.
2. *Add a calculation* lists what fits the slot – own calculations and templates – with search.
3. Select a tile to set presentation, size and parameter values, and whether it also appears on
   the iPhone and as a widget. Drag to reorder; remove with the tile menu.
4. Alternatively, from a calculation's own page: *Show on…* and pick the slot.

**iPhone app**

1. On a calculation's detail screen: *Show on Home* (and *Add as widget*).
2. On Home: press and hold a tile to reorder, resize or remove; *Edit Home* to add from the list.
3. iPhone widgets are added through the normal iOS widget gallery; the widget's settings let the
   user pick which calculation it shows.

Placements are stored on the server, so a change made on the web appears on the iPhone and the
other way round.

**Administrator (web)**

In the admin section, *Screens* shows each slot with its system placements. An administrator can
add a system calculation to a slot for everyone or a segment, set its order, mark it as not
hideable, and preview the result as a sample user.

## 7. How it works technically

```mermaid
flowchart LR
    subgraph clients [Web app · iPhone app]
        S[Screen] --> R[Tile renderer<br/>one per presentation]
    end
    S -->|GET /screens/home| API
    subgraph backend [Backend]
        API[Screen endpoint] --> PL[(Placements<br/>system + user)]
        API --> CR[(Calculation results<br/>cache)]
        API --> CE[Calculation engine<br/>for context-bound parameters]
    end
    API -->|layout + typed values + display hints| S
    EV[New transaction] --> CE2[Refresh eager calculations] --> CR
    CE2 -->|data version changed| PUSH[Silent push / refetch] --> S
```

- **One call per screen.** `GET /screens/{screen}?context…` returns the slots, their placements
  in order, and for each placement the result: a typed value, display hints, and the data version.
  The apps do not call calculations one by one.
- **Typed values, not formatted text.** The backend returns for example
  `{type: "money", amount: 50240, currency: "EUR"}` with hints (decimals, direction, label).
  Each app formats it natively. A shared set of example payloads in `packages/api-contract` is
  rendered in both apps' tests, so the presentations stay equal.
- **Fast.** Any placed calculation becomes *eager*: its result is refreshed as transactions arrive
  and is served from the cache. Context-bound placements (a category page) are computed on request
  from the rollups and cached briefly per context.
- **Fresh.** Responses carry the user's data version. The web app refetches when it changes; the
  iPhone app refetches on foreground and on a silent push, and reloads its widgets.
- **Offline.** The iPhone app keeps the last response per screen and shows it with its timestamp.
  Widgets render from the same stored values.
- **Fallback.** If a calculation cannot be evaluated, the tile shows "–" with a reason; one failing
  tile never blocks a screen.
- **Adding a new presentation** is a change in both apps. Adding a new calculation to a screen is
  configuration only – no app release.

## 8. Rules of thumb

| Do | Avoid |
|---|---|
| Use a system calculation for any number that should mean the same for everyone | Re-deriving a number in app code |
| Bind to context on detail screens | Creating one calculation per category |
| Keep Home to a handful of tiles | Putting ledger-scanning calculations (text filters) in widgets |
| Give calculations clear names and display settings once | Overriding labels and formats per placement |
