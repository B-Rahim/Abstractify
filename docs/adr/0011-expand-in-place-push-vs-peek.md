# Expanding in place: neighbors move aside, in the editor and in the viewer

An expanded container is bigger than its collapsed block, so expanding it in place would overlap its neighbors. Options were to push neighbors away (A), show the contents as a floating overlay (B), or use A in the editor and B in the viewer (C).

We first chose C, and the viewer had a "peek" overlay. Since 2026-12-27 it is A in both. The overlay showed the inside on its own: how it connects to the rest was what readers wanted to see.

- **Authors** get a real rearrangement they control, saved to the layout sidecar ([ADR-0032](./0032-open-in-place.md)).
- **Readers** expand a block with the button at its corner and collapse it the same way. Nothing is saved, and once everything is collapsed the drawing is exactly the exported one. Double-click still enters the block's own view.

## Consequences

- The viewer runs the editor's own layout code for this (`toggleExpanded` in `packages/layout/src/expand.ts`), through one file, `packages/viewer/src/expand.ts`. A second implementation would drift from the first.
- Arranging an inside for the first time takes ELK, which is larger than the whole viewer. So the export arranges every closed container ahead (`addExpansions`), and the page carries no ELK.
