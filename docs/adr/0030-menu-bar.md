# Menu bar

The user asked for a menu bar like the other tools': "from the top, I have a menu where I can just click on import". A File menu with a single item was not enough: "You need to fill it with some important things" (2026-12-21).

## What others do

- **draw.io**: File, Edit, View, Arrange, Extras, Help. File has New, Open, Save, Import, Export as (PNG, SVG, HTML…), Print. View has Grid, Zoom, panels. Arrange has order, align, distribute, layout.
- **Office, Figma**: the same split. Commands live in menus with their shortcuts shown; a palette holds only things to draw.

## Decision

**File, Edit, View, Arrange** in the top bar, next to the project name. A click opens a menu; while one is open, moving over another title opens that one. Each item shows its shortcut and is greyed out when it does not apply now (Align with fewer than two shapes, Delete page on the main page).

- **File**: New page, Rename page, Duplicate page, Delete page; Import image (ADR-0029); Export as PNG, SVG, HTML; Print (Ctrl+P).
- **Edit**: Undo, Redo; Cut, Copy, Paste (in the middle of the canvas), Duplicate, Delete; Select all, Edit label; Find.
- **View**: Present (F5, ADR-0031); Grid (checked when on); Zoom in, Zoom out, Actual size, Fit (Ctrl+Shift+H); DSL text, Problems; Light, Dark or the system's theme.
- **Arrange**: To front, To back, Bring forward, Send backward; the six aligns; distribute; Tidy up.

No Save: every change is already written to disk. Most items are commands the editor had as shortcuts or in the right-click menu; the menus make them findable.

**Exports.** PNG and SVG are the page as shown (the level open, the theme's background), drawn around every shape at 100 % (PNG at twice the pixels), without selection marks, handles or tool bars. They use `html-to-image`, as React Flow's own "download image" example does; the SVG holds the shapes' HTML (foreignObject), so it opens in browsers and most tools but is not plain SVG paths. HTML is the stand-alone viewer page `abstractify export` writes, served by `GET /api/export` without touching the layout files. Print puts the PNG in the browser's print dialog, so the editor around it is not printed.
