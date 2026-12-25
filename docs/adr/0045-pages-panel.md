# A panel with all the pages; tabs only for the opened ones

Every page was a tab under the canvas (ADR-0028). With 22 pages the user had to scroll the tabs to find one, "a bit frustrating" (2026-12-25). They agreed to a mock-up of a list with folders at the left.

## Decision

- **Pages, a section of its own** under the shapes and above Hierarchy, lists every page in folders by kind: Architecture, Flows, Classes and Entities, the same groups, order and short names as the menus of an exported project. It has a box to find a page and **+** for a new one. Right-click a folder for a new page of its kind. Pages and Hierarchy fold and scroll separately, and whether each is open is remembered. (They were two tabs of one section for a day; the user asked for two sections.)
- **The tabs under the canvas are the open pages**, in the order they were opened, remembered for each project. A project opens with its main page.
- **The X closes the tab and deletes nothing** (also a click with the wheel, and Close others in its menu). The last tab stays, because something has to be on the canvas. This replaces the X that deleted the page after asking: in the editors and browsers people know, an X on a tab closes it.
- **Delete page…** is in the right-click menu of a tab or a page and in the File menu, and asks first, as before.

## Considered

- **All pages as tabs, with a menu that lists them** (draw.io, Excel). The row is still long, and the list is hidden behind a button.
- **Pages and Hierarchy as two tabs of one section.** Built first, for the room it leaves. The user wants to see both at once.
