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
