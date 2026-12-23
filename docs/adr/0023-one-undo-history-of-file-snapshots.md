# One undo history, made of file snapshots

The editor has one undo history for canvas edits, layout edits and typing in the DSL panel (design.md, story 12). Most tools undo by inverting operations: draw.io's `mxUndoManager` records changes and plays them backwards, tldraw records diffs of its store, VS Code keeps edit inverses per text model. Inverting our edits is hard. An edit is splice-then-reprint (ADR-0020): deleting an element drops its comments and re-formats the file, renames ripple through paths, and the layout follows by ID deltas (ADR-0021). No operation can rebuild that file exactly.

So a step remembers what a diagram file **was**: its text and its layout sidecar, before the change. Undo puts both back and saves them as a normal change. Excalidraw undoes this way, from snapshots of its scene. The text then comes back byte for byte, comments included, and the layout comes back with its pins, sizes, anchors and loose arrows, because it matches that text exactly. Snapshots cost little: texts are small, and layout edits copy only what they change, so steps share the rest.

- **One stack for the project**, newest last. Each step names its file. Undo shows that file's diagram if another one is on screen. Redo is the mirror stack, and any new change clears it.
- **Every change goes through the history.** Canvas edits go through `EditorModel.edit`, typing through `type`, and layout-only edits (move, resize, attachment point, loose arrow) through `changeLayout`. Later layout edits, such as draw order and route bends, must also go through `changeLayout`. That way Undo covers them with no extra work.
- **An edit that changes text and layout together is one step.** One example is a loose arrow that becomes a connection: undoing it brings the arrow back and removes the connection in one go.
- **Arrow-key nudges** add up from the layout as it is now, so quick repeats are never lost. A run of nudges is one step, like typing.
- **Typing** is one step per run of keys: keys less than 1 s apart merge. What was typed is the file's text at once, so a canvas edit made meanwhile starts from it. It is built, laid out and saved once the keys have been still for 300 ms. Undo, Redo and canvas edits first build what was typed.
- **The DSL panel's Ctrl+Z is this history,** not Monaco's own. Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z work the same on the canvas and in the text. A rename box (a plain input) keeps its native undo.
- **Undo never overwrites someone else.** When a file changes elsewhere (on disk, in another tab, or found at a refused save or a reload), each own step is carried over their change: text by a three-way merge of lines (`merge.ts`), layout per part (`mergeLayouts`). Ctrl+Z then takes back only our change. A step that touched the same lines is dropped, and the older ones with it. Until 2026-12-23 all steps of the file were dropped, which left nothing to undo after any outside change. The 409 rule of ADR-0022 guards the disk; this rule guards the history.
- **Undo works while a file does not parse.** That is how a typo gets taken back. Canvas edits stay paused until the file parses.
- **Up to 200 steps** are kept. The history lives in the page, as in draw.io, and a reload starts it empty.

## Considered options

- **Inverse operations per edit (draw.io, tldraw).** Rejected: deleting and reprinting loses comments and formatting that no inverse edit can restore, and every new edit kind would need its own inverse.
- **Monaco's undo for text, our own for the canvas.** Rejected: two histories, so Ctrl+Z would depend on where the focus is, and the text history would not know about layout changes.
- **Git as the history.** Rejected: too coarse, and the user's commits are theirs.
