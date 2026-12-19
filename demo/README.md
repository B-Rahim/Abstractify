# Demo site

`site/` is the milestone demo: the exported viewers next to D2 and Mermaid renderings of the corpus. It is generated; only `template.html` and `build-site.mjs` are hand-written.

1. Export the viewers: `pnpm abs:dev export corpus/irrigation -o demo/site/irrigation.html` (same for `camera-pipeline`).
2. Render `corpus/*/*.d2` with `@terrastruct/d2` (ELK layout) and `corpus/*/*.mmd` with Mermaid into `site/assets/<system>-d2.svg` and `<system>-mermaid.svg`. The render scripts live outside the repo, in `abstractify-refs/render-tools`.
3. `node demo/build-site.mjs` writes `site/index.html`.
