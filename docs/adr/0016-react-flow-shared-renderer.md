# React Flow renders both the editor and the viewer

React Flow (xyflow, MIT) provides parent/child nodes, custom node shapes, connection handles (usable as ports) and custom edges, and LikeC4 uses it. The same rendering components power both the editor and the exported viewer, so a diagram looks identical in both. The editor's DSL panel uses Monaco, because it plugs directly into Langium's language server.

## Considered options

- **maxGraph (draw.io's engine).** Powerful, but an old and complex API.
- **tldraw SDK.** Great feel, but commercial use requires a license.
- **Fully custom SVG or canvas renderer.** Maximum control, but the most work. A possible later step if React Flow limits us.
- **Svelte Flow.** Same team. Not chosen, because React's ecosystem is broader.

## Labels, pictures and large views (editor test, 2026-12-23)

- **Labels of lines** are edited in place, as shapes are: double-click, F2, typing on a selected line, or "Edit label" in its menu. The same goes for messages and loose arrows. Shift+Enter breaks the line in any label.
- **SVG export** reads the drawn canvas and writes plain shapes and text (`picture.ts`), never a `foreignObject`, which office and drawing programs leave blank. PNG is still a picture of the page.
- **An edit draws again only what changed:** shapes and lines that say the same keep their objects (`keepSame`), and the commands they get are one lasting object that calls the latest ones. A new field of `CanvasEditing` that shapes *show* must be added to the list next to `latestOf`, or they keep the old value.
