# Calculations: how they are stored, combined, executed and made available

This page describes calculations as they are built today. The design the system grows towards
(compiling to SQL, caching every result with dependency tracking) is in
[technical-spec.md](technical-spec.md) §5 and [architecture.md](architecture.md) §4.6; where the
two differ, this page says so under [What is designed but not built](#what-is-designed-but-not-built).

Related: [api.md](api.md) (section Calculations) for the requests,
[calculations-in-screens.md](calculations-in-screens.md) for tiles and placements,
[openapi.yaml](openapi.yaml) for every path, [database.md](database.md) §6 for the tables.

## The short version

- A calculation is a **graph of blocks**: data blocks read the user's numbers, math and logic
  blocks combine them, and one block is the result. It is stored as JSON, one immutable row per
  saved version.
- Calculations are **combined** by connecting blocks, and by using a whole calculation as a
  block in another one. Nudge rules, suggestions, tiles and widgets refer to a calculation by id.
- A calculation is **executed by an interpreter in the backend**, each time its value is needed,
  on the data of the user who asks. There is no compiled form.
- **Only free to spend is stored** as a result, with a history of its changes. Every other
  calculation is worked out on demand and its value is returned, not kept.

```mermaid
flowchart LR
  editor[Editor in the web app] -- graph as JSON --> save[Save: validate, evaluate once]
  save --> ver[(calculation_version<br/>immutable, one per save)]
  ver --> eng[Interpreter<br/>calc.ts]
  data[(Transactions, rollups,<br/>forecast, goals, preferences)] -- calcdata.ts --> eng
  eng --> list[Calculations page]
  eng --> tiles[Tiles and widgets]
  eng --> rules[Nudge rules and suggestions]
  eng -- free to spend only --> res[(calculation_result<br/>calculation_history)]
  res --> home[Home, explain page, reporting]
```

## 1. What a calculation is

The types are in `apps/backend/src/calc.ts`.

| Part | Meaning |
|---|---|
| `nodes` | The blocks. Each has an `id`, a `type` from the catalog, `params` (its settings, such as a period or a category) and a position for the editor |
| `edges` | The connections: `from` a block, `to` a block, into the input named `port` |
| `output` | The block whose value is the result |
| `outputs` | Optional, at most 12: blocks whose values are also offered under a name (lower case, digits and `_`) |

A value has a type and a value: `money` (in cents), `number`, `percentage` or `boolean`. `null`
as value means "no value", for example after dividing by zero.

**The catalog** (`CATALOG` in `calc.ts`) lists every block type with its group, label, inputs and
parameters. There are 72 block types in eight groups: Your money (14), Your goals (13), What is
coming (12), Your habits (11), Math (11), Logic (7), Numbers (3) and Calculations (1, the block
that uses another calculation). The editor gets the catalog, with the option lists for the
parameters, from `GET /api/calculations/catalog`.

Two kinds of block exist:

- **Data blocks** (`source: true`) have no inputs. They read the user's data: spending in a
  period, a balance, expected payments, the savings rate, a goal's progress, a preference.
- **Combining blocks** take inputs and compute. Math: add, subtract, multiply, divide,
  percentage change, percentage of, minimum, maximum, absolute value, fallback for "no value",
  round. Logic: compare, between, has a value, and, or, not, if-then-else.

Every block in the palette explains itself when you point at it: what it gives (`hint`) and, for
everything that is not plain arithmetic or logic, how it is worked out (`how`, in `CATALOG` in
`apps/backend/src/calc.ts`). A test in `test/core.test.ts` makes sure a new block comes with its
explanation.

*Average balance* and *Balance trend per month* take the accounts (those in free to spend, the
default, or all of them, so savings count too); the trend also takes how far back it looks: 3 (the
default), 6 or 12 months. *Fixed costs per month*, *Regular income per month*, *Expected payments*
and *Expected income* take categories, matched with everything below them. Unset, every block gives
what it gave before, so free to spend does not change.

*Usual spending per day* (`day_to_day`) takes three settings: over how many full months (3, 6 or
12), worked out as a typical month (the median of the months' daily averages, so one expensive month
does not count heavily) or as the average over all the days, and which spending: day-to-day
spending without fixed costs, fixed costs only, all spending, essentials or everything but
essentials. Fixed costs are the payments that belong to a recurring pattern, and the payments in the
categories of fixed costs (housing, phone, health insurance, childcare, car insurance and road tax, subscriptions, loans and taxes) or to a merchant marked as a subscription,
also before they are a pattern: a fixed cost is a pattern after two monthly payments (other payments
after three), so without this the rent of someone with one month of bank data, or a rent paid on a
different day each month, would count as everyday spending. Transfers between own accounts never count, and
only the accounts in free to spend. Without settings (as in older calculations) it is six months,
the median and day-to-day spending: the number free to spend uses.

## 2. How it is stored

| Table | What it holds |
|---|---|
| `calculation` | One row per calculation: owner (`owner_user_id`, empty for a calculation that comes with the app), name, description, folder, status, and `active_version` |
| `calculation_version` | One row per save, never changed afterwards: the `graph` as JSON, the `output_type` of the result, and in `display.fields` the named outputs with their types |
| `calculation_dependency` | Per version, which other calculations it uses (`kind = 'calculation'`). Used to show "used by" and to refuse removing a calculation that is still used |
| `nudge_rule_calculation` | Which calculations a nudge rule's condition looks at |
| `screen_placement` | A calculation shown as a tile in a slot of a screen |
| `custom_widget` | A widget made from a calculation: the picture, which output fills which part, and an optional yes/no output that decides whether it shows |

Saving (`POST` or `PUT /api/calculations`) does this in one transaction:

1. The graph is checked for structure (`validateGraph`): known block types, every input connected
   exactly once, a result chosen, valid names for outputs, 200 blocks at most.
2. It is checked that the calculation would not use itself through other calculations
   (`wouldCycle`).
3. It is evaluated once on the user's data. A graph with a problem is refused, with the message
   of the block that has it. The type of the result and of each named output is taken from this run.
4. A new `calculation_version` row is written and `active_version` moves to it. Earlier versions
   stay.

Calculations that come with the app, such as free to spend (`ref = 'sys.free_to_spend'`), have no
owner and cannot be changed or removed. Removing a calculation of your own archives it; it is
refused (409) while another calculation or a nudge rule still uses it.

Three columns of `calculation_version` belong to the design and carry fixed values today:
`compiled_sql` is empty, and `data_source` and `time_dependent` are not read.

## 3. How calculations are combined

- **Within a calculation**: an edge carries the value of one block into a named input of
  another. A block's value can go to any number of other blocks.
- **Across calculations**: the block *Another calculation* takes a calculation's result, or one
  of its named outputs, as its value. The other calculation is evaluated at that moment, at its
  active version, so a change to it is picked up everywhere at once. Nesting is limited to 8
  deep, and a calculation that would reach itself is refused when saving and again when running.
- **In a nudge rule**: the condition of a rule is itself stored as a small graph
  (`conditionGraph` in `nudges.ts`): per check a *calculation* block, a *compare* block against a
  number or another calculation, and the checks joined with "all" or "any". It runs on the same
  interpreter.
- **In a suggestion** (measure): each suggestion owns a calculation in the folder *Measures* and
  a rule on it; the suggestion shows while the rule's condition holds.
- **On a screen**: a tile (`screen_placement`) or a widget (`custom_widget`) names the
  calculation and which outputs it draws.

## 4. How a calculation is executed

`evaluateGraph(graph, source)` in `calc.ts` is the interpreter. It is the same for free to spend
and for what a user builds.

1. It starts from every block and first works out the blocks its inputs come from, so each block
   is computed once and the order follows the connections. A circle is reported on the blocks
   in it.
2. A combining block is computed from its inputs by `combine`. Types are checked here: adding an
   amount to a percentage is an error on that block.
3. A data block is handed to the *source resolver*. `dataResolver(c, userId, today)` in
   `calcdata.ts` is the real one: per block type it runs a query for that user. Spending and
   income come from the daily rollup `spend_daily`, balances from `account`, what is coming from
   `forecast_item`, and so on. Periods such as "this financial month" are turned into dates here.
4. A problem never stops the run. The block gets an error text instead of a value, and blocks
   that depend on it say which input to fix. The editor shows these on the blocks.
5. A value can be *no value* (`null`). Then it carries `why`, a sentence for the user: a data
   block that has too little bank data says so (*Only 1 of 3 months of bank data*), a division
   by zero says that. A block that gets no value from an input passes the reason on.
6. When the graph has a **guard** (`graph.guard`: at least N full months of bank data, a regular
   income), the resolver reads it as an internal block `guard`. When it is not met, the blocks
   keep their values, but the result and the named outputs get no value with the reason (or the
   designer's sentence), or are taken from another calculation through the resolver's
   `calculation` block. The outcome then also holds `guard`: met or not, and why.

To work something out another way inside one graph while the history is short, the block
*Months of bank data* (`bank_data_months`) gives the same count as the guard, as a number: wired
through *Compare* into the *If* of *If … then … else*, it picks one of two ways. The engine has no
blocks with two outgoing branches: every block is a value, and a choice is a value picked, like
FEEL's `if … then … else`.

The outcome holds the result, the value or error of every block, the named outputs and, when there
is one, the guard. Why blocks give no value rather than a guess, and the options weighed, is in
[designs/calculation-guard.md](designs/calculation-guard.md).

A run happens inside the database transaction of the request, for the signed-in user, against
the data as it is at that moment.

## 5. When it runs, and where the result goes

| Occasion | What runs | Is the value kept? |
|---|---|---|
| A user is brought up to date (`recompute` in `recompute.ts`): a transaction came in, a day passed, a setting changed | Free to spend | **Yes**: the latest value in `calculation_result`, and a row in `calculation_history` with the cause whenever it changed |
| The same moment, after free to spend | The conditions of nudge rules that are due, and through them their calculations | No. The rule keeps its last outcome in `nudge_rule_user_state`, and a nudge is written when it fires |
| The Calculations page opens (`GET /api/calculations`) | Every calculation the user can see | No |
| One calculation opens, or the editor previews (`GET /api/calculations/:id`, `POST /api/calculations/preview`) | That graph, with the value of every block | No |
| A screen asks for its tiles or widgets (`GET /api/placements`, `GET /api/widgets`, `GET /api/custom-widgets`) | The calculations placed there | No |
| A rule is tried in the rule form (`POST /api/nudge-rules/test`) | The rule's condition | No |

So the stored result exists for free to spend only. Home, the page that explains free to spend,
the Care scores and the nudge placeholders `{{free_to_spend}}` and `{{per_day}}` read it from
`calculation_result`; *Why your free-to-spend moved* and Reporting read `calculation_history`.
The run log (`recompute_run`) records the value before and after each recompute.

## 6. Where a value is made available

| Path | Gives |
|---|---|
| `GET /api/calculations` | All calculations with their current result and named outputs |
| `GET /api/calculations/:id` | One calculation: graph, result, value per block, and which calculations use it |
| `POST /api/calculations/preview` | The same for a graph that is not saved; with `example`, for an example person made up for that request and rolled back afterwards ([details](api.md#trying-a-calculation-on-an-example-person)) |
| `GET /api/placements?slot=` | The tiles of a screen slot with their values |
| `GET /api/custom-widgets`, `GET /api/widgets?screen=` | Widgets and suggestions with the values they draw |
| `GET /api/home`, `GET /api/free-to-spend/explain` | Free to spend, from the stored result |
| Nudges | A rule's message can quote the values its condition looked at with `{{value}}`, `{{value2}}` |

The paths under `/api/calculations`, `/api/custom-widgets` and `/api/nudge-rules` belong to the
admin side and can be limited to administrators.

## What is designed but not built

| Design | Today |
|---|---|
| A graph is compiled to SQL when saved | Interpreted block by block; one query per data block |
| Every result is cached per user with a data version, and refreshed only when something it depends on changed | Only free to spend is stored; the rest is computed when asked |
| Dependencies on categories, merchants and accounts are recorded per version | Only dependencies on other calculations are recorded |
| Pinned calculations and those used by rules are kept up to date eagerly | Rules evaluate their calculations when they are due |
| Parameters per user, series and tables as results | One value per output: money, number, percentage or yes/no |

What this means in practice: a page that shows many calculations runs each of them on every
request, and a calculation used as a block in several others is evaluated once per use. That is
fine at the present size; the stored-result tables are in place for when it is not.
