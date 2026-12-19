# Canvas feedback (2026-12-19, after M2 slice 4)

Reported by the user from real use of the editor. Each item is fixed at its cause, with a regression test, before M2 slice 5 starts. Status: open / diagnosed / fixed.

| # | Report | Kind | Status | Cause and fix |
|---|---|---|---|---|
| 1 | A box can't be resized. | Missing feature | fixed | Sizes came only from the layout engine. Now a resized node is `sized` in the sidecar, and reconcile keeps its size (ADR-0021, "Sizes and attachment points"). |
| 2 | In the editor, selecting or hovering a block must not dim or gray the others. That focus highlight is for the viewer only. | Bug | fixed | The canvas had one idea, "focus", taken from selection or hover, and always dimmed. Now reading shows a focus highlight, and editing shows a plain selection outline with nothing dimmed. |
| 3 | The library lists many entries that look the same under different names (e.g. several rectangles). | Bug / design | fixed | It listed every kind, and domain kinds reuse shapes. Decision (user): the palette offers the core shapes only, each once. Domain kinds and modules are in the double-click picker. |
| 4 | The library should show each shape's picture, not only text. | Missing feature | fixed | Each palette entry is drawn with the canvas's own `ShapeOutline`. |
| 5 | Connections should start and end at any point the user chooses, as in draw.io; now there are only two points (left and right). | Missing feature | fixed | Edges now have anchors (a side and a fraction along it) kept in the sidecar. The canvas shows draw.io connection points, and the ends of a selected connection can be dragged (ADR-0021). |
