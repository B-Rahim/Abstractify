# A line to a block inside a module goes through a port

An opened module shows its blocks, so people draw lines to them. The editor refused ("is part of module…; edit the module instead"), which is correct for the DSL (modules connect only through declared ports, ADR-0006) and useless to the person drawing. Now the drop is accepted and the editor does the port work.

- **A port already leads to that block**, in the direction of the line: the line uses it. When several do, a short list asks which one, with "A new port" as the last choice.
- **No port does:** one is added to the module and linked to the block, named as Make module names them (`ant_in`, labelled "Antenna"). Every copy of the module has it; a message on the canvas says so.
- **A module inside a module:** the same, one level at a time from the inside out.
- **Both ends in the same copy:** nothing is drawn. The line belongs in the module, and the message offers to open its page.

The same holds for moving a line's end and for attaching a loose arrow.

## How

`throughPorts` (`packages/core/src/through-ports.ts`) only plans: the ends to write, and the edits to make first in the files that define the modules (`addPort`, then `connect`). `EditorModel.edit` takes those as `setup`: all or nothing, saved before the file that needs them, and one undo step. An undo step (ADR-0023) can therefore hold several files, and a change to any of them from outside drops it.

## Consequences

- A port that carries the other direction is not used, so a module can end up with an in and an out port for one block, as Make module makes them.
- Drawing a line in one diagram can change a module file. The message is there because that reaches further than what was drawn.
- The engine still refuses a plain `connect` to a part of an instance: text and tools get the same rule as before.
