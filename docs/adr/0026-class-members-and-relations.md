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
