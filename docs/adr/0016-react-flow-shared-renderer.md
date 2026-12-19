# React Flow renders both the editor and the viewer

React Flow (xyflow, MIT) provides parent/child nodes, custom node shapes, connection handles (usable as ports) and custom edges, and LikeC4 uses it. The same rendering components power both the editor and the exported viewer, so a diagram looks identical in both. The editor's DSL panel uses Monaco, because it plugs directly into Langium's language server.

## Considered options

- **maxGraph (draw.io's engine).** Powerful, but an old and complex API.
- **tldraw SDK.** Great feel, but commercial use requires a license.
- **Fully custom SVG or canvas renderer.** Maximum control, but the most work. A possible later step if React Flow limits us.
- **Svelte Flow.** Same team. Not chosen, because React's ecosystem is broader.
