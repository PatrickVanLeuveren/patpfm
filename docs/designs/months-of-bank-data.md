# A block for months of bank data

The guard (*What it needs*, see [calculation-guard.md](calculation-guard.md)) decides for a whole
calculation what users see until there is enough bank data, and blocks that read history give no
value with the reason when they lack their own minimum, which *A, or else B* can catch. What could
not be said was a threshold of your own inside one graph: "with fewer than three full months,
work it out another way", where the block itself already gives a value (*Usual spending per day*
does from one full month).

The question was whether to add a block that checks the amount of history, with a true and a false
branch going out.

## Options

1. **A block with a true and a false output, like a gateway.** In this editor every block is a
   value, not a step: nothing runs down a path. Each output would carry the value or nothing, and
   the two sides would have to be joined again with *A, or else B*: the same as *If … then … else*
   with more wires. It would also change the engine at its core, where every block has one output
   (the downside of the "enough data?" output weighed in the guard design).
2. **A yes/no block "At least N months of bank data".** One block fewer on the canvas, but it hides
   the number, and every other threshold (*between 1 and 3 months*) needs another block.
3. **A number block "Months of bank data" (chosen).** The full months of bank data, combined with the
   blocks that are there: *Compare* for the threshold, *If … then … else* for the choice. It is
   counted exactly as the guard counts (`fullMonths` in `calcdata.ts`), so the block and *What it
   needs* never disagree, and it shows the history on the canvas, also when trying the calculation
   on an example person.

## As built

`bank_data_months`, under *Numbers*, no settings. The full calendar months before this one, from the
first transaction on any account: the month the data starts in only counts when it starts on the
first, this month never. Without a full month or without bank data it is `0`, a number and not *no
value*, so *Compare* always has something to compare.

The example below is *Usual spending per day*, 20% higher while there are fewer than three full
months of bank data. On your own data (23 months) the comparison is yes and the usual amount is
the result; on *Working, living with parents* with two months of bank data the block says 1, the
comparison no, and the careful amount is the result.

| Own data | An example person with two months of bank data |
|---|---|
| ![Own data](months-of-bank-data/own-data.png) | ![Two months](months-of-bank-data/example-two-months.png) |

| The block in the palette, with its explanation |
|---|
| ![Palette](months-of-bank-data/palette.png) |
