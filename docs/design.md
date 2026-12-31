# Abstractify: design

> Status: agreed in the requirements brainstorm of 2026-12-19. Vocabulary is defined in [GLOSSARY.md](../GLOSSARY.md); the reasoning behind each major decision is in [docs/adr/](./adr/).

## Problem statement

Engineers need diagrams of the systems they build. They use them to think through a design, to have it reviewed before building, and to understand systems nobody documented. Today they choose between two families of tools, and each fails part of the job:

- **Canvas tools** (draw.io, Lucidchart, Excalidraw) are pleasant for drawing by hand. But diagrams live outside the code repo, can't be written or reviewed as text, and AI agents can't produce or edit them reliably.
- **Diagram-as-code tools** (D2, Mermaid, PlantUML, Structurizr, LikeC4) work well with Git and agents. But they throw away hand arrangement, are awkward for people who think visually, and turn large systems into one unreadable picture.

Neither family handles **hierarchy** well. In the FPGA tool Vivado, you double-click a block to see its internals, and each level stays readable. Diagram tools mostly lack that, so complex systems become either one huge diagram or many disconnected ones.

AI agents make this urgent. Developers want an agent to **show the design before writing code**, and to **document legacy code** that has no diagrams. Both need a text format an agent writes reliably, a view humans can read and navigate, and an editor humans can correct by hand.

## Solution

Abstractify is a domain-neutral diagram tool for engineers of every discipline: web, backend, DevOps, embedded, FPGA/VHDL, electronics. It has three parts that share one set of files in a Git repo:

1. **A declarative text DSL.** Agents write it and humans can edit it. It's the single source of truth for structure, and positions live in a tool-managed layout sidecar next to each file.
2. **A browser editor** served by a local CLI. People draw on a canvas with draw.io-level styling freedom, and every canvas edit is written back into the DSL. A closable split panel shows the DSL updating live in both directions.
3. **A self-contained HTML viewer** exported by the CLI. Readers navigate the hierarchy, expand blocks in place and focus on one element's connections, all without a server.

The defining feature is **hierarchy**. Any element can contain others. A container is shown either expanded (a frame around its children, like a draw.io group) or collapsed (a single block with ports where connections cross its border, which readers drill into, like Vivado). Reusable **modules** with explicit ports can be defined once and placed as many **instances**.

The design repeatedly borrows from existing tools and avoids their known traps. Each decision below notes its source.

## User stories

### Drawing by hand (architects and engineers)

1. As an architect, I want to drag shapes from a searchable library onto a canvas, so that I can sketch a system quickly.
2. As an architect, I want to double-click empty canvas and pick a kind from a search box, so that I can add elements without leaving the canvas.
3. As an architect, I want to drag from one element to another to connect them, so that drawing connections feels like draw.io.
4. As an architect, I want to style any element freely (fill, border, font, size, text color, alignment) from a right-hand panel, so that diagrams look the way I want.
5. As an architect, I want to draw a box around other boxes to group them, so that related parts read as a unit.
6. As an architect, I want to collapse a group into a single block, so that I can hide detail once a part of the design is settled.
7. As an architect, I want to double-click a collapsed block to open its internals, and use breadcrumbs to go back up, so that each level of the design stays readable.
8. As an architect, I want connections that cross a collapsed block's border to show as ports on that block, so that the parent level still shows what connects to what.
9. As an architect, I want to define a reusable module once and place it in several diagrams, so that shared parts are documented once.
10. As an architect, I want to detach one instance into a private copy, so that one placement can differ from the others.
11. As an architect, I want to see the DSL update live next to the canvas, and edit either side, so that I can work visually or in text as it suits me.
12. As an architect, I want one undo history across canvas and text, so that Ctrl+Z always does what I expect.
13. As an architect, I want validation problems listed and linked to the canvas and the text, so that I can fix mistakes quickly.

### Agents planning and documenting

14. As a developer, I want my AI agent to write a diagram of the design it intends to build, so that I can review the architecture before any code exists.
15. As a developer, I want my agent to document a legacy codebase as a hierarchy, with a short top level and one deeper diagram per subsystem, so that undocumented code becomes understandable.
16. As an agent, I want a concise DSL guide written for agents, so that I write valid diagrams on the first try.
17. As an agent, I want `check` errors that name the problem and suggest a fix ("unknown kind `sensr`, did you mean `sensor`?"), so that I can correct myself without human help.
18. As an agent, I want undeclared references to be errors, so that my typos fail loudly instead of creating stray boxes.
19. As a developer, I want my hand arrangement to survive when an agent adds elements, so that my layout work isn't lost.

### Reading and presenting

20. As a reviewer, I want to open one HTML file in any browser and navigate the whole hierarchy, so that I can read diagrams without installing anything.
21. As a reviewer, I want to click an element and have everything unrelated grayed out, so that I can follow its connections.
22. As a reviewer, I want to expand a collapsed block where it is, and collapse it again, so that I see how its inside connects to the rest.
23. As a reviewer, I want to click an element to see its description, technology and metadata, so that the diagram carries detail without clutter.
24. As a reviewer, I want to search for an element by name, so that I can find it in a large system.

### Any discipline

25. As an embedded, FPGA or electronics engineer, I want element kinds from my domain (sensor, bus, IP block, regulator), so that the tool doesn't feel built only for web developers.
26. As a team, we want to define our own libraries of kinds and our own theme, so that diagrams follow our conventions.

## Implementation decisions

### Layers

- **The packages are layers, and each uses only those below it:** `core` (DSL: parse, model, text edits) ← `layout` (positions, sizes, routes, sidecar) ← `viewer` (drawing on the canvas) ← `editor` (connects them) ← `cli`. The viewer shares the layout's output types, only through `viewer/src/data.ts`, and runs its code for one thing, expanding in place, only through `viewer/src/expand.ts` ([ADR-0011](./adr/0011-expand-in-place-push-vs-peek.md)). A bug or change in one layer stays there, and each layer is tested on its own. `packages/core/test/layer-boundaries.test.ts` fails on any import that crosses these lines or isn't declared.

### Model and files

- **The DSL is the source of truth; the canvas writes back to it** ([ADR-0001](./adr/0001-dsl-is-the-source-of-truth.md)). Positions, sizes, port placement, connection bends and attachment points live in a **layout sidecar** next to each diagram file. Moving a box changes only the sidecar, so DSL diffs show structural changes only.
- **The tool owns formatting** ([ADR-0002](./adr/0002-tool-owns-canonical-formatting.md)). There's one canonical form, comments attach to the next statement, chains are expanded into one connection per line, and each connection lives in the smallest container that holds both of its ends.
- **The DSL is strictly declarative** ([ADR-0003](./adr/0003-strictly-declarative-dsl.md)). References are allowed (modules, tags, library kinds). Constructs that generate items or substitute values are not (loops, wildcards, variables). Provenance is tracked from day one.
- **A project is a folder**: diagram files, module files, library files, a theme, and `abstractify.yml` (project name, root diagram, enabled libraries, settings). Modules and library kinds are visible project-wide, with no imports; elements are local to their file and container ([ADR-0007](./adr/0007-project-wide-modules-no-imports.md)).
- **A file is the diagram.** There's no wrapper block, just an optional `title:` at the top. A file can hold top-level elements, `module` definitions, or both.

### DSL syntax

The base form, adopted after comparing Mermaid, Graphviz, PlantUML, D2, Structurizr and LikeC4 ([ADR-0004](./adr/0004-id-equals-kind-syntax.md)):

```
title: "Smart irrigation system"

node = container "Field node" {
  description: "Solar-powered unit, one per field zone"

  mcu   = rectangle "Controller"  { tech: "ESP32" }
  soil  = sensor    "Soil moisture"
  valve = actuator  "Water valve"
  pwr   = container "Power" {
    collapsed: true
    panel = rectangle "Solar panel"
    batt  = rectangle "Battery"
    panel -> batt
  }

  soil -> mcu "ADC"
  mcu -> valve "GPIO"
  pwr.batt -> mcu "3.3V"
}

radio = RadioLink "LoRa link"

backend = container "Cloud backend" {
  api  = service   "Ingest API"   { tech: "Go" }
  db   = datastore "Telemetry DB" { tech: "TimescaleDB", tags: [critical] }
  rule = service   "Rules engine"
  api -> db
  rule -> db "reads"
}

farmer = person "Farmer"
app    = rectangle "Mobile app"

node.mcu <-> radio.uart "UART"
radio.rf -> backend.api "LoRaWAN" { style: { stroke-dash: 4 } }
farmer -> app
app -> backend.api "HTTPS"

styles {
  tag critical { stroke-width: 3 }
}
```

A module, defined in any file of the project:

```
module RadioLink "Radio link" {
  port uart "UART in"
  port rf   "RF out"

  tx  = rectangle "Transceiver"
  ant = circle    "Antenna"

  uart -> tx
  tx -> ant
  ant -> rf
}
```

A library:

```
library embedded "Embedded systems" {
  kind sensor   "Sensor"   { shape: rectangle, icon: "sensor" }
  kind actuator "Actuator" { shape: rectangle, icon: "motor" }
  kind bus      "Bus"      { shape: hexagon }
}
```

Rules:

- **Declarations:** `id = kind "Label" { ... }`. The label is optional and defaults to the id. Every element must be declared, and duplicates are errors.
- **Kinds** are core shapes, library kinds or modules, all used the same way. If two enabled libraries define the same kind name, it's qualified as `library.kind`.
- **Paths:** ids are local to their container. The full dotted path (`node.pwr.batt`) is the element's stable identity, used by the layout sidecar and, later, by sequence diagrams.
- **Containers:** any element with a body. `container` is the neutral frame kind. `collapsed: true` defaults to off for plain containers and on for instances ([ADR-0005](./adr/0005-single-container-concept.md)).
- **Connections:** `->`, `<-`, `<->`, `--` (undirected). A label, attributes, and a free-form `type` (for example "SPI" or "REST"). An optional name, `bus1 = a -> b`. There are no index references.
- **Class diagrams** ([ADR-0026](./adr/0026-class-members-and-relations.md)): a class box's `fields` and `methods` are lists of strings; a connection's `relation` (inheritance, realization, composition, aggregation, dependency, association) sets its heads and line; `from-label` and `to-label` put a multiplicity by each end.
- **Entity diagrams** ([ADR-0044](./adr/0044-entity-diagrams.md)): `entity` and `link-table` boxes whose `fields` can end in `PK`, `FK` or `UK`; the relations `one-to-many`, `one-to-one` and `many-to-many` draw crow's feet; `check` warns about a foreign key without its line.
- **Sequence diagrams** ([ADR-0027](./adr/0027-sequence-diagrams.md)): a `sequence` element, written in time order; its elements are participants, its connections messages (`message: call | return | async`); fragments `alt`/`opt`/`loop`/`par`/`break`/`critical` with `case` parts; laid out by time, not ELK.
- **Ports:** inferred where connections cross plain container borders. Explicit `port` declarations are required on modules. No required direction or side ([ADR-0006](./adr/0006-inferred-and-explicit-ports.md)).
- **Built-in attributes:** `description` (`"""` for multi-line), `tech`, `link`, `tooltip`, `collapsed`, `tags`, `style`. Anything else goes in `metadata { }` ([ADR-0009](./adr/0009-custom-attributes-in-metadata-block.md)).
- **Styling:** tags with `styles { tag x { ... } }` rules in the project theme, which files can override. Inline `style { }` wins. Style keys reuse D2's names: `fill`, `stroke`, `stroke-width`, `stroke-dash`, `border-radius`, `opacity`, `shadow`, `font`, `font-size`, `font-color`, `bold`, `italic`, `underline` ([ADR-0010](./adr/0010-tags-drive-shared-styling.md)).
- **Comments:** `#`. Labels are always quoted. Braces delimit blocks; indentation has no meaning.
- **Canonical body order:** attributes, elements, connections, styles.

### Domain neutrality

The core offers neutral shapes only, in draw.io's two palettes. General: rectangle, rounded rectangle, circle/oval, diamond, hexagon, cylinder, parallelogram, document, cloud, person, package, queue. Advanced (added 2026-12-20): manual input, loop limit, off-page connector, delay, display, tape data, arrows (left, right, up, down, double, vertical double), cross, corner, tee, or, sum, sort, collate, switch. Nothing domain-specific is built in: a project gives meaning with tags and its own tag styles, or writes its own library ([ADR-0008](./adr/0008-domain-neutral-core.md)). Connections stay generic.

### Editor

Screen layout, borrowing from draw.io, Figma, Vivado and VS Code:

- **Look** ([ADR-0034](./adr/0034-editor-look.md)): grey frame, one green accent, and a light canvas unless View > Dark canvas is on. The frame's theme (System, Light, Dark) is in the View menu; the top bar has a button for each of the two; both are kept in the browser.
- **Top bar:** menus, undo and redo, and search (Ctrl+F, also Ctrl+K). **Help** lists every shortcut (F1). **Above the canvas:** the levels down to the open one, an arrow to go up, and a double arrow to go into a block of this level. **Status bar:** pointer, grid, selection, saving, problems, DSL text and zoom.
- **Left:** a files and hierarchy tree (Vivado hierarchy pane, Figma layers) and a library of the core shapes: the General palette, then a folded Advanced one (draw.io). The properties panel's Kind list offers the same two groups; the double-click picker lists the same shapes. A kind from a project library or a module shows in the Kind list only as the element's current kind.
- **Center:** the canvas.
- **Right:** a properties panel with label, kind, tags, description, metadata, and a full Style section visible by default (draw.io).
- **Bottom:** a closable, resizable panel (Ctrl+J) with the DSL text (Monaco) and the Problems list, as in VS Code. The text is parsed by `core` in the page (ADR-0022); a language server (completion, go to definition) is later.

Behavior:

- **Creating elements:** drag from the library, double-click for a quick picker, and (after the MVP) hover arrows that create a connected element (draw.io).
- **Connecting:** drag onto a target. Attachment is floating by default and fixed when dropped on a specific point; both are stored in the sidecar. Dropping on a collapsed container creates an inferred port. Dropping on a block inside a module goes through the module's port that leads there, or a new one ([ADR-0033](./adr/0033-lines-into-modules.md)).
- **Routing:** automatic orthogonal routing (the default line style, a project setting) that avoids shapes. Manual bends are saved in the sidecar and reset by Re-layout.
  - Done (#22, 2026-12-20, [ADR-0024](./adr/0024-hand-shaped-routes-kept-as-bends.md)): a selected connection shows a handle in the middle of each segment. Dragging one slides that segment sideways, and the route is drawn live (with the grid on, it lands on a grid line). A segment touching a box gets a short jog, so the end stays put. When a box moves, only the stretch from it to the nearest bend is routed again. Reset route in the connection's right-click menu goes back to automatic.
- **Containers:** Ctrl+G wraps a selection. Dragging an element into or out of a container re-parents it and updates every reference to its path. Ungroup lifts the children up one level. A button outside the top right corner toggles `collapsed` in the DSL ([ADR-0032](./adr/0032-open-in-place.md)). Double-click drills in, with outside connections shown as labeled stubs on the frame. A container's children have one set of relative positions, shared by the expanded view and the drill-in view.
- **Instances** show a "used N×" badge and warn when the module they edit is used elsewhere.
  - Done (2026-12-20, [ADR-0025](./adr/0025-modules-are-edited-in-their-definition.md)): opening an instance opens its module, in the file that defines it, where its parts are edited like any container's. A banner names the module and says how many instances the change reaches. Make module (right-click a shape or container) turns the element into an instance of a new module holding its parts, at the end of the file; connections across its border go through new ports. A file of modules only is shown as a diagram whose pages are its modules. A module's frame is roomy even when empty (with a hint to drop or double-click shapes in), and frames grow on every side to hold a part dragged past them.
- **Tidiness:** smart guides and spacing hints, optional grid snap, align/distribute, Tidy up selection, and Arrange page for a whole page ([ADR-0043](./adr/0043-drawing-flowcharts.md)).
  - Done (#23 part 1, 2026-12-20): while shapes are dragged, their box snaps to other shapes' edges and centres within 6 screen px, and guide lines show what it lines up with (`snapBox` in the viewer). Frames around the dragged shapes are not lined up with. Since 2026-12-22 the box first snaps to where one of its connections becomes a straight line (`linksOf`), whatever points its ends are on; this wins over the other guides. Ends that still miss each other by a pixel at most (the middles of an odd and an even box) are joined by a straight line (`unjog` in the router).
  - The grid (22 px, the background's spacing) is optional: a button in the canvas's tool strip or Ctrl+Shift+G (draw.io) turns it on, and the background shows lines while it is on. A guide wins over the grid on its axis. The setting is kept in the browser.
  - Holding Alt while dragging places freely (draw.io).
  - Done (#23 part 2, 2026-12-20):
    - Spacing hints: a dragged shape also snaps to an even spacing with the shapes level with it, halfway between its neighbours or repeating the gap its neighbour already has. The gaps are drawn as measures.
    - Resizing snaps the edge being dragged to other shapes' lines or the grid (`snapResize`), never below the minimum size.
    - Align (left, centres, right, tops, middles, bottoms), distribute (equal space between, the ends staying) and Tidy up (Figma: even rows and columns at the median gap the selection already has, or 40 px) for two or more shapes: an Arrange bar in the properties panel, the right-click menu, Alt+Shift+L/C/R/T/M/B (draw.io), Alt+Shift+H/V and Ctrl+Alt+T (Figma). Each is one layout edit, so one undo step (`arrangeMoves` in the layout package). A shape inside another selected shape goes with it.
- **Consistency helpers:** copy/paste style, create tag style from this, override indicators with reset, select all of a kind or tag.
- **Sync:** every canvas edit is a text change, and the undo history is shared. While the DSL is invalid, the canvas shows the last valid state with a banner and canvas editing pauses. The editor watches files and reloads external changes, and saves on every change.
- **Problems panel:** `check` errors, each linked to the canvas element and the DSL line. Clicking one selects it in the text and selects its element on the canvas; the element selected on the canvas is marked in the text.
- **Keyboard and menu (drawing-speed round, 2026-12-20):**
  - Arrow keys nudge the selection by 1 px, Shift+arrow by 10 px.
  - Typing on one selected shape starts editing its label with that character (draw.io). V and H switch tools only when no single shape is selected.
  - Ctrl+click (draw.io, Windows; Cmd on a Mac) or Shift+click adds a shape to the selection, or takes it out. Ctrl+A selects all.
  - Draw order: Ctrl+Shift+F and Ctrl+Shift+B (draw.io), Ctrl+] and Ctrl+[ (Figma).
  - A right-click menu on shapes, connections, loose arrows and empty canvas, with each command's shortcut. Draw order is kept in the sidecar ([ADR-0021](./adr/0021-pinned-layout-by-reconcile.md), "Draw order").
- **Quick add (#19, 2026-12-20):** in the Select tool, hovering a part shows four arrows beside it (draw.io).
  - Click one: a picker of the part's own kind and the core shapes (draw.io; until 2026-12-24 a click added a copy at once and the picker opened on resting there, which the user did not find). It stays until a shape is picked, or a click elsewhere or Escape closes it. The own kind comes first, so Enter adds a copy.
  - The chosen one goes beside the part on that side, lined up a 60 px gap away, connected from it. If a sibling is in the way, it goes further along that side.
  - Drag one onto a shape: a connection. Drag it onto empty canvas: the same picker opens there (Lucidchart), and the chosen part is centred on that spot.
  - Each is one text edit (`addElement` + `connect`) with its placement and its anchors (the facing sides' middles), so one undo step. The arrows keep their size on screen at any zoom. Module instances (connected through their ports) and frames have none.
- **Undo:** one history for canvas, layout and text, with Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z everywhere ([ADR-0023](./adr/0023-one-undo-history-of-file-snapshots.md)).
- **Agent edits** never move pinned elements. New elements are auto-placed near the elements they connect to ([ADR-0018](./adr/0018-agent-edits-never-move-pinned-elements.md)).
- **Expanding in place** pushes neighbors away, and the result is saved ([ADR-0011](./adr/0011-expand-in-place-push-vs-peek.md)); closing puts everything back exactly ([ADR-0032](./adr/0032-open-in-place.md)).

### Viewer

A single self-contained HTML file, read-only, rendered by the same components as the editor ([ADR-0016](./adr/0016-react-flow-shared-renderer.md)):

- Drill-down with breadcrumbs, pan and zoom, and search.
- Expand: a button at a collapsed container's corner opens it where it is; the neighbors move aside, and collapsing puts everything back ([ADR-0011](./adr/0011-expand-in-place-push-vs-peek.md)). The view state can be kept in the URL.
- Focus highlight: clicking an element shows it, clicking empty space clears it. Hovering changes nothing (2026-12-31). The element, its direct connections and the elements at their other ends stay lit; everything else is grayed out. Inside a collapsed container, the container lights up instead.
- Details panel: description, tech, tags, metadata, link. It opens on a click, at the right edge, and a click on empty canvas closes it. For a shape a double-click enters it waits 300 ms, so it does not come under the second click; what it would cover slides aside.

### CLI and agents

- `abstract edit` and `abstract view` (added 2026-12-22): open the editor or the read-only viewer, in a window of its own or with `--browser` in a normal tab ([ADR-0039](./adr/0039-app-window.md)). `abstract` is the short name of the command; `abstractify` does the same.
- `abstract check`: validation, with errors written for agents.
- `abstract fmt`: canonical formatting.
- `abstract export`: the self-contained HTML viewer, or pictures (PNG, SVG, PDF).
- `abstract serve`: the local server hosting the browser editor, with file watching, versioned writes and a session token ([ADR-0012](./adr/0012-local-cli-plus-browser-ui.md)).
- `abstract guide`: prints the agent-oriented DSL guide, which can also be pasted into an agent's instructions.

### Tech stack and architecture

- **TypeScript everywhere** ([ADR-0013](./adr/0013-typescript-everywhere.md)), distributed via npm and as a standalone executable ([ADR-0035](./adr/0035-standalone-executable.md)), which starts as an app ([ADR-0036](./adr/0036-start-window.md)) and has a Windows installer ([ADR-0038](./adr/0038-windows-installer.md)). It opens in a window of its own ([ADR-0039](./adr/0039-app-window.md)). An HTML export can carry the project ([ADR-0037](./adr/0037-save-and-share.md)).
- **Langium** for the parser, formatter and language server, with custom error messages ([ADR-0014](./adr/0014-langium-for-the-dsl.md)).
- **ELK (elkjs)** for layout of nested containers and ports ([ADR-0015](./adr/0015-elk-for-layout.md)).
- **React + React Flow** for rendering, shared by editor and viewer, and **Monaco** for the DSL panel ([ADR-0016](./adr/0016-react-flow-shared-renderer.md)).

Monorepo modules:

| Module | Responsibility |
|---|---|
| core | Parser, model, formatter, checker, provenance. Headless; runs anywhere. |
| layout | ELK adapter, layout sidecar read/write, pinned + auto placement. |
| render | React components for shapes, containers, ports and connections. |
| viewer | Read-only app, bundled into one self-contained HTML file. |
| editor | Canvas interactions, properties panel, DSL panel, sync. |
| cli | `check`, `fmt`, `export`, `serve`, `guide`. |

## Scope and milestones

Order rationale: [ADR-0017](./adr/0017-viewer-before-editor.md).

### Milestone 1: agents can write, humans can read

- The DSL as specified above: elements, containers, `collapsed`, connections, modules and ports, inferred ports, attributes, `metadata`, tags, styles, inline style, comments.
- The library mechanism, the neutral core shapes, and **two sample libraries from different domains** (for example software and embedded). The sample libraries were removed on 2026-12-20: they repeated the core shapes, so the corpus uses shapes and tags (ADR-0008).
- CLI `check`, `fmt`, `export`, `guide`, and a read-only `serve` with live reload.
- ELK auto-layout and the layout sidecar.
- The viewer: drill-down, breadcrumbs, pan/zoom, details, focus highlight, expand in place, search.
- The agent DSL guide.
- **A benchmark corpus:** mixed-domain reference systems (for example an embedded board, a web backend, an FPGA pipeline, a data platform), each written in Abstractify, D2, Mermaid and LikeC4 for side-by-side comparison.
- **A throwaway two-way-sync prototype.**

### Milestone 2: humans can draw

*Done 2026-12-20, tagged `v0.2.0-m2`. Beyond the six slices below, M2 also gained a drawing-speed round (hover quick-add, guides and snap, type to rename, nudge, draw order, right-click menu), manual bends, loose arrows, draw.io's advanced shapes, a theme switch, and editing modules in their definition (ADR-0024, ADR-0025).*

- Canvas create (library drag, double-click picker), connect (floating), move, resize, delete.
- Rename and re-parent, with references updated.
- Drill-down, explorer tree, collapse toggle.
- Properties panel with the full Style section.
- The two-way DSL panel, unified undo, problems panel.
- Pinned positions and auto-placement of agent-added elements.

**Milestone 2 slices** (planned 2026-12-19, after the risk prototypes; each slice is a branch, reviewed and tested, merged with a demo where marked):

1. **Edit operations in `core`**: add, connect, set/unset attribute, rename, move, delete, collapse, as in [ADR-0020](./adr/0020-canvas-edits-splice-then-reprint.md), with ID deltas and round-trip tests. Also the four deferred M1 findings. *Done 2026-12-19.*
2. **Reconcile layout in `layout`**: pins relative to their frame in the sidecar, the reconcile step of [ADR-0021](./adr/0021-pinned-layout-by-reconcile.md), sizes measured without ELK, and an obstacle-aware router for new edges. A router prototype (libavoid-js against our own) comes first. *Done 2026-12-19: our own router; see ADR-0021 "As built".*
3. **Editor shell** (`packages/editor`, `abstractify serve` gains editing): file write and watch API, explorer tree, canvas with `parentId` sub-flows, drill-down, read-only properties. Demo. *Done 2026-12-19: the editor builds and lays out in the browser; the server only stores text, behind a session token and Host/Origin checks ([ADR-0022](./adr/0022-editor-runs-in-the-browser-server-stores-text.md)).*
4. **Canvas editing**: drag to move (pins), create from the library or the double-click picker, connect, delete, rename, re-parent by dropping into a frame, collapse toggle. Demo. *Done 2026-12-19: edits change the text and the layout together in the browser (`packages/editor/src/model.ts`); saves are made against the version edited from, and a conflict keeps the other writer's text. New elements take their id from their first name. Only Delete deletes; there is no undo until slice 5.*
5. **DSL panel, undo, problems**: Monaco panel synced both ways, one undo history for canvas and text, problems panel. *Done 2026-12-20: one history of file snapshots, text and layout together ([ADR-0023](./adr/0023-one-undo-history-of-file-snapshots.md)); the DSL panel is Monaco without a language server, loaded on demand, its problems shown as markers; Problems list linked to the text and the canvas.*
6. **Properties and Style section**: the full right panel writing inline `style {}`. Final M2 demo and tag. *Done 2026-12-20 (#36, #6): the right panel edits an element's label, id, kind, technology, tags, description, link, tooltip and metadata; a connection's label, type, tags, description and line; and the diagram's title. Its Style section (draw.io's Format panel) has preset swatches, fill, line, width, pattern, corners, opacity, shadow, font, size, text colour and bold/italic/underline. Each change is one DSL edit, so one undo step; a style change to several selected elements is one step too. Each style value shows where it comes from (kind, tag, or set here, with a reset); see [ADR-0010](./adr/0010-tags-drive-shared-styling.md) "As built".*

### Milestone 3: share and automate

Planned 2026-12-20, after the M2 tag. Each slice is a branch, reviewed and tested, merged with a demo.

1. **Copy, paste and duplicate** in the editor (Ctrl+C, Ctrl+V, Ctrl+D, Ctrl+X). The clipboard holds the selected elements as DSL text, with the connections between them, their tags and inline style, plus their sizes and relative positions. Pasting goes into the view on screen (at the pointer, or offset when it would cover the original), may cross containers and files, gives new ids from the names, and is one undo step. Plain DSL text copied from anywhere else pastes too, so an agent's snippet can be dropped onto the canvas. *Done 2026-12-20 (#46): `copyElements` and the `paste` edit op in core; Cut, Copy, Paste here and Duplicate in the editor's keys and right-click menu. Paste goes at the pointer, inside the frame there; without a pointer, beside the originals. A copy keeps its drawing, insides and line shapes included, and the originals stay as they are ([ADR-0051](./adr/0051-copies-keep-their-drawing.md), 2026-12-26).*
2. **MCP server for agents**: dropped on 2026-12-26 (#28), see "Out of scope".
3. **Export pictures**: SVG, PNG and PDF of one view or every view, from the CLI (`abstractify export --format`) and from an Export button in the editor. A short prototype first: how to rasterize to PNG and PDF without a browser in the CLI, with the same fonts as on screen. *Done in the editor: Export as PNG, Export as SVG and Print, which can save a PDF. Done from the CLI on 2026-12-26 with the computer's own browser ([ADR-0052](./adr/0052-pictures-from-the-command-line.md)).*

**Next slices** (decided by the user on 2026-12-22, after a look at DrillFlow, see [the notes](./research/drillflow.md)). The concrete UI of each is agreed before it is built.

- **Presentation mode** (#50): walk through a diagram one step at a time, the current shape lit and the rest dimmed. A shape with contents is followed by the steps inside it. In the editor and in the exported HTML viewer. *Done 2026-12-22: View > Present or F5, and a Present button in the export ([ADR-0031](./adr/0031-presentation-mode.md)).*
- **Import that creates levels** (#51): File > Import for Mermaid and draw.io. Subgraphs, containers and linked pages become containers that can be opened; the import then lists what could not be carried over.
- **Open in place** (#24): one click opens a container where it is, neighbours move aside, one undo restores everything ([ADR-0011](./adr/0011-expand-in-place-push-vs-peek.md)). Lines go around the opened frame. *Done 2026-12-22: [ADR-0032](./adr/0032-open-in-place.md).*
- **Templates** (#52): starters in the New page dialog, from mixed domains, each at least two levels deep.

**Shape palettes** (2026-12-20, the user's request, after draw.io's libraries and D2's shapes): the left panel offers shapes in palettes, Basic open and the others folded: Basic (the general shapes, D2's note and text), Advanced (draw.io's symbols, D2's step, callout and stored data), UML and Sequence. Tiles show pictures only; the name shows on hover and the search finds it. A shape may sit in several palettes under the name it has there (UML's "Use case" is an oval, "State" a rounded rectangle), so palettes add names, not copies (`SHAPE_CATEGORIES` in core). Sequences are laid out in time order ([ADR-0027](./adr/0027-sequence-diagrams.md)). The Flowchart palette came with flowchart pages ([ADR-0041](./adr/0041-flowcharts-and-lanes.md)). The Entities palette came with entity pages ([ADR-0044](./adr/0044-entity-diagrams.md)). A class box is filled from its fields and methods, as D2's `shape: class` ([ADR-0026](./adr/0026-class-members-and-relations.md)). Architecture (C4) and Network palettes won't be built (#49).

**Simpler lines** (2026-12-25, the user's request; [ADR-0046](./adr/0046-simpler-lines.md)): once ELK has placed the boxes, each line takes a path with fewer corners where there is one that touches nothing. Stored diagrams get it once, when next opened.

**Pages** (2026-12-20, the user's request, after draw.io's page tabs; [ADR-0028](./adr/0028-pages.md)): each diagram file is a page, listed by kind in the Pages panel, with a tab under the canvas while it is open ([ADR-0045](./adr/0045-pages-panel.md)), and add, rename, duplicate and delete. A new page asks for its kind (General, Flowchart, Class diagram, Entities, Sequence diagram) and whether to start blank or from an example; the kind is written as `page:` at the top of the file. A sequence page opens straight on its sequence, and puts what is dropped where a sequence has room for it. There is no Sequence palette: any shape dropped on a sequence is a participant; a sequence itself is made with New page. A class page puts UML on top, and each kind of page remembers its own folding.

### Later

- Copy/paste style, create tag style from this, select all of a kind or tag, multi-select editing of fields other than style. (Hover quick-add, override indicators with reset, and style for several selected elements are done.)
- Detach instance and detach style, tag filtering in the viewer, net tracing across levels.
- Sequence diagrams as views over the same elements (element paths are already stable for this).
- Comments and review, real-time collaboration, D2 import, a VS Code extension, one-key tools.

## Testing decisions

- **Test behavior through public interfaces:** DSL text in, model/errors/formatted text/layout out. No tests of internal parser structures.
- **Golden files** for the formatter: input → canonical output. Formatting canonical output again must change nothing. Comments must survive.
- **Round-trip tests** for sync: apply a canvas edit operation (add, connect, rename, re-parent, restyle, collapse) to a DSL file, then assert the resulting text and that re-parsing yields the expected model.
- **Checker tests:** each error case has a fixture and an expected agent-oriented message.
- **Layout tests:** pinned elements never move when elements are added or removed. New elements don't overlap existing ones.
- **The benchmark corpus** doubles as a regression suite: snapshot the rendered output of each reference system.
- **Agent reliability runs:** an agent writes the corpus systems from prose descriptions, and we count `check` errors and fix iterations. Compare against the same exercise in D2 and Mermaid.
- **Risk prototypes before milestone 2:** (1) two-way sync with comments preserved, (2) ELK mixing pinned and auto-placed elements in nested containers, (3) React Flow performance with deep nesting and drill-down. Done 2026-12-19; see [m2-risk-prototypes.md](./research/m2-risk-prototypes.md), [ADR-0020](./adr/0020-canvas-edits-splice-then-reprint.md) and [ADR-0021](./adr/0021-pinned-layout-by-reconcile.md). Obstacle-aware routing of new edges is the remaining layout risk.
- User testing is run by the project owner when needed.

## Out of scope (for now)

- An MCP server for agents (#28, decided 2026-12-26). Agents work with the guide (`abstract guide`) and `abstract check`.
- Architecture (C4) and Network shape palettes (#49, decided 2026-12-26).
- Diagram types other than architecture/block diagrams. Sequence, class, flowchart and entity pages came after the MVP.
- Comments, approvals and review workflows. Review happens elsewhere for now; Figma-style comments may come later.
- Real-time collaboration and hosted storage.
- Built-in code analyzers or importers. Agents read code and write the DSL.
- Generative DSL constructs (loops, wildcards, variables) ([ADR-0003](./adr/0003-strictly-declarative-dsl.md)).
- Strict typing of connections and ports.

## Further notes

- **Standing design principles.** (1) For every aspect (DSL, editor, viewer), study how the popular tools do it, borrow what works and name the traps to avoid: D2, Mermaid, PlantUML, Graphviz, Structurizr, LikeC4, draw.io, Lucidchart, Excalidraw, tldraw, Figma, Vivado, IcePanel. (2) Stay domain-neutral, and check every proposal and example for single-industry bias.
- **Still open:** the name and positioning against draw.io, D2, Mermaid, Structurizr, LikeC4 and IcePanel; multi-line label and escaping rules. The `check` error format is settled in [ADR-0019](./adr/0019-check-error-format.md).
- **Milestone 1 implementation notes (2026-12-19).** Each container's drill-in view is laid out on its own for now, so a container's children can sit differently in the expanded and the drill-in view; sharing one set of positions waits for the pinned-layout prototype. The layout tries both flow directions per view and keeps the one closer to a 16:10 screen. The sidecar stores each view's full geometry, keyed by a hash of the view's structure and the layout settings.
