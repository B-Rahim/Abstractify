# One container concept with two display states, instead of separate groups and modules

Users wanted draw.io-style groups (a frame around boxes, everything visible) *and* Vivado-style hierarchy (a block you drill into). Rather than two concepts, any element with a body is a container, and `collapsed: true` switches it from an expanded frame to a single block with ports that readers drill into. Complexity can then be hidden gradually: draw everything flat, then collapse parts as the design matures, without restructuring the DSL.

The collapsed state is a DSL attribute rather than a layout setting, so authors, including agents documenting legacy code top-down, decide how a diagram first opens. Plain containers default to expanded; module instances default to collapsed.

## Consequences

Expanding a container in place needs space. See ADR-0011.

## An empty container is a frame (2026-12-23)

An open `container` is drawn as a frame even with nothing in it, at least 200 x 140, so shapes can be dropped into it (draw.io). It has no level of its own to open until it has a part, and keeps its size when its last part leaves. Other kinds become a frame with their first part, as before.
