# Ports are inferred for plain containers and explicit for modules

Vivado-style explicit ports make each level read on its own, but they cost writing effort for every container. Direct connections (`a -> b.inner.x`) are fast to write but leave a container's interface implicit. We do both:

- Plain containers accept direct connections across their borders, and the tool infers one port per border crossed.
- Modules must declare their ports, because a reusable definition needs a stable interface. `check` rejects connections into a module's internals that don't go through a declared port.

Ports have no required direction (in/out) or side. Users asked to keep that flexibility, and port placement is stored in the layout sidecar like positions.
