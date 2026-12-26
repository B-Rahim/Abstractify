# Lines get simpler paths after ELK has placed the boxes

The user saw lines with "a corner of just 2 millimetres" and "unnecessary corners" in a diagram an agent had written, and felt they would route them better by hand (2026-12-25). ELK keeps a place for every label between the layers and leads the line through it. When that place is not in line with the ends, the line steps aside and back.

## Decision

After ELK, each line is looked at again (`packages/layout/src/simpler.ts`). It takes a path with fewer corners or fewer steps under 20 px when that path

- leaves and arrives on the same sides;
- touches no box and no label, and stays in the frame both ends are in;
- crosses no more lines than before, and runs along none;
- has a place for the label that covers nothing.

The boxes do not move. An end slides less than 20 px along its side when that makes the line straighter, but never on a port, at a point fixed by hand, or on a round shape.

- **Lines shaped by hand** (ADR-0024) stay as they are. So do flowcharts with lanes, which have their own router (ADR-0041), and sequences.
- **Diagrams stored by an older version** get this once, when they are next opened (`simpler` in the layout file). After that an edit changes only the lines it touches (ADR-0018).

On a project of 22 pages: 1113 corners became 918, 88 small steps became 22, and 294 crossings became 285, in about 0.1 s.

## Considered

- **Another way for ELK to place boxes** (`bk.fixedAlignment: NONE`). It leaves fewer steps, but moves the boxes. It can be added later.
- **Our own router for every line.** It does not know where ELK kept room for labels and other lines.

## Unrelated lines on top of each other (2026-12-26)

A line may run along others no more than it did before. Lines that leave the same port run along each other from there, and that was counted too: a line that left such a bundle could pay with it for a stretch right over a line it had nothing to do with, and the two looked like one. Lines that meet at an end and unrelated ones are now counted apart, and neither may grow.

## Names of outside parts (2026-12-26)

The box of a part outside the open level was measured with narrower letters than the viewer draws, so names ended in "…". It is now measured by the letters' real widths. A page stored earlier gets the wider boxes once, when it is next opened (`simpler: 4`); only these boxes and the lines to them change, unless one needs room.
