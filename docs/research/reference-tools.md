# Research notes: how reference tools solve what we're building

Read-only study of shallow clones (LikeC4, D2, Mermaid, elkjs) made on 2026-12-19 before writing Milestone 1 code. Only findings that change what we build are recorded here.

## Parser (LikeC4 uses Langium 4.4, like us)

- **Keywords stop being identifiers.** In Langium, every keyword (`module`, `port`, `tag`, …) becomes unusable as an id unless it's listed in the `Id` datatype rule. LikeC4 lists them all. We do the same, and test it.
- **Hyphenated ids vs `->`.** LikeC4's id regex `[-\w]*` would lex `a->b` (no spaces) as `a-` followed by `>b`. Nothing tests it. Our id terminal only allows a hyphen when a letter or digit follows it (`stroke-dash` is fine, `a->b` lexes as `a`, `->`, `b`), with a test.
- **Name resolution.** LikeC4 resolves dotted paths with one Langium cross-reference per segment and a custom scope provider. We resolve paths in our own model builder instead: module instances, ports and the "only through declared ports" rule are easier to check in plain TypeScript, and our `check` errors are written for agents, not editors. The language server can call the same resolver later.
- **Formatting.** LikeC4's formatter edits whitespace only, so comments survive because they stay in the CST. They had to fix comment indentation by hand. Ours has to reorder (canonical body order, chain expansion, moving connections to the smallest common container), so it is a printer: it walks the AST and re-attaches comments found between statements.

## Layout (D2 and Mermaid both use ELK)

- One ELK run per view with `elk.hierarchyHandling: INCLUDE_CHILDREN`, so edges crossing container borders are routed together. Each edge is placed in its endpoints' lowest common ancestor (Mermaid).
- Read everything in root coordinates: `elk.json.shapeCoords: ROOT` and `elk.json.edgeCoords: ROOT` (Mermaid, elkjs 0.12). This removes D2's manual offset fixes.
- Container titles go in the top padding (D2, Mermaid). ELK does not keep a compound node's minimum size under `INCLUDE_CHILDREN` (a Mermaid comment), so frames may need widening after layout.
- **Trap:** model-order cycle breaking on compound nodes crashes ELK 0.12 (both D2 and Mermaid work around it). Use it only on the root.
- D2 copies: `layered`, `thoroughness: 8`, BK `fixedAlignment: BALANCED`, between-layer spacing around 70.

## Viewer (LikeC4 uses xyflow)

- Dimming in LikeC4 follows a click; hovering only sets a flag. We want both, as the design says: hovering previews, clicking pins.
- The neighbour rule (lit = the focused element, its edges and the elements at their other ends) matches LikeC4's `focusNodesEdges`.
- LikeC4 drill-down moves between separately computed views. We do the same in Milestone 1: one view per container.
- For one-file export, LikeC4 uses `vite-plugin-singlefile` with hash routing, and had to inline the favicon by hand.

## Errors (D2)

- D2 prints errors as `path:line:col: message`, 1-based, one per line, with only ad-hoc "did you mean" hints. We keep that familiar shape, add a stable error code, and suggest fixes by edit distance (see [ADR-0019](../adr/0019-check-error-format.md)).
