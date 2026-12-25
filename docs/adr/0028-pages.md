# Pages: one diagram file each, with a type

The user drew sequences by hand and could not get the tidy result the text gives (2026-12-20). Lifelines dropped on an ordinary canvas floated freely, arrows between them knew nothing of time, and the Sequence palette offered fifteen tiles, seven of them the same frame with another word in its tab. They asked for draw.io's pages: tabs under the canvas, and a new page that asks what kind of diagram it is and whether to start blank or from an example.

## Decision

**A page is a diagram file of the project.** The tabs under the canvas list them, the main page (`root` in `abstractify.yml`) first, then by file name. Click opens a page, double-click renames it (its `title:`), right-click has Rename, Duplicate and Delete, and **+** makes a new one. The left panel no longer lists the files: the tabs do.

- **New page** asks for the kind (General, Class diagram, Sequence diagram, with pictures), Blank or Example, and a name. The file is named after the page (`checkout-flow.abs`), next to the main page.
- **Duplicate** copies the text and the hand-made layout, under "Copy of …".
- **Delete** asks first and cannot be undone; it deletes the file and its layout. **The main page can be deleted too** (2026-12-25; the user expected it, as in draw.io): the next page by file name takes its place, and the server writes that in `abstractify.yml` (`next` in the request), leaving the rest of it as it is. The only page is emptied instead: a blank page takes its place, and Undo brings the old one back. The server deletes only the version the editor last saw (`DELETE /api/file { file, base, next? }`), as writes do.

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

- **Sequence page:** the file holds one `sequence`, and the page opens straight on it (no top level to click through; an empty sequence has its own view to draw in). The left panel offers the same shapes as a general page. What is dropped goes where a sequence has room for it: a participant takes the column under the pointer (and is written among the other participants), a note the nearest place in time (`addNote`), and the Arrow tile joins the nearest dashed line to the next one. Messages are still drawn by dragging from one dashed line to another (ADR-0027).
- **Class page:** the UML shapes come first, open.
- **General page:** Basic first.

The left panel remembers what is folded for each kind of page, and starts at its top when the kind changes: UML folded on a general page is still open on a class page (2026-12-24, the user saw the general shapes on top of a new class page).

**There is no Sequence section** (2026-12-24, the user's request, in steps). Its tiles were plain boxes and a plain arrow, which Basic has already. A sequence, on its own page or opened inside another, offers the same shapes as a general page: any shape dropped on it is a participant (icons and technologies too), a note is a note and the arrow is a message. A frame is put around a message with its right-click menu, where the frame's own menu then makes it a loop, alt, opt, par, break or critical. The hand-drawn pieces (lifeline, activation, destroy, the plain fragment) and the fragments stay in the language, and in the Kind list of an element that is one of them.

## Considered

- **A separate "sequence mode" switch for the whole editor.** A page type does the same with less to explain: you leave it by clicking another tab.
- **Pages inside one file.** draw.io keeps pages in one file; here files already are the unit an agent edits and git diffs, and the project already had several.
- **A blank page that is not the main page** has only its `title:` (and `page:`); such a file counts as a diagram, or the new page would not show (found in the user's first test).
- **Changing a page's type afterwards.** Kept fixed for now: the text can change it, and Duplicate makes a new page.
- **A saved tab order.** Tabs follow the file names for now; dragging tabs to reorder them would need the order saved in `abstractify.yml`.

## In the exported viewer

The export showed every page in one list; with 22 pages, architecture and class pages were mixed. The kinds are now tabs in its top bar, Architecture, Flows (`page: sequence`) and Classes (`page: class`), and the list holds only the pages of the open tab. The tab of the main page comes first, and an overview comes before its details (`classes` before `classes-camera`). A tab returns to the page last open in it. A project with pages of one kind has no tabs. A sequence page opens in its sequence, as in the editor; if something else stands beside the sequence, it opens on the top level, so that nothing is out of reach.
