# Drawing a flowchart by hand

A flowchart written as text is arranged (ADR-0041); one drawn by hand was not. Steps stayed where they were dropped, the answers of a decision had to be typed, and the result looked like any other chart (the user, 2026-12-25: what bothers most is "connecting them and how it looks in the end").

## Decision

- **Arrange page** (called Arrange flowchart until ADR-0049, which offers it on every page), in the Arrange menu and the menu of the empty canvas, on flowchart pages only: the whole level is laid out again as if it came from the text. Steps stand in rows inside their lanes, and every line and label is placed anew. It runs only when asked, and is one undo step. Pins are forgotten; sizes set by hand, the draw order and loose arrows stay, because they are choices and not positions.
- **A decision's first line says "yes", its second "no"**, whichever way it is drawn. They are ordinary labels. Nothing is added once the answers are others: a third line, other words, or a label taken away.
- **A step added with an arrow of another step** goes to the next free row with the gap the layout uses, centred on the step it follows. Under a decision that has a step there already, it goes beside that one. Let go in another lane, it goes to the middle of that lane, level with the step it comes from when let go about there.

## Considered

- **Arranging after every change.** Steps placed by hand would jump. The editor never moves what a human placed (ADR-0021).
- **"Tidy up" for the whole page.** It evens out rows and columns of a selection where they are; it knows neither the flow nor lanes.
