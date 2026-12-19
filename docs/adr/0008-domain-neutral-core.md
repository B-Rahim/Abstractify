# The core is domain-neutral; domain kinds live in data-defined libraries

Users span web, backend, DevOps, embedded, FPGA/VHDL and electronics engineering. A built-in vocabulary such as service, database and queue would make the tool feel foreign to most of them. Following Lucidchart and D2, the core only provides neutral shapes and generic connections. Domain kinds (sensor, bus, IP block, service, datastore…) come from libraries: plain data files that map a kind to a shape, default style and optional default ports. Projects enable libraries in their settings and can write their own.

## Consequences

- Connections carry a free-form `type` attribute (for example "SPI" or "REST") instead of typed connections. There's no strict type checking in the MVP.
- The MVP ships at least two sample libraries from different domains to prove the tool is neutral.
- Every design proposal is checked for single-domain bias.
