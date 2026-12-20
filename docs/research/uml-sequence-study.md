# UML class and sequence diagrams: study (step 0)

Date: 2026-12-20. Study only, no product code. This page is for the user to approve before steps 1 to 4 start (class output, class drawing, sequence output, sequence drawing).

How it was done:

- Hands-on in draw.io (UML palette) and sequencediagram.org, in the built-in browser, with no sign-in. Screenshots are in `img/drawio-*` and `img/seqorg-*`.
- StarUML and Visual Paradigm user guides, read on the web and summarized in my own words.
- The same two examples written in D2, PlantUML and Mermaid (sources in `uml-examples/`). They were rendered through kroki.io, which runs each tool's own engine, and saved as SVG in `img/`. These pictures are the target.
- Our code: the grammar (`packages/core/src/grammar/abstractify.langium`), `kinds.ts`, `viewer/src/shapes.tsx`, `Canvas.tsx`, and `packages/layout`. Issues #48, #27 and #49.

## 1. What real UML class diagrams look like

Targets: `img/plantuml-shop.svg`, `img/mermaid-shop.svg`, `img/d2-shop.svg`.

- **A class is a box in three parts:** the name, the fields, then the methods. The name is bold and centred. «interface» or «abstract» sits on a small line above it, and an abstract name or method is in italics. The fields and methods are left-aligned, one per row, and the box is as wide as its longest row.
- **Each row starts with a visibility sign:** `+` public, `-` private, `#` protected, `~` package. A field reads `name: Type`. A method reads `name(params): Return`. D2 puts the type in a right-hand column, and PlantUML and Mermaid keep it inline.
- **The line and the head together tell the relationship:**

| Relationship | Line | Head, and where it goes |
|---|---|---|
| Association | solid | none, or an open arrow when it goes one way |
| Inheritance (extends) | solid | hollow triangle at the parent |
| Realization (implements) | dashed | hollow triangle at the interface |
| Composition (owns, part dies with it) | solid | filled diamond at the owner |
| Aggregation (has, part lives on) | solid | hollow diamond at the owner |
| Dependency (uses) | dashed | open arrow at the thing used |

- **Multiplicity numbers** (`1`, `0..1`, `0..*`, `1..*`) sit next to each end of the line. A name such as "places" sits in the middle.
- **Layout:** parents sit above their children. Mermaid also merges sibling inheritance lines into one trunk. D2 laid our example out sideways, which makes it harder to read than the other two.
- **D2's lesson:** its class box looks the best, but D2 has no relationship words. Each arrowhead has to be set by hand. The fill of our composition diamond did not even show.

## 2. What real sequence diagrams look like

Targets: `img/plantuml-login.svg`, `img/mermaid-login.svg`, `img/d2-login.svg`.

- **Participants** are in a row at the top: a box, a stick figure for a person, a cylinder for a database. A dashed lifeline drops from each one. PlantUML and Mermaid repeat the heads at the bottom.
- **Time runs down the page.** Each message is a horizontal arrow on its own row, in the order it was written. The rows are evenly spaced, and nothing is placed by a graph layout.
- **Arrow kinds:** a call is a solid line with a filled head. A return is a dashed line with an open head. An async message has an open head. A self-message loops out and back into the same lifeline.
- **Activation bars** are thin boxes on a lifeline, from a call to its return. A nested call shifts its bar slightly to the side.
- **Fragments** are frames with a tab at the top left that names them (`alt`, `loop`, `opt`, `par`) and a guard such as `[password ok]`. An `alt` is split into parts by a dashed line. A frame spans only the lifelines it covers.
- **Notes** are boxes with a folded corner, beside or over a lifeline, on a row of their own.
- **D2's lesson:** D2 does this with `shape: sequence_diagram`. The order of the lines is the order of time, a "span" (`AuthService.t`) makes an activation bar, and groups make the fragments. But its `alt` has no tab and no dashed divider, so PlantUML and Mermaid are closer to the standard.

## 3. How tools let you draw them by hand

### draw.io (tried hands-on)

- The class is one shape built from row shapes. You click once to select the class and click again to select a row. **Ctrl+Enter** copies the row under it and the class grows (`img/drawio-class-rows.jpg`). F2 or a double-click edits the text.
- Each relationship is a ready-made line tile in the palette, such as "Relation 2" with `0..n` and `1` already at its ends (`img/drawio-relation-tile.png`).
- **Select two classes and click a relationship tile, and they are connected** (`img/drawio-relation.jpg`).
- Start and end dropdowns change the arrowheads (diamond, triangle and others: `img/drawio-arrowheads.jpg`). The end labels are separate text that you can drag.
- A weak point: the meaning lives only in the style. Nothing says "this is composition".

### sequencediagram.org (tried hands-on)

- The text and the picture stay in step both ways. Every gesture rewrites the text on the left.
- **Drag from one lifeline to another to make a message at that height.** A box opens at once for its label (`img/seqorg-drag-message.jpg`).
- **Drag down the same lifeline to make a self-message.**
- **Drag a message up or down to reorder it.** It can even move into a fragment, and the text lines move with it (`img/seqorg-alt-self.jpg`).
- Right-click a message, then fragment, then alt, opt, loop, par and others: the fragment goes in at that point and asks for its guard (`img/seqorg-fragment-menu.jpg`).
- Right-click a lifeline to add a note, box, activation, fragment, divider or space (`img/seqorg-lifeline-menu.jpg`). A toolbar button adds a participant.

### StarUML (docs)

- The toolbox has one tool per relationship: association, directed association, aggregation, composition, generalization, dependency and interface realization. You drag from one class to the other, and the direction has a rule. Generalization goes from child to parent, and aggregation or composition goes from part to whole.
- **Quick Edit** opens with Enter or a double-click on a class. Ctrl+Enter adds a field, Ctrl+Shift+Enter adds a method, Ctrl+Delete removes one, and Ctrl+Up or Ctrl+Down moves it. You type a row as `+name: Type` or `+op(a: T): R`, and StarUML reads it.
- Double-clicking a line end opens that end's Quick Edit, with multiplicity, navigability and diamond kind.
- **Sequence:** the Message tool draws from one lifeline to another, and a click on a single lifeline makes a self-message. The kind (call, async, reply, create, delete) is a property, and Quick Edit has "Add reply message". Fragments come from the toolbox, and their operator is a property. Message numbers are set by hand.

### Visual Paradigm (docs)

- **Resource Catalog:** each shape has a small icon. Drag from it into empty space and a menu appears ("Association → Class", "Generalization → Class", "Composition → Class" and so on). Pick one, type the name, press Enter, and you get a new class that is already connected. Drop onto an existing class instead and the menu offers only the relationship.
- Class members: right-click, then Add, then Attribute or Operation. **After one, Enter adds the next.**
- **Sequence:** "Message → Lifeline" from the catalog creates a new participant and the message to it in one go, and activation bars stretch on their own. **Ctrl+Shift+Up/Down swaps a message with its neighbour.** Select messages, then "Create Combined Fragment". Alt+Shift shortcuts add a message (M), a self-message (S), a lifeline (L) and others.

## 4. What we copy (ranked)

### Class output (step 1)

1. Draw the class box from rows: a name part (with a «stereotype» line and italics when abstract), a field part and a method part. Size the box to its longest row, and put the visibility sign in its own narrow column.
2. Six relationship looks, each a line style plus a head: hollow triangle, filled diamond, hollow diamond, open arrow, and dashed or solid. One name in the DSL picks both.
3. Multiplicity labels at each end, and the name in the middle.
4. Layout: parents above children (inheritance and realization lines point upward in the layering).
5. Later: one shared trunk for sibling inheritance lines, underlined static members, and hiding an empty part.

### Class drawing (step 2)

1. Edit a row in place with a double-click. Enter adds the next row in the same part, Delete removes it, and Alt+Up or Alt+Down moves it (StarUML, VP and draw.io). Typing `+name: Type` is read as visibility, name and type.
2. Choose the relationship when you draw a line between two classes: a small menu of six pictures appears when you drop it. You can change it later from the right-click menu or the properties panel.
3. Our quick-add arrows already create a connected shape in empty space, like VP's Resource Catalog. For a class, they should offer "Subclass", "Part (composition)", "Has (aggregation)" or "Linked class".
4. Click near a line end to choose the multiplicity: 1, 0..1, 0..*, 1..*, or type your own.
5. Select two classes and pick a relationship to connect them (draw.io).

### Sequence output (step 3)

1. A layout of its own, ordered by time rather than by ELK. The heads sit in a row in the order they are declared, the lifelines run to the bottom, and each message takes the next row.
2. Message looks: a call (solid, filled head), a return (dashed, open head), async (open head), and a self-loop.
3. Activation bars worked out from each call and its return, with a way to set them by hand.
4. Fragment frames with a tab and a guard, alt parts split by a dashed line, and nesting. Each frame spans only the lifelines it covers.
5. Notes on their own row. Person and database heads. Heads repeated at the bottom as an option.

### Sequence drawing (step 4)

1. Drag from lifeline to lifeline to make a message at that height, slotted between its neighbours, and type the label right away.
2. Drag down the same lifeline to make a self-message.
3. Drag a message up or down to reorder it, or use Ctrl+Shift+Up/Down.
4. Right-click a message or a lifeline to wrap it in alt, loop, opt or par, to add a note, or to add a return.
5. Drag from a lifeline into empty space to get a new participant plus the message to it (VP).
6. A button to add a participant, and drag a head sideways to move its column.

## 5. DSL questions to decide

Each question has options, mostly inspired by D2. The pick is for the ADR at the start of each step. A ★ marks my suggestion.

**Q1. How to write fields and methods?**
- A ★ List attributes, with no grammar change (lists already parse): `fields: ["-id: int", "+name: string"]` and `methods: ["+placeOrder(): Order"]`. Each string is read for its sign, name and type.
- B Like D2, quoted keys in the body: `"+name": string`. This is close to D2, but the grammar needs quoted keys, and a type that is a value reads oddly for methods.
- C Member lines like PlantUML and Mermaid: `+ name: string` straight in the body. Easiest to read, but it needs a new grammar rule.

**Q2. How to say which relationship?**
- A ★ A name on the connection: `order -> line { type: composition }`. A `type` key already exists but is only free text today. The known names (association, inheritance, realization, composition, aggregation, dependency) set the line and the heads.
- B New arrow signs like PlantUML and Mermaid: `<|--`, `*--`, `o--`, `..>`, `..|>`. Short, but cryptic to people who don't know UML.
- C D2-style heads, spelled out: `{ target-arrowhead: { shape: diamond, filled: true } }`. Neutral and general, but wordy. **Best together with A:** the name gives the defaults, and the heads can still be changed for other kinds of diagram.

**Q3. Multiplicities (end labels)?**
- A ★ Two end attributes: `{ from-label: "1", to-label: "0..*" }`. The names are neutral, so they also serve other diagrams.
- B D2's way, a label on the arrowhead: `source-arrowhead: "1"`.
- C Inline in the arrow, as in Mermaid: `customer "1" -> "0..*" order`. Short, but it needs a grammar change.

**Q4. Message order?**
- A ★ The order of the lines is the order of time, inside a sequence container, as D2 does it: `login = sequence { user -> browser "enter credentials" ... }`. Inserting a message is then just a new line.
- B Explicit numbers: `{ order: 3 }`. Easy for a computer, but every insert renumbers.
- C A separate view that lists messages between existing elements, as in design.md "Later": the same elements, a new view. This fits with A: the view holds the ordered lines.

**Q5. Message kinds (call, return, async)?**
- A ★ `type: return` or `type: async` on the message. Same idea as Q2, and a call is the default.
- B New arrow signs: `-->` for a return and `->>` for async (Mermaid).
- C Style only: `style { stroke-dash: 4 }`. That shows a dashed line, but the meaning is lost.

**Q6. Fragments (alt, loop, opt)?**
- A ★ Nested blocks in the sequence, like D2 groups: `check = alt "password ok" { ... }` followed by `else "wrong password" { ... }`. Reuses the element syntax, with `alt`, `loop` and `opt` as kinds.
- B Keywords like PlantUML: `alt ... else ... end`. Familiar, but it is a grammar change and reads less like our blocks.
- C A frame that names its first and last message. Fragile when messages move.

**Q7. Activation bars?**
- A ★ Worked out on their own from a call and its matching return, so there is nothing to write.
- B D2-style spans: `auth.t` names a bar on `auth`.
- C Explicit `activate auth` and `deactivate auth` lines (PlantUML).

## 6. Gaps in Abstractify today

- **DSL:** elements accept only a fixed set of keys (`ELEMENT_KEYS`), so there is no place for fields or methods. A connection has only a direction (`->`, `<->`, `--`). Its `type` is free text shown in a tooltip, with no effect on the drawing. There are no end labels and no message order.
- **Drawing (viewer):** the `class` and `interface` shapes draw a fixed box split into empty thirds, with no text rows. Every line gets the same closed arrowhead (`MarkerType.ArrowClosed` in `Canvas.tsx`). There are no hollow triangles, no diamonds and no open arrows.
- **Layout:** everything goes through ELK's layered layout, top to bottom. `lifeline`, `activation` and `fragment` are plain boxes, and messages are ordinary lines routed between boxes, not rows in time order. Nothing knows that time runs down. Reconcile keeps hand-placed boxes where they are, which would fight a time-ordered layout, so sequence views need their own rule.
- **Editor:** no in-place row editing, no relationship choice, no message insert or reorder. A good base exists: the quick-add arrows already create a connected shape in empty space (`Canvas.tsx`, VP-style).
- **Palettes:** the UML and Sequence palettes only offer pictures (by design for now).
- **Issues:** #48 (class box from fields and methods) is step 1. #27 (sequence diagrams as views over the same elements) is steps 3 and 4. #49 (more palettes) is separate.
