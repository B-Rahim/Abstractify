# Research notes: DrillFlow

Looked at on 2026-12-22: the [site](https://drillflow.de/en/), docs, file format, changelog (v1.0.108) and the editor itself. A closed-source browser editor where any shape can hold its own diagram.

## Borrow

- **Presentation mode.** Steps follow the arrows; the current shape is lit, the rest dimmed; a shape with a sub-diagram is followed by its steps. The author can reorder, skip or group steps.
- **Import creates levels.** Mermaid subgraphs, draw.io containers and linked pages become levels, and the import counts what it dropped.
- **Open in place.** Neighbours move aside, one undo restores them. In our test a straight line still crossed the opened frame.
- **Templates** are at least two levels deep, chosen in the New dialog.
- Smaller: find and replace across all levels, a command palette.

## For the MCP server (later)

- One-line install, and a Help screen with the setup for each assistant.
- What can only be read one way is completed, and the result lists what was changed or dropped. What would change the meaning is an error.
- Its tools only publish or read whole documents. Ours edits the open diagram live.

## Where we differ on purpose

- **Connections across levels.** DrillFlow has none: an arrow outside and another inside are joined by a boundary port. Ours is one connection, seen at both levels.
- **Files.** Its JSON mixes positions with content; our DSL keeps layout in the sidecar.
- **Not copied:** the tool ring (an unfamiliar gesture), pen drawing, layers, accounts and cloud storage.
