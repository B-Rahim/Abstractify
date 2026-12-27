# Abstractify

Abstractify is a diagramming tool for engineers of any discipline. People draw on a canvas, agents write a text DSL, and both edit the same files. Hierarchical drill-down hides complexity until the reader asks for it.

## Files and project

**Project**:
A folder of diagram files, library files and a project settings file, usually kept in a docs Git repo.
_Avoid_: Workspace, model

**Diagram file**:
A DSL file whose top-level elements form one diagram. The file is the diagram: there is no wrapper block.
_Avoid_: Document, sheet, page

**Layout sidecar**:
The tool-managed file next to a diagram file that stores positions, sizes, port placement, connection bends and attachment points. It never stores structure.
_Avoid_: Positions file, layout JSON

**Canonical form**:
The single formatting of a DSL file that the formatter produces. Every save puts files in canonical form.
_Avoid_: Pretty-printed, normalized

## Structure

**Element**:
Anything declared with `id = kind "Label"`: a shape, a container or an instance.
_Avoid_: Node, box, block, object

**Kind**:
The type that follows `=` in a declaration. It's either a core shape, a library kind or a module.
_Avoid_: Type (in prose), class, category

**Core shape**:
A domain-neutral geometry that is always available, such as rectangle, circle, cylinder or hexagon.
_Avoid_: Primitive, basic shape

**Library**:
A data file that defines domain kinds (for example embedded, software, FPGA, electronics) by mapping each to a shape, default style and optional default ports.
_Avoid_: Shape pack, stencil, plugin, specification

**Container**:
Any element that has a body containing other elements. A container is either expanded or collapsed.
_Avoid_: Group, subsystem, hierarchy block, frame, cluster

**Lane**:
A column of a flowchart page that holds the steps one person or system does. Lanes stand side by side at the top level and are always open.
_Avoid_: Swimlane, pool, column

**Entity**:
A table of an entity page, with one row for each column and marks for its keys. Lines between entities say how many of one belong to the other.
_Avoid_: Model, record

**Link table**:
An entity that joins two others which each have many of the other. Drawn with a double line under its name.
_Avoid_: Junction table, associative entity, join table

**Expanded**:
The display state in which a container's children are drawn inline inside its frame.
_Avoid_: Open, ungrouped

**Collapsed**:
The display state in which a container is drawn as a single block with ports where connections cross its border. Readers drill in to see inside.
_Avoid_: Closed, folded, minimized

**Module**:
A reusable, named container definition with explicit ports. It's defined once and placed as instances.
_Avoid_: Component, template, symbol, master

**Instance**:
An element whose kind is a module. Editing inside an instance edits the module.
_Avoid_: Copy, reference, usage

**Detach**:
Turning an instance into a private container, or a tag's style into inline style, so it can change on its own.
_Avoid_: Unlink, unbind, flatten

**Port**:
A named connection point on a module's border, declared with `port`.
_Avoid_: Pin, terminal, interface

**Inferred port**:
A connection point the tool creates where a connection crosses a collapsed container's border. It is never written in the DSL.
_Avoid_: Implicit port, auto port

**Connection**:
A link between two elements or ports, written with `->`, `<-`, `<->` or `--`, with an optional name, label and attributes.
_Avoid_: Edge, link, arrow, relationship, wire

**Path**:
The dotted address of an element from its file's top level, such as `node.pwr.batt`. It's the element's stable identity.
_Avoid_: Fully qualified name, FQN, ID path

**Label**:
The display text of an element or connection. It defaults to the id.
_Avoid_: Title, name, caption

## Appearance and data

**Tag**:
A name attached to elements. It drives shared styling, viewer filtering and meaning.
_Avoid_: Class, category, label

**Style**:
Visual properties such as fill, stroke and font. They come from the kind, from tags, or inline on one element (inline wins).
_Avoid_: Format, theme (a theme is a project-wide set of tag styles)

**Theme**:
The project-wide file of tag styles. A diagram file can override it.
_Avoid_: Stylesheet, skin

**Metadata**:
Free key/value data on an element, kept in a dedicated `metadata { }` block so it never clashes with built-in attributes.
_Avoid_: Properties, custom fields, tags

## Editing and reading

**Pinned**:
An element whose position a human set. Pinned elements never move automatically. Only Re-layout moves them.
_Avoid_: Locked, fixed

**Provenance**:
For each item on the canvas, the DSL statement(s) that produced it. It tells a canvas edit exactly where to write.
_Avoid_: Source map, origin

**Drill-down**:
Opening a collapsed container to view its contents as a diagram of their own. Breadcrumbs lead back up.
_Avoid_: Zoom in, step into, descend

**Expand**:
Opening a collapsed container where it is, in the diagram it sits in; its neighbors move aside. The opposite is **collapse**. In the viewer nothing of it is saved.
_Avoid_: Peek, unfold, preview

**Presentation**:
Walking through a page full screen, one step at a time. A step is a whole level, a shape or a sequence's message; what it is about is lit, the rest dimmed.
_Avoid_: Slides, tour, demo mode

**Focus highlight**:
In the viewer, graying out everything except one element, its direct connections and their other ends.
_Avoid_: Spotlight, isolate, dim mode
