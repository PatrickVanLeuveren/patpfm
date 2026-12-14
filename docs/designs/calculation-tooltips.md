# The explanation of a block, also on the canvas

The palette explains each block when you point at it: what it gives, how it is worked out, and
for a block that reads a period, that it gives no value when the bank data is too short. Once the
block was on the canvas, that explanation was gone.

## Options

**A. The same explanation when the pointer rests on the block's title, after 0.7 s (chosen).**
The palette shows it at once, because there you are looking for a block. On the canvas you work
on the blocks themselves: you choose settings, connect blocks and drag them. A delay keeps the
explanation from popping up while you do that. It goes away when you start dragging, pan or zoom,
or remove the block. It shows only for a mouse: a tap on a phone does not open it.

**B. An ⓘ button on every block.** It is clear and works with touch, but it adds a control to
every block on a canvas that is already busy. It also makes you click to read something you
usually only want to glance at.

**C. The explanation in a side panel for the selected block.** It takes room from the canvas,
and it needs a selection first.

**Choice: A**, as the owner suggested ("maybe with some extra delay"). It costs no room and uses
the text the palette already has. The palette itself keeps showing it at once.

## As built

- The block's title (`data-block-title`) asks the editor to show the explanation after
  `CANVAS_TIP_DELAY` (700 ms). The editor shows the same tooltip as for the palette, beside the
  whole block:
  - on the right when there is room;
  - otherwise on the left;
  - below it on a narrow screen.

  This way the block's own settings stay in view.
- A block that uses another calculation shows that calculation's name and what it gives.
- It also works in a built-in calculation, which you can only read.

## Screenshots

| Your own calculation | A built-in calculation |
|---|---|
| ![](calculation-tooltips/canvas-desktop.png) | ![](calculation-tooltips/builtin-desktop.png) |
