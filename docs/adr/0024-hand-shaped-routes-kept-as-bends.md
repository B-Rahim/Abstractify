# Hand-shaped routes are kept as bends in the layout sidecar

A connection's route is drawn by our router (ADR-0021) and kept while its ends stay put. Sometimes the human knows better: a detour around a group, a bus of parallel lines, a cleaner crossing. draw.io lets them drag a segment of a selected connection. The segment slides sideways and stays orthogonal. The route keeps that shape until Arrange > Reset > Waypoints. Moving a box keeps the waypoints where they were, which can leave an odd detour.

A route is drawing, not meaning, so like attachment points it belongs in the layout sidecar, not in the DSL (ADR-0021). The text never changes.

- **What is stored:** `bends` on the view edge, the inner corner points of the route the human shaped, in view coordinates. It is optional, so older sidecars still load. Without it, the router decides as before.
- **Shaping:** a selected connection shows a handle in the middle of each segment. Dragging one slides the segment sideways, and both its corners go with it. A segment that touches a box gets a short jog next to the box, so the end stays where it is (draw.io does the same). The new route is drawn live while dragging. On release it is stored as it was drawn, even across a box: it is the human's choice. One drag is one undo step (ADR-0023).
- **Keeping it:** while neither end moves, the route stays exactly as shaped. Reconcile keeps the bends with the connection while its ends are the same nodes, as it keeps attachment points.
- **Better than draw.io when a box moves:** only the stretch between the moved box and the nearest bend is routed again, around obstacles as usual. The rest of the shape stays. When both ends move together, as inside a moved frame, the bends move with them.
- **Getting it straight again** (2026-12-22, the user's report): a dragged segment goes in line with the rest of its route when within 6 screen px, before the grid, whose lines a box's middle is rarely on; Alt turns both off. A dragged box also goes in line with the parts of a shaped route. A sideways step of 4 px or less is dropped when a route is shaped (`unkink`), and a shaped route that ends up straight has no bends any more.
- **No jumps while a box moves** (2026-12-24, the user's report). Four rules:
  - The two routed stretches of one line may share a path; only other connections are avoided. Otherwise a long line took a detour around itself exactly where the boxes were level.
  - The step next to a box keeps 12 px ahead of it (or as close as it was drawn). Where no room is left, its corners go. The line never turns back for a corner the box has passed.
  - While a box moves, the line waits at the height it was placed; it is drawn straight once the box is level with it, to a pixel. The 4 px of `unkink` hold only when a route is shaped by hand; an older file loses steps of 1 px.
  - The bends stay where they were placed also while the line is straight there, so moving the box away again puts the step back instead of taking the line along. The box snaps back to that height. A line that is straight all the way still has no bends.
- **Back to automatic:** Reset route in the connection's right-click menu drops the bends, and Re-layout drops all of them, as it does attachment points.
- **Nudging** (spreading overlapping segments apart) never moves a shaped stretch. Only the routed stretches next to the boxes can move.

## Considered options

- **Waypoints the route passes through, any shape (draw.io's free style).** Rejected: our routes are orthogonal everywhere, and free points would have to be squared up at every edit.
- **Store the whole route and never re-route it.** Rejected: moving a box would then leave the line floating away from it, or need the whole route thrown away.
- **Keep bends in the DSL.** Rejected: geometry is not model (ADR-0021). Diffs of the text would fill with coordinates.
