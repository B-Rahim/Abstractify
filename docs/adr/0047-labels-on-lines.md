# A label sits on its line

Some labels sat on their line and others beside it, and in a crowded place it was not clear which line a label beside two of them belongs to (2026-12-25, asked for by the user).

## Decision

Every label sits on its line, which stops on both sides of it.

- **New layouts:** ELK leads the line through the label (`elk.edgeLabels.inline` on the label itself; it has no effect on the graph, where it was set before).
- **Diagrams stored by an older version** get it once, when next opened: a label moves to the nearest place on its line where it covers no box, line or label. Where there is no such place it stays beside the line.
- Flowcharts with lanes and sequences keep their own rules (ADR-0041, ADR-0027).

A block's name also moves below the names of the ports on its top side, and an exported page keeps the room of its hint line free.

## Why on the line

Schulze, Wechselberg and von Hanxleden (*Edge Label Placement in Layered Graph Drawing*, 2018) compared labels above or below their line, on a side that tells the direction, and on the line. On the line gives the clearest association and usually slightly smaller drawings. Some of their 48 participants minded the interrupted line, but following lines was not measurably slower or less correct.

They also found arrows inside the labels faster to read. Not done: our lines show their direction at the end, and an arrow in each label adds to the clutter.
