# Expanding in place: the editor pushes neighbors, the viewer shows an overlay peek

An expanded container is bigger than its collapsed block, so expanding it in place would overlap its neighbors. Options were to push neighbors away (A), show the contents as a floating overlay (B), or use A in the editor and B in the viewer (C). We chose C:

- authors get a real rearrangement they control, saved to the layout sidecar;
- readers get a quick peek that never scrambles the picture they're reading.

## Consequences

The editor half is done in [ADR-0032](./0032-open-in-place.md). Before that: stable neighbor pushing is hard, so it's deferred after the MVP. In the MVP editor, expanding just grows the container, and the author tidies up by hand or with Re-layout.
