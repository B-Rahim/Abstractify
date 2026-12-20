# The core is domain-neutral; domain kinds live in data-defined libraries

Users span web, backend, DevOps, embedded, FPGA/VHDL and electronics engineering. A built-in vocabulary such as service, database and queue would make the tool feel foreign to most of them. Following Lucidchart and D2, the core only provides neutral shapes and generic connections. Domain kinds (sensor, bus, IP block, service, datastore…) come from libraries: plain data files that map a kind to a shape, default style and optional default ports. Projects enable libraries in their settings and can write their own.

## Consequences

- Connections carry a free-form `type` attribute (for example "SPI" or "REST") instead of typed connections. There's no strict type checking in the MVP.
- The MVP ships at least two sample libraries from different domains to prove the tool is neutral.
- Every design proposal is checked for single-domain bias.

## As built: two palettes of core shapes (2026-12-20)

The core shapes follow draw.io's palettes. General holds the everyday shapes. Advanced holds its neutral symbols: flowchart forms (manual input, loop limit, off-page connector, delay, display, tape data), block arrows, cross, corner, tee, and the or, sum, sort, collate and switch symbols. They are core kinds like the others (`ADVANCED_SHAPES` in `packages/core/src/kinds.ts`), written with their names (`b = arrow-right "Next"`), and a library kind may use them as its shape.

The editor's palette and its Kind list offer core shapes only. Library kinds and modules repeat those looks with a domain meaning, so listing them again there was noise; they stay reachable through the double-click picker, and an element of such a kind shows it as its current kind.

## Update: no built-in libraries (2026-12-20)

The two sample libraries (`software`, `hardware`) are gone. Each of their kinds was a core shape plus a colour, so they repeated the palette with a domain name, which is the bias this ADR rules out. Nothing domain-specific ships with the tool now. A project gives meaning with tags styled in its own `styles { }` block, as the corpus does (`tags: [sensor]`, `tag sensor { fill: …, stroke: … }`). A project can still write its own library, so the mechanism stays, but the earlier consequence "the MVP ships at least two sample libraries" no longer holds.

