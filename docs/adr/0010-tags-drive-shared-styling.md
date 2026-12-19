# Shared styling is driven by tags, with full inline styling still available

Mermaid's `classDef` / `:::` is cryptic, and D2's classes only style things. Structurizr and LikeC4 use tags, so one tag drives styling, viewer filtering and meaning. We use tags, with style rules in a project theme that diagram files can override, like a global stylesheet with local rules.

Users explicitly value draw.io's rich per-element styling (fill, stroke, font, size, text color…), so the editor's style panel is visible by default and writes inline `style { }`, which wins over tag styles. To stop that freedom from producing inconsistent diagrams, the editor adds borrowed helpers: copy/paste style (draw.io), "create tag style from this" and override indicators with reset (Figma), and select all of a kind or tag. Style keys reuse D2's names (`fill`, `stroke`, `font-size`…), which LLMs already know.
