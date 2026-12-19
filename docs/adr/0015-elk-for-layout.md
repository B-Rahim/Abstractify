# ELK (elkjs) for automatic layout

Hierarchy with ports is the core use case. ELK natively lays out nested containers with ports on their borders and does orthogonal routing. Graphviz (LikeC4's choice) handles clusters but ports poorly, and dagre handles neither well. ELK runs in the browser and in Node, which fits ADR-0013.

## Consequences

Mixing pinned positions with automatic placement of new elements inside nested containers is not something ELK does out of the box. It's one of the three risks to prototype before building the editor.
