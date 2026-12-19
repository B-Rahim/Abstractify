# Spike: React Flow speed with deep nesting (M2 risk 3)

Throwaway prototype. Question: can the editor render nested containers as real
React Flow sub-flows (`parentId`), so dragging a frame drags its children, and
stay smooth?

Run: `pnpm --filter @abstractify/spike-rf-perf dev`, open
`http://localhost:5181/?depth=5&branch=4`, then `await __perf.pan()` and
`await __perf.drag()` in the console. Query params: `depth`, `branch`,
`edges=0`, `visible=1` (onlyRenderVisibleElements), `memo=0`, `drag=<node id>`.

## Results (2026-12-19, @xyflow/react 13.1, Chrome in the Claude desktop pane, 60 Hz)

Frame times in ms over 2 s (16.7 = 60 fps).

| Graph | Nodes / edges | Mount | Pan p50 / p95 | Drag top frame p50 / p95 | Drag leaf p50 / p95 |
|---|---|---|---|---|---|
| depth 4, branch 4 | 341 / 291 | 299 | 16.7 / 17 | 16.7 / 33.5 | - |
| depth 5, branch 4 | 1365 / 1169 | 772 | 16.7 / 17 | 66.7 / 167 | 16.7 / 17.1 |
| same, `visible=1` | 1365 / 1169 | 824 | 16.7 / 83 | 83 / 150 | - |
| same, `edges=0` | 1365 / 0 | - | - | 16.7 / 50 | - |
| same, `memo=0` | 1365 / 1169 | - | - | - | 16.7 / 17.1 |

## Findings

- Nesting itself is cheap: panning 1365 nested nodes and dragging any leaf stay at 60 fps.
- The cost is edges: dragging a frame with 341 descendants re-routes ~300 edges each
  frame. With edges off, the same drag is smooth.
- `onlyRenderVisibleElements` makes things worse here (mount/unmount churn while panning).
  Leave it off.
- `memo` on the node component makes no measurable difference at this size (React Flow
  already skips unchanged nodes); keep it anyway, our nodes are heavier.

## Decision for M2

- Go with `parentId` sub-flows for the editor canvas. Drill-down keeps real views to
  tens or a few hundred nodes, well inside the smooth range.
- If big-frame drags matter later: while a frame is dragged, hide edges whose ends are both
  inside it and draw the frame's edges as one translated group, then restore on drop.
- Do not enable `onlyRenderVisibleElements`.
