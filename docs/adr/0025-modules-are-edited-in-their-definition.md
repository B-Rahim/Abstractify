# Modules are edited in their definition, and Make module creates one

A module is written once and placed as many instances (ADR-0007). The parts of an instance are copies of the module's parts. Editing them through one instance has to mean editing the module, which changes every instance. Vivado and Figma both work this way: opening an instance opens the module or main component, and a change there shows everywhere.

Until now the canvas could open an instance, but its parts could not be edited: the edit engine refused them ("edit the module instead"), and nothing on the canvas led to the module. A module could only be made by writing it in the text.

- **Every module has a view in the file that defines it.** The build gives each diagram its module definitions apart from its own elements (`definitions`, `definitionConnections`). Each one is an element named after the module (`RadioLink`) with `definition: true`, whose children are the module's parts (`RadioLink.tx`) and whose connections end on its ports (`RadioLink.uart`). A file of modules only is a diagram too, with its modules as its pages. A diagram's top level does not show the modules defined beside it.
- **Opening an instance opens its module** (double-click, Enter, the right-click menu's Open module). A banner says which module it is and how many instances the change will reach. The view is a normal editing view: add, connect, rename, restyle, delete, with one undo history.
- **The edit engine edits a module's definition like a container**, in the file that defines it. Its parts stay inside it: moving one out or connecting it to the outside is refused, since a module is self-contained (connections go through its ports). The module itself (its name, label, ports) is changed in the text for now.
- **Make module** (right-click a shape or container): the element becomes an instance of a new module `module Name "Label" { }` at the end of the same file, keeping its id, label and attributes. Its parts and the connections between them move into the module. A connection that crosses its border is split at a new port (`ui_in`, `store_out`, `bus_io`, after the part it reaches and the direction), so nothing outside breaks. The name comes from the label (`Mobile app` → `MobileApp`), numbered when taken. The canvas then opens the module.
- **A module's frame looks like a place to put things** (2026-12-20): in its own view it is at least 360 × 240, even when empty, and an empty one says "Drop shapes here, or double-click to add one". Double-clicking inside the frame a view shows adds a shape there.
- **Frames grow on every side** (2026-12-20): a part dragged past a frame's left or top edge stays where it was dropped and the frame grows to hold it, as it already did to the right and down (draw.io). Nothing else moves, so a view may reach into negative coordinates. A top-level node is still kept at 0 or more.
- **Layout:** a module's layout is kept in its file's sidecar, under the module's name, shared by every instance. An instance's own drill-in view stays as it was and still works.

## Considered options

- **Edit an instance's parts in place, writing the change into the module.** Rejected: the layout and the mental model would belong to one instance while the change reaches all of them, and an instance view mixes outside stubs with the module's inside.
- **Make module writes the module into a separate `modules.abs`.** Rejected for now: one edit then changes two files, and undo is per file (ADR-0023). The module can be moved to another file in the text; modules are project-wide (ADR-0007).
- **Ask for the module name in a dialog.** Rejected: the name follows the label, as an element's id does (draw.io asks nothing), and can be changed in the text.
