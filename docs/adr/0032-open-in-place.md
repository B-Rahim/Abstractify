# Opening and closing in place: even pushing, exact way back

Until now an opened container was laid out like any box that grew (ADR-0021): reconcile pushed only the shapes it overlapped, each by its own amount, frames never shrank, and closing brought nothing back. The user found it poor next to DrillFlow, whose behaviour we measured (`docs/research/drillflow.md`) and follow. This carries out the editor half of ADR-0011.

- **Opening** keeps the top-left corner. Siblings right of the block move right by the extra width, siblings below it move down by the extra height, so the arrangement keeps its shape. The frame around them grows by what its contents grew and pushes its own neighbours the same way, outwards to the view.
- **Closing** takes back exactly what opening moved, sizes and lines included. A shape the user moved meanwhile keeps that change. A container that was open from the start closes up evenly, as far as nothing is in the way.
- **The inside is remembered** with its pins, so opening again looks the same.
- **Lines** go around the opened frame, and take their earlier route again when both ends are back.
- **The button** sits outside the shape at its top right corner, in the accent colour, always shown while editing: a bent arrow in to open, two arrows together to close (DrillFlow's symbols). Double-click still drills in.

## How

`packages/layout/src/fold.ts` runs before reconcile on the stored view, for every node that turned from block to frame or back, wherever that came from (canvas, text, undo). The sidecar view gains two optional fields: `folds` (per container: what it moved, its other size, its hidden inside) and `routes` (up to three earlier routes per connection). Amounts are stored, not places, so containers can be opened and closed in any order.

## Consequences

- Pinned shapes do move aside: a pin is a place among neighbours, and closing restores it. ADR-0018 still holds for every other edit.
- Moving or resizing a container drops what it remembered about its neighbours; Re-layout drops everything for that view.
- Loose arrows that are attached follow their shapes; free ends stay where they are.
- Readers of the exported viewer expand in place the same way; nothing they do is saved (ADR-0011).

## The button's size (editor test, 2026-12-23)

The button gets smaller with the shapes when zoomed out, so it stays on its own corner. Below 30 % it is hidden; the right-click menu still has the command.
