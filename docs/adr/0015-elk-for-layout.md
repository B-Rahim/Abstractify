# ELK (elkjs) for automatic layout

Hierarchy with ports is the core use case. ELK natively lays out nested containers with ports on their borders and does orthogonal routing. Graphviz (LikeC4's choice) handles clusters but ports poorly, and dagre handles neither well. ELK runs in the browser and in Node, which fits ADR-0013.

## Consequences

Mixing pinned positions with automatic placement of new elements inside nested containers is not something ELK does out of the box. It's one of the three risks to prototype before building the editor.

ELK does not wrap nodes that no line joins when it lays out nested frames in one pass (`INCLUDE_CHILDREN`): a page of separate classes became one row too wide to read. So when a level has more than three of them, they are set in rows first, in the order they are written, and given to ELK as one box, below or beside what is connected. This is used only where it lets the view be shown larger. A stored layout is not touched: Re-layout applies it to an existing page.
