# Pinned layout is our own reconcile step; pins are relative to their frame

ADR-0018 requires that elements a human positioned never move when the DSL changes. ELK cannot do this: its interactive options keep the order of nodes, not their coordinates, and its `fixed` algorithm fixes a whole container without avoiding overlaps. LikeC4 does not auto-place new nodes at all; D2's TALA engine does, with pins relative to their container.

So each view is laid out by a reconcile step of our own, from the deepest frame up: kept elements keep their position relative to their frame, pinned elements never move relative to their frame, new elements are placed next to their neighbours at the nearest spot free of nodes and existing lines, frames grow to fit (never shrink; a pinned frame keeps its top-left corner), and unpinned siblings that a grown frame now overlaps are pushed aside. ELK is still used for the first layout, for "Re-layout", for measuring, and for the internal arrangement of brand-new containers.

Pins are relative to their frame. When an unpinned frame is pushed aside, the pinned elements inside it go with it; that is the only way a pinned element moves. Routes of edges whose ends did not move are kept; new and changed edges need an obstacle-aware orthogonal router, which is still open. Evidence: [m2-risk-prototypes.md](../research/m2-risk-prototypes.md).

## Router decision (M2 slice 2, 2026-12-19)

Edges that are new, or whose ends moved, get routed by our own orthogonal router, `packages/layout/src/route.ts`. We chose it over libavoid-js.

**How it works.** It is the approach of libavoid's orthogonal router, simplified:
- a sparse grid built from the lines along every obstacle (at a margin) plus channel midlines;
- A* over (point, heading), with costs for length, bends, and lines already used;
- ends attach anywhere along a side, so aligned boxes get straight lines;
- overlapping parallel segments are nudged apart afterwards.

**Measured:**
- 900 random routes: none crossed a box, 1.6 bends on average;
- 9.6 ms per edge among 100 boxes.

**Why not libavoid-js:**
- it is about 1 MB of WebAssembly under the LGPL;
- it would be one more asynchronous dependency to load in the viewer;
- we only route the few edges an edit touches.

Revisit if routing quality complaints come up on dense diagrams.

## As built (M2 slice 2, 2026-12-19)

**Code in `packages/layout/src`:**
- `reconcile.ts`: the reconcile step;
- `measure-view.ts`: sizes without ELK;
- `route.ts`: the router;
- `edit.ts`: the editor operations;
- `index.ts`: the sidecar.

**Sidecar version 2.** Each view stores `{ hash, view, pinned? }`, so pins are per view: an element can appear in several views. Version 1 files are read and upgraded on the next write.

**When ELK runs.** Only for a view's first layout, for "Re-layout" (`relayoutView`, which also forgets the pins; Arrange flowchart, ADR-0043), and when an edit adds something that needs ELK:
- a new port;
- a node with ports whose content grew;
- a frame none of whose children existed before.

Otherwise `measureView` gives the sizes ELK would. That makes a reconcile take 25 to 50 ms for all views of the camera-pipeline diagram.

**Geometry rules:**
- Whole pixels everywhere, so positions relative to a frame add up exactly.
- No negative coordinates from the layout itself: a top-level node that a frame pushed past the margin is moved back, and new nodes are placed inside the margin. *Changed 2026-12-20:* a node a human drags left of or above 0 stays there (draw.io's endless canvas). The view then records where its content starts (`View.x`, `View.y`), and its size runs from there, so nothing is left out of it. This was the reason for the old clamp: the size used to be measured from 0 only.
- Ports of a kept node stay on their side.
- Up to 2 px short of a frame's padding counts as rounding, not a reason to grow.
- The view's size covers label boxes. It keeps its previous size while that fits with no more than the margin to spare.

**Routes:**
- A route is kept when its ends did not move and no node covers it. A kept route gets a new label box when the label changes.
- Other routes are drawn by the router, which looks within 240 px around the two ends first, then over everything.
- An obstacle closer to an end than the margin halves the margin for that route.
- An obstacle overlapping an end is ignored, because a route can't avoid a node dropped onto its own end.

**Editor operations:**
- `moveNodes`, for a drag:
  - pins the dragged nodes;
  - moves a frame's contents with it, keeping the routes inside;
  - keeps a node inside its frame's padding;
  - grows frames right and down;
  - redraws edges whose ends moved or whose frame grew.
- `applyIdDeltas` follows core's `idDeltas` and `connectionDeltas`, so renamed and moved elements keep their place and pins. Explicit port ids are module names, not paths.

**Measured:**
- 300 nodes: first ELK layout 2 s, reconcile of an edit 54 ms, dragging a frame 16 ms;
- router: 43 ms per route among 300 boxes.

**Not done yet:** a drag can leave nodes overlapping. They are separated on the next edit, not reported straight away.

## Sizes and attachment points (canvas fixes, 2026-12-19)

A user can resize boxes and choose where connections attach, as in draw.io. Both are layout facts, so they live in the sidecar, next to pins. The text stays free of geometry.

- **Sizes.** `resizeNode` sets the rectangle the user dragged. The node is added to the view's `sized` list, and to `pinned`. Reconcile keeps a sized node's size instead of measuring it. A sized frame still grows when its children need room, and can't shrink past them. The smallest size is 40×24. Renames and moves to another frame carry `sized` along, like pins.
- **Attachment points.** An edge end may have an anchor: a side, and a fraction along it (`{ side, at }`, at = 0 is left/top). The router attaches the end exactly there, entering perpendicular to that side. Without an anchor the end floats: the router picks the side, as before. The router gives a floating end only its shape's connection points (2026-12-31, user's choice; draw.io's Snap to Point): the middle of a side unless another saves a bend, and never one point for a line in and a line out. The first automatic drawing (ELK) still places ends freely. A floating end stays floating when its box is moved or resized, so it takes the side that suits the new places (draw.io; 2026-12-31: before, a move fixed every end, and lines wrapped around boxes put side by side). Only a line shaped by hand has its ends fixed by a move (ADR-0024). An example page (New page > Example) starts with its ends locked (2026-12-31, user's choice). **Lock ends** and **Free ends** in a connection's menu fix both ends where they are, or let both float; freeing also drops a shape made by hand. Anchors are stored on the edge in the view, kept by reconcile while the connection keeps its two ends, and dropped by Re-layout. A fraction rather than a point, so an end stays on the same spot of its border when the node moves or is resized. `setAnchor` sets or clears one.
- **Where an anchor can't apply.** An end that a port decides (a collapsed container or module, ADR-0006), or the frame end of an edge that leaves its frame inwards, has no anchor: `setAnchor` refuses it and reconcile drops one. Ports keep their side, their place along it, and their distance from it (ELK puts them just outside the border) when a node is resized or keeps a user size.
- **On the canvas** (draw.io): hovering a shape shows its connection points, only where the drawn outline lies on its box: three per straight side, the side middles on round and pointed shapes, none on slanted or wavy sides (parallelogram, document bottom, cloud). Blocks show none: they connect through ports. Dropping a new connection on a point fixes that end there; dropping it on a shape's body lets it float. The ends of a selected connection can be dragged: to another point or the body of the same shape (re-anchor, layout only), or to another shape (a `reconnect` edit, keeping the other end's point).
- **Placement after an edit.** A new connection's anchors can only be set once the edit is laid out. Core's edit result now reports what it `created`, and the editor applies the anchors to that connection in the same rebuild that places dropped nodes.
- **Loose arrows** (canvas feedback item 6, 2026-12-19). A view may hold `arrows`: drawings, not structure, so they are not in the structure hash and carry over whatever reconcile does. Each end is a point, or attached to a node (with an anchor, or floating towards the other end). `fitArrows` puts attached ends where their nodes are on every layout; an end whose node is gone stays where it was. `applyIdDeltas` follows renames. The DSL never holds a loose arrow: once both ends are on parts, the editor replaces it with a connection.

## Draw order (drawing-speed round, 2026-12-20)

When shapes overlap, the user chooses which one is on top: To Front, To Back, Bring Forward, Send Backward (draw.io). Like sizes and anchors, this is a layout fact. It lives in the sidecar, and the text does not change.

- **Stored as `view.order`.** Once the user has changed the order, it lists every node of the view back to front, in paint order, with each container right before its contents. A part therefore always stays above its own container, and a container's contents move with it. The user reorders siblings only, one or several at a time; selected siblings keep their order among themselves. A view the user never reordered has no `order` and is drawn in text order.
- **Kept by the layout, not re-derived by the viewer.** `keepOrder` runs after every layout: nodes that are gone leave the list, and new nodes go on top of their siblings, as in draw.io. Renames and moves follow through `applyIdDeltas`. Re-layout keeps the order, because the order is a choice, not a position. The viewer only ranks nodes by their place in the list, so it shares the layout's types but none of its code (the layer rule).
- **On the canvas,** containers stay below the connection lines and parts stay above them, each in draw order. A part can't be sent behind a container that is not its own; draw.io allows that, but it would hide the part under the container's fill.
- `reorderNodes` returns the same sidecar when nothing moves, so an order that changes nothing adds no undo step (ADR-0023).

## Quick add placement (#19, 2026-12-20)

A part added from a quick-add arrow is pinned like any created part: the edit carries its position and the new connection's two anchors, so the layout neither moves it nor reroutes around a guess. The spot is `quickSpot` in the editor: the source's size, a 60 px gap on that side, centred on the source's other axis, and stepped along that side past overlapping siblings. Dropped on empty canvas, it is centred on the drop point and only its source anchor is set.

## Only what an edit made larger pushes (editor test, 2026-12-23)

Pushing unpinned siblings apart on every rebuild made blocks jump on edits that had nothing to do with them. Now an edit makes room only for what it made larger:

- Shapes that overlapped before the edit stay as they are, as in draw.io.
- A grown frame, and whatever it pushes, still clears its unpinned siblings with the usual gap.
- An element that grew with its text moves a neighbour only when it now covers it, and only while neither was placed by hand.

## Connections from a node to itself (2026-12-23)

They are drawn as a small loop over a corner of the node (`loop.ts`), as in Mermaid and D2, not by ELK or the router: the shortest way from a node to itself has no length. The loop takes the first corner clear of other nodes and other loops; ends fixed by the user stay where they are. On shapes that only touch their box mid-side (circle, diamond) it starts there. By mouse it is drawn from one connection point to another of the same node; letting go over the body draws nothing. A connection between two parts hidden in the same closed block is still left out.

## Places follow ids changed outside the canvas (editor test, 2026-12-23)

- An id changed in the text, or in a module used on other pages, keeps its place, size and bends (`follow.ts`): the old and new text are compared, and what is clearly the same part under a new id is treated as a rename.
- What a text change removes is remembered while the editor is open, so a line cut and pasted back after a pause returns to its place.
- A block whose text grows keeps its middle, not its left edge, so blocks in a column stay lined up. Blocks with ports and class boxes keep their top left.
- Tidy up arranges the connected blocks and puts loose ones apart from them.
