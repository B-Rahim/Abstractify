# Pinned layout is our own reconcile step; pins are relative to their frame

ADR-0018 requires that elements a human positioned never move when the DSL changes. ELK cannot do this: its interactive options keep the order of nodes, not their coordinates, and its `fixed` algorithm fixes a whole container without avoiding overlaps. LikeC4 does not auto-place new nodes at all; D2's TALA engine does, with pins relative to their container.

So each view is laid out by a reconcile step of our own, from the deepest frame up: kept elements keep their position relative to their frame, pinned elements never move relative to their frame, new elements are placed next to their neighbours at the nearest spot free of nodes and existing lines, frames grow to fit (never shrink; a pinned frame keeps its top-left corner), and unpinned siblings that a grown frame now overlaps are pushed aside. ELK is still used for the first layout, for "Re-layout", for measuring, and for the internal arrangement of brand-new containers.

Pins are relative to their frame. When an unpinned frame is pushed aside, the pinned elements inside it go with it; that is the only way a pinned element moves. Routes of edges whose ends did not move are kept; new and changed edges need an obstacle-aware orthogonal router, which is still open. Evidence: [m2-risk-prototypes.md](../research/m2-risk-prototypes.md).
