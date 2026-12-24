# Shared styling is driven by tags, with full inline styling still available

Mermaid's `classDef` / `:::` is cryptic, and D2's classes only style things. Structurizr and LikeC4 use tags, so one tag drives styling, viewer filtering and meaning. We use tags, with style rules in a project theme that diagram files can override, like a global stylesheet with local rules.

Users explicitly value draw.io's rich per-element styling (fill, stroke, font, size, text color…), so the editor's style panel is visible by default and writes inline `style { }`, which wins over tag styles. To stop that freedom from producing inconsistent diagrams, the editor adds borrowed helpers: copy/paste style (draw.io), "create tag style from this" and override indicators with reset (Figma), and select all of a kind or tag. Style keys reuse D2's names (`fill`, `stroke`, `font-size`…), which LLMs already know.

## As built (M2 slice 6, 2026-12-20)

The properties panel (`packages/editor/src/PropertiesPanel.tsx`, helpers in `properties.ts`) is draw.io's Format panel, folded into one Style section: preset swatches, then fill and line, then text. LikeC4's lesson holds too: the style lives in the source, never in the layout.

- **Every change is a DSL edit** through `EditorModel.edit`: `setAttribute` with `style.<key>` for elements, `setConnectionAttribute` for connections. So each is one undo step (ADR-0023). A style change applies to the whole selection in one edit, so one step.
- **Text fields change the file when they are left or on Enter**, not on every key; Escape puts the value back. The colour picker writes when it closes, not while it is dragged. A colour field refuses anything CSS does not read as a colour, and a number field refuses what is not a number; nothing is written then.
- **Override marks (Figma).** Each style value shows where it comes from: the kind (`k`), a tag (`#`), or set here. A value set here gets a reset button, which removes the inline key so the tag or kind style shows again.
- **Toggles stay short.** Bold, italic, underline and shadow write the opposite of what shows. When that is what the element would show anyway (labels are bold, a tag sets italic), the inline key is removed instead.
- **Presets** set a fill and a line of one hue together, as draw.io's do; the dark one also sets white text. They are plain colours with no meaning attached, so the core stays domain-neutral. "None" removes the inline colours.
- **No empty blocks.** Removing the last key of `style { }` (or `metadata { }`) removes the block, and an emptied body with it, so a reset gives back the text as it was. Tags are written as bare names (`tags: [edge]`) when they can be.
- **The canvas draws every key the panel offers.** `font` uses D2's names (`sans`, `serif`, `mono`; anything else is used as a CSS family) and `shadow` is a drop shadow. Text keys are set on the label itself, so `font-size` and `bold: false` now show; before, the label's own CSS hid them.
- The panel only offers known style keys (`STYLE_KEYS`). Raw style text is edited in the DSL panel ("Edit in the DSL text"), like draw.io's Edit Style.

## 2026-12-24: what the panel offers, the canvas draws

The user made a sequence frame's line wider and nothing happened. A check of every setting on every shape found more such gaps; they are closed, and `packages/viewer/test/style-applies.test.ts` draws each shape, container, sequence part and line with and without each setting, so a new shape that ignores one fails there.

- **Not offered where it means nothing** (`styleApplies` in `shapes.tsx`): Rounded on shapes without box corners, Fill on a dot or a bar (all line colour), Fill, Line width and Pattern on an icon, and the Text tab on shapes that show no name.
- **An open container shows picked colours as they are.** Only the colour it gets by itself (`autoColor` in the bundle) stays a faint wash.
- **Sequence frames and blocks** take every setting and an icon. A frame's fill lies under the messages, its lines and words over them.
- **A class box's rows** take the class's font, size and colour, and the box grows with them. Bold, italic and underline stay the name's: on a row, italic means abstract and underlined means static (UML).
- **Solid is written as `stroke-dash: 0`** where the line is dashed otherwise (a dependency, a return message, a tag's style); elsewhere it removes the key.
- **Bare text** takes a fill and a line, as in draw.io.
- **Hovering never changes the draw order.** The quick-add arrows and a selected shape's handles are in a layer of their own above everything, so the shape no longer has to rise for them.

**A line's label too (2026-12-24).** A connection, a message and a loose arrow have a Text tab like a shape. Their label takes the line's colour unless `font-color` is set, as do the texts at its ends. A larger one gets more room: in a sequence its row and columns grow, on an ordinary line it keeps its side of the line and nothing else moves.
