# Lines go past a frame's name

Lines from outside a frame often came in through its name, top left, and made it hard to read. ELK knows only that a frame needs room at the top, not where its name is.

## Decision

After the lines are made simpler (ADR-0046), each line that runs through a frame's name looks for a way past it (`clearTitles` in `packages/layout/src/simpler.ts`): beside the name along the whole stretch, or aside just before or after it. The other rules of ADR-0046 hold: it touches no box and no label, runs along no line, and leaves and arrives on the same sides. It may take more corners and cross one line more.

- **No way past:** the line stays as it was. The boxes never move for this.
- **A port over the name** moves along the top side to the nearest free place beside it, and its lines are drawn again from there (`top-ports.ts`). The line itself never leaves its port. Ports keep their order; without room beside the name they stay.
- **Lines shaped by hand** stay, as do flowcharts with lanes and sequences.
- **Diagrams stored by an older version** get this once, when next opened (`simpler: 3` in the layout file).
- **A line routed again after an edit** may still run through a name until the page is arranged again.

On eight projects, 16 lines through a name became 3. Those three have no free way past.

## Considered

- **More room under every name.** Nearly every line would find a way, but every page would grow and change.
- **The name as a label ELK lays out.** ELK reserves a strip for it, but does not keep lines out of it.
