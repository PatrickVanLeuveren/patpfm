# Too little data in a calculation

A calculation can ask for more history than there is: an average of the last six months after two
months of bank data, *usual spending per day* for someone who linked their bank last week. The
question was how that is handled, and whether a calculation should have a gateway or a guard for its
prerequisites.

## How it was

Each block that reads history did something different without enough of it, mostly without saying
so:

- *Usual spending per day* used the months there were, and gave **€0** with none, so free to spend
  came out too high.
- *Average of last 3 / 6 / 12 months* divided by 3, 6 or 12, also when there was less: too low.
- *Balance trend* fell back to fewer months, and gave *no value* when it could not look one month back;
  *average balance* gave *no value* without 30 days.
- *Spending by month end* fell back to a straight line with less than three months.
- *Seasonal* blocks worked with what there was.

*No value* flowed through the arithmetic, and the *A, or else B* and *Has a value* blocks could catch
it. But nothing said **why** there was no value, or that a value rested on too little data.

## The four options

1. **Honest blocks.** Each block with history gets a minimum. Below it, it gives *no value* with the
   reason: *Only 2 of 6 months of bank data*. Designers catch it with *A, or else B* and *Has a
   value*.
   - For: small, and it fits what is there.
   - Against: every designer has to think of it.
2. **An output per block: "enough data?"** A second, yes/no output on each history block, plus months
   used and wanted, to branch on in the graph.
   - For: explicit, visible in the editor.
   - Against: more wires, and the engine changes at its core (blocks have one output).
3. **A guard on the calculation.** A calculation gets prerequisites, such as *at least three months of
   bank data* or *a regular income*, and what happens when they are not met: show nothing, show a
   sentence, or use another calculation. Widgets, rules and screens follow by themselves.
   - For: one place, and it holds for every screen.
   - Against: it checks the calculation as a whole, not the block that has the problem.
4. **A source block "Data available"** (months of history, days since the first transaction), to
   combine with *If*, *Between* and *A, or else B*.
   - For: the smallest.
   - Against: the least protective.

## The choice: 1 + 3

The owner chose 1 and 3, as advised.

- With 1 the blocks no longer mislead: no silent €0 or a too-low average, and the reason is on the
  block and with the result.
- With 3 the designer decides per calculation what users see while the data is not there yet. That is
  the guard the question asked about.
- The "enough data" output (2) can come later, should designers want to branch within one graph; with
  1 + 3 it is needed less often. Option 4 is covered by the guard.
- Later added: option 4 after all, as the block *Months of bank data*, for a threshold of your own
  within one graph ([months-of-bank-data.md](months-of-bank-data.md)).

## As built

**Honest blocks.** The bank data starts at the first transaction. A block over a period gives no
value when the bank data covers less than nine tenths of the period; the tenth leaves room for a
first transaction a few days after the data starts. *Usual spending per day* needs one full month
(and uses the months there are, up to the number asked), the balance blocks 30 and 60 days, the
seasonal blocks a full month, and *spending by month end* this month from its first day. The income
blocks say *No regular income found yet* instead of €0. A division by zero says so.

Free to spend keeps counting usual spending as €0 until there is a month of data, as before, but now
with an *A, or else B* block in its graph, so the reason shows when you open it. Changing that number
for brand-new users is a separate decision.

**The guard**, *What it needs* under the editor: at least N full months of bank data (1 to 24), a
regular income, or both; and *until then*:

- **Show nothing**: the result and the named outputs have no value, with the reason. Widgets stay
  away and rules do not fire.
- **Show a sentence in its widgets**: the same, and the widgets show the sentence instead of their
  picture.
- **Use another calculation**: its result and named outputs, which must give the same kinds (checked
  when saving).

The blocks keep showing their values in the editor, and the panel says whether the guard is met
today and why not.

| The editor: the reason on the block and with the result |
|---|
| ![The editor](calculation-guard/editor-desktop.png) |

| What it needs | On a phone |
|---|---|
| ![The guard](calculation-guard/guard-desktop.png) | ![On a phone](calculation-guard/guard-mobile.png) |

| A widget while the guard is not met | On a phone |
|---|---|
| ![Widget](calculation-guard/widget-desktop.png) | ![Widget on a phone](calculation-guard/widget-mobile.png) |
