# The editor's look: grey frame, one green, a light sheet

The first look (navy bars, a pink accent, blue canvas marks, pills) read as a generated web page, not a tool. The user asked for the look of an established one and chose **Altium Designer**: neutral dark greys and one green. Spacing, corners and menus follow Figma; where commands are stays as in draw.io (ADR-0030).

- **Grey frame.** Bars, panels and menus have no colour of their own, so the diagram is what has colour.
- **One accent, green**, for what is chosen or active, **on the canvas too**: selection, handles, connection points, guides. The user turned down a second, blue one for the selection. Red is only for errors and deleting. As a shape can be green itself, the selection is drawn 4 px outside it, dashed.
- **The sheet is apart from the frame.** The canvas is light by default, also in a dark frame: the drawing stands out, and looks as it will on paper. **View > Dark canvas** makes it dark. Pictures, print and presentations use the sheet as shown. The exported viewer has no such setting: all of it follows the reader's own light or dark.
- **One scale:** text 11, 12 or 13 px (dialogs and panels included), corners 3 px for controls and 6 px for what floats, controls 24 px high.
- **Where things are:** menus, undo and redo, and search in the top row; the level you are at in a row of its own right above the canvas (2026-12-23: in the top bar the user had to look for it), with an Up arrow, angled edges between the levels, and the open level a block marked as the page tabs mark theirs. A module has one view, whichever block uses it, so the row keeps the way the user came (`levels.ts`); opened directly, it goes through a place that uses the module; after the open level a short block with a double arrow opens a menu of the blocks to go into (2026-12-24, picked by the user from five mock-ups), left out when nothing opens, while the open level keeps its point; Shapes over Hierarchy on the left, both open; Properties on the right; a strip of tools at the top of the canvas (select, hand, grid, two alignments, distribute, fit: all also in the menus); pointer, grid, selection, saving, problems, DSL and zoom in a status bar.
- **The X on a page tab deletes the page** (the user's choice; it is not a "close"). It asks first. Every page has one, the main page too since 2026-12-25 (ADR-0028). It always shows, in grey, also under the mouse: shown only on hover, the user did not find it, and turned down a red one.

## How

Every colour is a `light-dark()` pair in the viewer's `styles.css`. The sheet is `color-scheme` set on the canvas, so the same variables take their other half there. That needs the browser's own `light-dark()`: the editor's build keeps it (`cssTarget` in `vite.config.ts`: Chrome and Edge 123, Firefox 120, Safari 17.5). The exported viewer still has the version for older browsers.

## Consequences

- Picking a theme, with the sun or moon or in View, sets the canvas to match (2026-12-31, user's request); Canvas and **Dark canvas** then switch the canvas alone.
- The theme and the canvas are in the View menu, and, since 2026-12-22 at the user's request, also one click away in the top bar, left of the search: a sun or moon for the frame, and Canvas for the sheet. The system's theme is in the menu only.
- An exported file has the same sun or moon (2026-12-25), for all of it: its canvas has no light or dark of its own. It follows the reader's computer until they choose; the browser keeps the choice, and switching back to what the computer has makes it follow again.
- **The side panels hide as in VS Code** (2026-12-26, the user's request): two buttons at the right end of the top bar, always in sight because the user did not want to go to a menu, each a window with its side filled while that panel shows. Ctrl+B is the left one, Ctrl+Alt+B the right one; both are in View too. The choice is remembered. In a narrow window, where a panel lies over the canvas, the same buttons open and close it there (`SidePanels.tsx`).
- The pointer and zoom go to the status bar through a store of their own (`StatusBar.tsx`), so moving the mouse redraws nothing else.
- **A shape is named by its label only** (2026-12-22, the user's request). Its kind or module, its id and the line of text it comes from are not shown on the block, in Hierarchy, in search results or in Properties: they mostly repeated the label. The technology stays, as the user wrote it. The names are in the DSL text.
