# Pages: one diagram file each, with a type

The user drew sequences by hand and could not get the tidy result the text gives (2026-12-20). Lifelines dropped on an ordinary canvas floated freely, arrows between them knew nothing of time, and the Sequence palette offered fifteen tiles, seven of them the same frame with another word in its tab. They asked for draw.io's pages: tabs under the canvas, and a new page that asks what kind of diagram it is and whether to start blank or from an example.

## Decision

**A page is a diagram file of the project.** The tabs under the canvas list them, the main page (`root` in `abstractify.yml`) first, then by file name. Click opens a page, double-click renames it (its `title:`), right-click has Rename, Duplicate and Delete, and **+** makes a new one. The left panel no longer lists the files: the tabs do.

- **New page** asks for the kind (General, Class diagram, Sequence diagram, with pictures), Blank or Example, and a name. The file is named after the page (`checkout-flow.abs`), next to the main page.
- **Duplicate** copies the text and the hand-made layout, under "Copy of …".
- **Delete** asks first and cannot be undone; it deletes the file and its layout. The main page cannot be deleted. The server deletes only the version the editor last saw (`DELETE /api/file { file, base }`), as writes do.

**The type is written in the file**, next to the title, so text and canvas agree and an agent can make one:

```
title: "Checkout"
page: sequence

checkout = sequence "Checkout" {
  ...
}
```

`page:` is `sequence` or `class`; without it a page is general. A misspelt one is an error with a suggestion.

**What the type changes** is the editor, not the language:

- **Sequence page:** the file holds one `sequence`, and the page opens straight on it (no top level to click through; an empty sequence has its own view to draw in). The left panel offers only Participant, Actor, Database, Frame, Note and Message. What is dropped goes where a sequence has room for it: a participant takes the column under the pointer (and is written among the other participants), a frame or a note the nearest place in time (`insertFragment`, `addNote`), and the Message tile joins the nearest dashed line to the next one. Messages are still drawn by dragging from one dashed line to another (ADR-0027).
- **Class page:** the UML shapes come first, open.
- **General page:** Basic first.

The left panel remembers what is folded for each kind of page, and starts at its top when the kind changes: UML folded on a general page is still open on a class page (2026-12-24, the user saw the general shapes on top of a new class page).

**The sequence shapes show only in a sequence** (2026-12-24, the user's request): on a sequence page, or in a sequence opened inside another page. Elsewhere they were plain boxes and a plain arrow, which Basic has already, and suggested that a sequence could be drawn there.

**The Sequence palette is short:** Participant, Actor, Database, Frame, Note and Message. A sequence itself is made with New page (its tile looked like the frame's). A frame is dropped as a `loop`, and its Kind (in the properties panel) turns it into alt, opt, par, break or critical. The hand-drawn pieces (lifeline, activation, destroy, the plain fragment) and the other fragment kinds stay in the language and in the Kind list (`tile: false` in `SHAPE_CATEGORIES`), but not as tiles.

## Considered

- **A separate "sequence mode" switch for the whole editor.** A page type does the same with less to explain: you leave it by clicking another tab.
- **Pages inside one file.** draw.io keeps pages in one file; here files already are the unit an agent edits and git diffs, and the project already had several.
- **A blank page that is not the main page** has only its `title:` (and `page:`); such a file counts as a diagram, or the new page would not show (found in the user's first test).
- **Changing a page's type afterwards.** Kept fixed for now: the text can change it, and Duplicate makes a new page.
- **A saved tab order.** Tabs follow the file names for now; dragging tabs to reorder them would need the order saved in `abstractify.yml`.
