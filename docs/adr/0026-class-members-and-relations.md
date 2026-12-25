# Class members, relations and end labels

A UML class box lists its fields and methods, and its lines say what links two classes: inheritance, composition and so on (study: [uml-sequence-study.md](../research/uml-sequence-study.md), approved 2026-12-20). Until now the `class` and `interface` shapes drew empty compartments, and every line had the same closed arrowhead.

## Decision

**Members are lists of strings** on an element, with no grammar change:

```
Order = class {
  fields: ["-id: int", "-date: Date"]
  methods: ["+total(): Money", "+addLine(p: Product, qty: int)"]
}
Payment = class { stereotype: "abstract", methods: ["{abstract} +pay(): bool"] }
```

- Each string is read as in UML, StarUML and PlantUML: an optional `{abstract}` or `{static}`, a visibility sign (`+` public, `-` private, `#` protected, `~` package), a name, `(params)` for a method, and `: Type`. Anything that does not fit is shown as written, so nothing is refused.
- `stereotype: "abstract"` puts «abstract» over the name and sets the name in italics. Any other word is shown the same way (`«entity»`). An `interface` shows «interface» without one.
- `fields` and `methods` are drawn only on the class-like shapes (`class`, `interface`). On any other shape they are an error that says so.
- The box is as wide as its longest row and as tall as its rows. The row sizes come from one function in core (`classBox`), which both the layout and the viewer use, so they agree.

**`relation` names what a line means.** `type` is already a free-form protocol name (`type: "REST"`), so the relation gets its own key, written without quotes:

| `relation:` | Line | Head |
|---|---|---|
| `association` | solid | an open arrow at the target for `->`, none for `--` |
| `inheritance` | solid | hollow triangle at the target (the parent) |
| `realization` | dashed | hollow triangle at the target (the interface) |
| `composition` | solid | filled diamond at the source (the owner) |
| `aggregation` | solid | hollow diamond at the source (the owner) |
| `dependency` | dashed | open arrow at the target |

The line is always written from the child, part or user to the parent, whole or thing used, the way StarUML draws it: `card -> payment { relation: inheritance }`, `order -> line { relation: composition }`. A misspelt relation is an error with "did you mean".

**Heads can be set by hand**, with D2's names as style keys: `style { source-arrowhead: diamond, target-arrowhead: none }`. The values are `none`, `arrow` (filled, today's default), `open`, `triangle` (hollow), `diamond` (hollow) and `filled-diamond`. They are domain-neutral and win over the relation.

**End labels:** `from-label: "1"` and `to-label: "0..*"` are drawn next to each end of the line. They are neutral words, for multiplicities or anything else short.

**Layout:** a line with `inheritance` or `realization` is given to ELK reversed, so parents sit above their children. A view that has such lines is laid out top to bottom.

## Considered options

- **Quoted keys, as D2 writes members (`"+name": string`).** Rejected: the grammar's keys are ids, and a method's return type as a value reads oddly.
- **Member lines in the body, as PlantUML (`+ name: string`).** Rejected for now: a grammar change, and member lines would sit among the child elements. The list form can be read the same way later.
- **`type: composition`.** Rejected: `type` already holds protocol names in the samples.
- **New arrow signs (`<|--`, `*--`, `o--`).** Rejected: cryptic to anyone who doesn't know UML, and a grammar change.

## Drawing them by hand (step 2, 2026-12-20)

- **Rows in place:** double-click a row to edit it. Enter saves it and opens a new row under it, as in StarUML and Visual Paradigm. Enter on an empty row stops, an emptied row is removed, Alt+Up/Down moves a row, and Escape cancels. Each saved row is one edit, so one undo step.
- **Adding rows, easy to find** (after the user's test, 2026-12-20): a class shows "+ Field" and "+ Method" right under it when it is pointed at or selected; its right-click menu has Add field and Add method; and StarUML's keys work: Ctrl+Enter adds a field, Ctrl+Shift+Enter a method. Until 2026-12-25 each part also had a small green +, but two equal signs do not say which is which, and in an empty class they touched. Named rows inside the class (Visual Studio's `<add method>`) were not taken: the box would grow at each selection.
- **The side panel** has Fields and Methods (one row per line), a Stereotype field, and, for a line, Relation (as pictures, like the picker), From end and To end. The end boxes suggest 1, 0..1, 0..*, 1..* and *.
- **What a line means:** drawing a line between two class boxes opens a small menu of the six relations as pictures, plus "Plain line". Escape or a click elsewhere keeps the plain line. The same menu is in a line's right-click menu ("What it means (UML)…").
- **Quick add from a class** (Visual Paradigm's Resource Catalog): clicking a class's quick-add arrow offers Subclass, Part, Has and Linked class above the shapes. Each adds a new class, already connected with that relation, in one undo step. A subclass's line runs from the new class to this one.
- The `connect` edit takes an optional `relation`, so a new related class is one edit. The layout's cache key covers class rows and relations, so a box is re-measured when its rows change.
- Not done: a menu for multiplicities right at the line's end (they are set in the side panel), and connecting two selected classes by picking a relation (draw.io).

## Double-click in an empty part (editor test, 2026-12-23)

A double-click in the fields or methods area of a class opens a row there, not its name.

The look of the box (colour, icon, empty parts) is in [ADR-0040](./0040-class-look.md).
