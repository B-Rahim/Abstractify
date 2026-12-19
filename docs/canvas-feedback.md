# Canvas feedback (2026-12-19, after M2 slice 4)

Reported by the user from real use of the editor. Each item is fixed at its cause, with a regression test, before M2 slice 5 starts. Status: open / diagnosed / fixed.

| # | Report | Kind | Status | Cause and fix |
|---|---|---|---|---|
| 1 | A box can't be resized. | Missing feature | fixed | Sizes came only from the layout engine. Now a resized node is `sized` in the sidecar, and reconcile keeps its size (ADR-0021, "Sizes and attachment points"). |
| 2 | In the editor, selecting or hovering a block must not dim or gray the others. That focus highlight is for the viewer only. | Bug | fixed | The canvas had one idea, "focus", taken from selection or hover, and always dimmed. Now reading shows a focus highlight, and editing shows a plain selection outline with nothing dimmed. |
| 3 | The library lists many entries that look the same under different names (e.g. several rectangles). | Bug / design | fixed | It listed every kind, and domain kinds reuse shapes. Decision (user): the palette offers the core shapes only, each once. Domain kinds and modules are in the double-click picker. |
| 4 | The library should show each shape's picture, not only text. | Missing feature | fixed | Each palette entry is drawn with the canvas's own `ShapeOutline`. |
| 5 | Connections should start and end at any point the user chooses, as in draw.io; now there are only two points (left and right). | Missing feature | fixed | Edges now have anchors (a side and a fraction along it) kept in the sidecar. The canvas shows draw.io connection points, and the ends of a selected connection can be dragged (ADR-0021). |

## Round 2 (2026-12-19, after the canvas fixes)

| # | Report | Kind | Status | Cause and fix |
|---|---|---|---|---|
| 6 | A free arrow can't be dragged from the library onto the canvas and pointed anywhere, without being connected to boxes. | Missing feature | open (design decision) | |
| 7 | A right-hand panel to change a box's colour, text, font style, etc. | Planned | M2 slice 6 (Properties and Style) | |
| 8 | After moving a block, its connections change how they attach to other blocks, in odd ways. | Bug | fixed | A floating end also tried a "facing" point, the middle of the span both boxes share. When they share none, that point was clamped to 10 px from a corner, and won as the shortest. Now it's offered only when the spans overlap. |
| 9 | A connection's end can't be moved to another connection point (only deleted). | Bug | fixed | Three causes: the end handles shrank with zoom (3 px at 0.3); a connection point under an end took the press; and hiding the handle when a drag started ended the drag. They are now drawn above the nodes at a fixed size, and stay mounted while dragged. |

## Round 3 (2026-12-19)

| # | Report | Kind | Status | Cause and fix |
|---|---|---|---|---|
| 10 | Moving a box changes the point its connections attach to. | Bug | fixed | Laid-out connections had floating ends, so every move let the router pick new points. Now, when a box moves or is resized, each floating end of its connections is fixed where it is (draw.io). Floating only means the router picks the first point. |
| 11 | While dragging a connection's end, the other connection points aren't shown. | Bug | fixed | Points were shown only during a new connection (React Flow's own state). Now every shape shows its points while an end is dragged, and the point or shape it would attach to is marked. |
