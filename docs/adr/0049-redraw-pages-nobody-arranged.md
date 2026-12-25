# A page nobody arranged is drawn afresh when its text changes outside the editor

An agent that changed a page's text got a poor drawing: every box kept its place, and new lines and labels were squeezed in between (found in two agent tests, 2026-12-25). Its only way out was to delete the layout files.

## Cause

ADR-0021 keeps the place of everything, also on pages where nobody placed anything: 0 of 31 pages of one project and 1 of 52 of another had something placed by hand. And only a new layout keeps room for labels; after an edit a label went to the middle of its line, whatever was there.

Measured on both projects, with half of each page's connections added after the first drawing:

| | kept | drawn afresh |
|---|---|---|
| labels on boxes | 100 | 0 |
| labels on labels | 51 | 0 |
| crossings | 845 | 127 |

## Decision

- **A changed page is laid out afresh when its text was changed outside the editor and nothing on it was placed by hand** (no moved, sized or ordered shape, no shaped line or fixed end, no container opened in place, no loose arrow). That is so for `export` and `view`, for a file that changed on disk while the editor is open, and for one that changed while it was closed. Whether it gets one line between two boxes (ADR-0048) is decided again too, unless the user chose.
- **In the editor, places are kept, as before**, on the canvas and in the text panel: a page does not jump while someone works on it. The editor's own export shows what the editor shows.
- **Arrange > Arrange page** draws any page or level again on request, not only flowcharts (ADR-0043). It forgets places, keeps sizes, and is one undo step.
- **After any edit, a label moves along its line** to the nearest place where it covers no box, title, line or label, or as little as possible. Only labels of lines drawn again, or that something now covers. In the kept drawings above that leaves 50 on boxes and 3 on labels: without room there is no good place.
- The agent guide says what the layout files are, and to leave them alone.

## Considered

Drawing afresh only when the kept drawing is worse would move pages less often, but nobody could tell when. Adding room by pushing boxes apart changes places too, and does not undo the crossings.
