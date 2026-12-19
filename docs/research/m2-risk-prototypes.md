# Milestone 2 risk prototypes (2026-12-19)

Before building the editor, the design asked for three prototypes ([design.md](../design.md), "Testing decisions"). All three live in `spikes/` on their own and are throwaway: the real code goes into `packages/` during Milestone 2.

| Risk | Prototype | Verdict |
|---|---|---|
| Two-way sync with comments preserved | `spikes/dsl-sync` (removed in slice 2; now `packages/core/src/edit.ts`) | Retired. Build on it. |
| ELK mixing pinned and auto-placed elements in nested containers | `spikes/pinned-layout` (removed in slice 2; now `packages/layout/src/reconcile.ts`) | Retired with a change of plan: ELK cannot do it; our own reconcile step does. Edge routing remains open. |
| React Flow speed with deep nesting | `spikes/rf-perf` | Retired. Use `parentId` sub-flows. |

## 1. Two-way sync

**What the references do.**
- **D2 (`d2oracle`):** edits the AST, then re-prints the whole file with `d2format` and recompiles it as a check. Comments are AST nodes. Rename and move rewrite every reference. Each operation also returns "ID deltas", old id to new id, so the GUI can keep positions and selection.
- **LikeC4:** makes small span edits through the Langium CST, sent as LSP `TextEdit`s, but only for view properties and styles, all in one place. Manual layout lives in separate snapshot files, never in the DSL.
- **Structurizr:** never writes DSL.

**Approach chosen: normalize, splice, re-print, verify.**
1. Run the canonical formatter first, so chains are expanded and every connection already sits in its smallest container.
2. Make small text splices located through the CST: insert a statement before a body's `}`, replace a name or endpoint token, or cut and paste a statement together with the comments the formatter attaches to it.
3. Re-print with the formatter. It also moves connections into their smallest container and shortens their endpoint paths. Because of this, a connection that has to change container is simply re-added at the top level with absolute paths.
4. Verify by re-parsing: no syntax errors, the comment multiset unchanged except the comments of deleted statements (which are reported), formatting stable, and the model showing exactly the intended change.

It is a hybrid of the two reference styles. The splices are simple because the formatter does the hard part (placement, indentation, relative paths), and the formatter's existing comment-attachment rule decides which comments travel with a statement.

**Evidence.** Deterministic cases plus a random-sequence fuzz: 150 edits per corpus system, every accepted edit checked against all invariants. Rename and move update every reference, including references to elements inside module instances.

**Found while prototyping.**
- The sync code needs project context, not just the file: module names are project-wide, and an instance body may not get parts. The first fuzz run added parts inside a module instance.
- A file that was never formatted is fully rewritten by its first visual edit. That is acceptable under ADR-0002, but the editor should say so the first time (show the diff).
- A connection that leaves its container moves to the end of the connection section of its new container. That changes order, not meaning.

## 2. Pinned and auto-placed layout

**What ELK can do.** No ELK option keeps one node at exact coordinates while ELK lays out the rest.
- In the layered algorithm, the `INTERACTIVE` strategies keep **order** (layer and position within the layer), not coordinates.
- `nodePlacement INTERACTIVE` keeps one axis only.
- The `fixed` algorithm keeps everything, but applies to a whole container and avoids no overlaps.
- LikeC4 doesn't place new nodes either. It reports "layout drift" and puts new nodes wherever the fresh auto-layout puts them, so they can overlap.
- D2's TALA engine does pin, with positions relative to the container, and packs free nodes around pinned ones.

**Approach chosen: our own reconcile step, run per view.** ELK still provides node sizes, the internal arrangement of brand-new containers, the first layout, and "Re-layout". The reconcile step works from the deepest frame up:
1. **Diff by id.** Kept nodes keep their position relative to their frame. Pinned nodes never move relative to their frame.
2. **Separate.** Siblings that a grown frame now overlaps are pushed down or right, whichever moves them less. Pinned nodes are never pushed. Only overlaps that are new count: ELK sometimes places siblings closer than our spacing, and those pairs are left alone.
3. **Place new nodes.** Each new node goes next to its already placed neighbours, in the edge direction first, using an outward ring search for the nearest spot that overlaps no node and no existing connection line.
4. **Grow frames.** A frame grows to fit its children and never shrinks. A pinned frame keeps its top-left corner. An unpinned frame may grow left and up, and its children keep their absolute positions.

**Pins are relative to their frame,** as in TALA. When an unpinned frame is pushed aside, the pinned elements inside it go with it. This is the only way a pinned element moves.

**Evidence.**
- The design's layout invariants are checked on every view after random add and delete sequences with random pins, on both corpus systems:
  - pinned elements never move;
  - kept elements move only when pushed;
  - no sibling overlaps;
  - every child stays inside its frame.
- A visual check (now `pnpm --filter @abstractify/layout demo`) shows before, after and a full ELK re-layout for three agent edits. In each, new elements land next to what they connect to and nothing else moves.
- Reconcile takes about 40 ms per view, mostly the ELK run used to measure sizes.

**Still open.**
- **Edge routing.** Edges whose ends did not move keep their routes. New or changed edges get a simple orthogonal Z-route that can cross nodes. The editor needs an obstacle-aware orthogonal router for those edges: libavoid-js, or our own A* on a visibility grid. This is now the largest layout risk.
- **Density.** Placement fills free space inside a frame before growing it. Several new nodes can end up packed into gaps. A "Tidy up selection" (deferred) or a preference for growing over filling may be needed.
- **Sizes without ELK.** Measuring sizes should not need a full ELK run. Measure directly, and run ELK only on new clusters.

## 3. React Flow speed with nesting

The measured numbers are in `spikes/rf-perf/README.md`. They come from a production build with edges really drawn. A first run had no edges drawn at all; the independent review caught that, and its numbers were thrown away.
- Nesting through `parentId` is cheap. Panning 1365 nested nodes and dragging any leaf stay at 60 fps.
- A view of 341 nodes and 291 edges stays at 60 fps for every interaction, including dragging a frame.
- At 1365 nodes, dragging a frame with 341 descendants keeps a 60 fps median, with occasional 50 ms frames. Edges are the cost at that size.

**Decision.** Use `parentId` sub-flows in the editor, with `onlyRenderVisibleElements` off. Drill-down keeps real views to tens or a few hundred nodes. Measure again with our real node and edge components once the editor canvas exists.

## Independent review

An independent agent reviewed the three prototypes. It added 71 adversarial tests (`spikes/*/test/review-*.test.ts`); the 12 failing ones are kept as `it.fails` evidence. Its verdict: both approaches are sound to build Milestone 2 on. No comment was ever lost silently, references stayed correct, and the layout invariants held everywhere.

**Fixed already.**
- The formatter printed an element with the id `port` as a port declaration. Fixed on main.
- The canvas-speed prototype drew no edges, which invalidated its first numbers. It was re-measured.

**To fix in slice 1 (edit operations):** all done in slice 1; see ADR-0020 "As built".
- **Comment ownership when splicing.**
  - A trailing comment on a body-less element moves to the next element when the element gets a body.
  - An end-of-file comment is adopted by an appended statement.
  - When a body ends with a comment, a newly added element adopts it.
- **Shadowing in `add`.** Adding `gw.x` silently retargets a named connection inside `gw` that pointed at a top-level `x`. Rename and move already check for this.
- **Attributes on module instances.** Setting an attribute on a body-less module instance is wrongly refused.
- **Input validation.** Validate the kind, attribute key and attribute value, which are currently spliced in raw. Escape control characters in labels properly.
- **Missing operations.** Connect to module ports, and delete, relabel or re-point a connection.

**To fix in slice 2 (reconcile layout):** all done in slice 2.
- New top-level nodes can get negative coordinates, and the view size ignores them.
- A frame grows by 0.1 px with no edit, because of rounding. Add a tolerance in `fit`.
- A pinned node's ports could jump sides, because port sides come from the fresh ELK run. The review saw this risk but did not reproduce it.

**Accepted as is.**
- A section-header comment followed by a blank line belongs to the first element after it, and is deleted with it.
- CRLF line endings become LF.
