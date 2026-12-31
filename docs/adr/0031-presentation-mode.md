# Presentation mode

The user picked presentation mode after a look at DrillFlow (2026-12-22, #50, [notes](../research/drillflow.md)) and approved the controls below before it was built.

## What others do

- **PowerPoint**: F5 starts the slide show, arrows and Space move, Esc ends it on the slide last shown.
- **DrillFlow**: one step per shape, the current one lit and the rest dimmed; a shape with a sub-diagram is followed by its steps. The author can reorder, skip and group steps.

## Decision

**View > Present, or F5**, presents the page on screen from its start; the exported HTML viewer has a **Present** button. It fills the screen (or the window, where the browser refuses full screen), without panels.

- **Keys**: right, down, Space, Enter, Page Down go on; left, up, Backspace, Page Up go back; Home and End; Esc ends. A bar under the canvas shows the step ("3 / 12") with previous, next and Exit. F5 no longer reloads the editor; Ctrl+R does.
- **Steps** (`packages/viewer/src/steps.ts`): a level whole, then shape by shape. A closed shape with contents is followed by its level, then the show goes on above. An open frame is followed by what it holds, on the same level. A module is gone into once, at its first instance.
- **Order**: along the arrows, a shape after everything that leads to it and a chain in one piece; a loop is entered where it is reached. Where arrows don't decide, top to bottom and left to right.
- **Sequences** are told message by message, with their notes. The heads of the two ends are kept in view while the text stays readable. A page that holds only a sequence starts inside it.
- **What is lit**: the shape, its contents and its lines. The view moves to it, up to 160 %; at once if the system asks for less motion.
- **Pointer**: over the diagram the mouse is a red laser dot, as in DrillFlow (PowerPoint has one on Ctrl+L); over the bar it is the normal pointer.
- **After it**, the app shows the level last presented.

Steps are worked out from the diagram; only what the author changed is stored, in the sidecar (ADR-0053).

## Consequences

- The app behind is `inert`, and its keys and clipboard are caught first: nothing pressed during a show can change the diagram.
- If the diagram changes during a show (an agent's edit), it stays on the same step while that exists.
- Choosing the order, skipping and joining steps came later (ADR-0053). Not done yet: speaker notes, starting from the current shape.
