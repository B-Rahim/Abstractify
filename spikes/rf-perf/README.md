# Spike: React Flow speed with deep nesting (M2 risk 3)

Throwaway prototype. Question: can the editor render nested containers as real
React Flow sub-flows (`parentId`), so dragging a frame drags its children, and
stay smooth?

Run: `pnpm --filter @abstractify/spike-rf-perf prod` (production build on port 5182; `dev` is 5181), open
`http://localhost:5182/?depth=5&branch=4`, then `await __perf.pan()` and
`await __perf.drag()` in the console. Query params: `depth`, `branch`,
`edges=0`, `visible=1` (onlyRenderVisibleElements), `memo=0`, `drag=<node id>`.

## Results (2026-12-19, @xyflow/react 13.1, production build, Chrome in the Claude desktop pane, 60 Hz)

Frame times in ms over 2 s (16.7 = 60 fps; the timer is capped at the display rate, so it shows no headroom).
Edges really render (checked: `.react-flow__edge` count equals the configured edges; console clean).

| Graph | Nodes / edges | Mount | Pan p50 / p95 | Drag `r.0` (341 descendants at depth 5) p50 / p95 | Drag leaf p50 / p95 |
|---|---|---|---|---|---|
| depth 4, branch 4 | 341 / 291 | 154 | 16.7 / 17.1 | 16.7 / 17 (85 descendants) | - |
| depth 5, branch 4 | 1365 / 1169 | 334 | 16.7 / 16.8 | 16.8 / 50 | 16.7 / 16.8 |
| same, `edges=0` | 1365 / 0 | - | - | 16.7 / 17.1 | - |

A first run measured a dev build whose nodes had no handles, so React Flow drew no
edges and flooded the console with warnings; the independent review caught it. Those
numbers were discarded.

## Findings

- Nesting itself is cheap: panning 1365 nested nodes and dragging any leaf stay at 60 fps.
- A view of 341 nodes and 291 edges stays at 60 fps for everything, including dragging a frame.
- At 1365 nodes, dragging a frame with 341 descendants still has a 60 fps median, with
  occasional 50 ms frames; with edges off it is smooth. Edges are the cost at that size.
- `onlyRenderVisibleElements` made panning worse in the first run; not re-measured. Leave it off.

## Decision for M2

- Go with `parentId` sub-flows for the editor canvas. Drill-down keeps real views to
  tens or a few hundred nodes, well inside the smooth range.
- Re-check with our real node and edge components (labels, ports, custom routing) once the
  editor canvas exists; they are heavier than these boxes.
- If big-frame drags stutter then: while a frame is dragged, draw the edges inside it as one
  translated group, and restore them on drop.
- Do not enable `onlyRenderVisibleElements`.
