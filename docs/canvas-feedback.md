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
| 6 | A free arrow can't be dragged from the library onto the canvas and pointed anywhere, without being connected to boxes. | Missing feature | fixed | Decided with the user (2026-12-19): a loose arrow is a drawing note kept only in the layout file (`view.arrows`), not in the DSL. It is dragged from the library (Arrow), moved by its line, and its ends are dragged onto a shape (a connection point, or the body to float) or anywhere. An end on a shape follows it when the shape moves or is renamed; if the shape is deleted, the end stays where it was. Once both ends are on parts, the arrow becomes a connection in the DSL, its ends keeping where they were attached. Delete removes a selected arrow. |
| 7 | A right-hand panel to change a box's colour, text, font style, etc. | Planned | M2 slice 6 (Properties and Style) | |
| 8 | After moving a block, its connections change how they attach to other blocks, in odd ways. | Bug | fixed | A floating end also tried a "facing" point, the middle of the span both boxes share. When they share none, that point was clamped to 10 px from a corner, and won as the shortest. Now it's offered only when the spans overlap. |
| 9 | A connection's end can't be moved to another connection point (only deleted). | Bug | fixed | Three causes: the end handles shrank with zoom (3 px at 0.3); a connection point under an end took the press; and hiding the handle when a drag started ended the drag. They are now drawn above the nodes at a fixed size, and stay mounted while dragged. |

## Round 3 (2026-12-19)

| # | Report | Kind | Status | Cause and fix |
|---|---|---|---|---|
| 10 | Moving a box changes the point its connections attach to. | Bug | fixed | Laid-out connections had floating ends, so every move let the router pick new points. Now, when a box moves or is resized, each floating end of its connections is fixed where it is (draw.io). Floating only means the router picks the first point. |
| 11 | While dragging a connection's end, the other connection points aren't shown. | Bug | fixed | Points were shown only during a new connection (React Flow's own state). Now every shape shows its points while an end is dragged, and the point or shape it would attach to is marked. |

## Round 4 (2026-12-19)

| # | Report | Kind | Status | Cause and fix |
|---|---|---|---|---|
| 12 | While dragging a connection's end, every shape shows its points; only the shape under the pointer should (draw.io). | Bug | fixed | The rule showed all points during the drag. Now the shape under the pointer is marked and only it shows its points (blocks show none: they connect through ports). |
| 13 | Several boxes can't be selected: no box select over empty space, no Shift-click; nor moved or deleted together. | Missing feature | fixed | The editor had one selected box, and React Flow's own selection was off. Now there are Select (V) and Hand (H) tools. Select: a box over empty space or Shift-click selects several; dragging one moves them all; Delete deletes them in one edit. Hand: drag pans. The wheel button and Space+drag pan in both. The editor owns the selection: React Flow only reports what the user did (a first version let both own it, and they fed each other in a loop). |
| 14 | Found while testing: when the text and the layout file both change on disk (e.g. `git checkout`), an open editor can write its own layout over the new one. Its save is checked against a version, which should have refused it. | Bug | fixed | Layout files were written whatever their version, so a layout made for the old text replaced the one git or an agent had just written. Now a layout file has a version like the text, and each write also names the version of the diagram text it was laid out for. The server writes it only if neither has changed since. Otherwise the editor takes the other layout, and saves no layout until it has the new text too. |
| 15 | Found while testing loose arrows with two editor tabs open: the tab that turned an arrow into a connection kept drawing the arrow, and the other tab overwrote the layout. | Bug | fixed | A layout save waits in a queue; when another tab's layout arrived before it went out, it was sent claiming to be based on that newer layout, so the server accepted it. Now the editor counts the times its layout was replaced by someone else's, and drops a save built before the last one. |

## Round 5 (2026-12-19)

| # | Report | Kind | Status | Cause and fix |
|---|---|---|---|---|
| 16 | The Hierarchy sits above the shapes in the left panel; as the diagram grows, the shapes are pushed out of sight. | Bug | fixed | The explorer was one scrolling column. Now each section scrolls on its own: Diagrams on top, Shapes in the middle, Hierarchy docked at the bottom and closed by default, as VS Code's Outline (the choice is remembered). |
| 17 | A collapsed module (or container) can't be connected. | Bug | fixed | Round 1 removed every connection point from collapsed blocks, reasoning that their connections attach through ports; that left nothing to drag from or onto. Now a module instance's declared ports are its connection points (a connection through one is written `radio.uart`, ADR-0006), and a collapsed plain container has the usual points (a connection to the container itself). Rewiring and loose-arrow ends work on ports too. |
| 18 | Found while testing: a long status message ("connected Farmer → LoRa link (UART)") squeezes the top bar; the diagram title and "No problems" wrap onto two lines. | Bug | fixed | The status's ellipsis never applied (its text sat directly in a flex box), and it reserved its full width even for "loaded". Now the text truncates in its own span (full text on hover), the status is as wide as its text up to 260 px and gives way first, and the breadcrumbs keep their width up to 45% of the bar. Everything stays on one line. |
| 19 | No connection points show on a module while an arrow is pointed at it. | Bug | fixed | Two causes. The shape under the pointer was marked by adding classes to React Flow's node elements by hand, and React wiped them whenever it redrew the node (for example when the arrow just dropped was saved). Now the canvas keeps what is aimed at as its own state and each node draws its own marks; drawing a new connection uses the same state. And a module's port often has a connection leaving it whose invisible hit area lies over the port, so the drop found the connection instead of the port. The drop now looks through lines, arrows and end dots to the topmost shape or point. |
| 20 | While blocks are dragged, their connections jump to other points of the blocks, and snap back on release. | Bug | fixed | During a drag the lines were a quick React Flow preview between two fixed hidden handles (source's right side, target's left side), ignoring the points and ports each end is on; the real route came only on release. Now the editor lays the move out as it will on release, without keeping it (`previewMove`), once per frame, and the canvas draws those lines until the laid-out drop arrives: ends keep their points and ports, lines are routed live and match the result exactly. Attached loose arrows also follow at once: layout edits (move, resize) refit them instead of leaving it to the next full layout. |
