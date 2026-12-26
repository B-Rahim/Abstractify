# Saving is shown, and an HTML export can carry the project

The user could not tell what saving meant, which file opens where, or how to give someone a project they can edit. The project was saved by itself without saying so, and the HTML export could only be viewed.

- **The project stays a folder of text files** (ADR-0001), saved by itself. The status bar always says **All changes saved**, **Saving…** or why not. **Save** (Ctrl+S) is there because people look for it: it names the folder, and tries again what failed. **Show in folder** opens it.
- **One file to send: the HTML export**, with **Include the project** ticked by default, as draw.io's "include a copy of my diagram". Everyone can view it; Abstractify opens it as a project (Open project > **From HTML file…**). No new file type, and no zip to make by hand. Unticked, it is for viewing only.
- **It is a copy**, and the window says so: it goes in a new or empty folder, and changes don't come back to the sender. Working on one project together stays with Git or a shared folder.

## How

- The page gets a second data script, `abstractify-project`: the diagrams, their layouts and `abstractify.yml` as they are, comments included. The pictures are already in the viewer's data and are taken from there.
- The browser reads the file (its normal file window; no path is needed) with `DOMParser`, so its scripts never run. The picture in the window is drawn from the project's files, not from the page's drawing.
- **The file may come from anyone.** The server writes only diagrams, layouts, settings and pictures, under paths that are valid on every system and inside the chosen folder, and all of them or none.
- A save that did not work is kept and tried again on Save, on the next change, or when the program is back; a program started again on the same address is found again without a reload. The browser asks before a tab with unsaved changes is closed.

## Consequences

- Untick the box to keep comments in the text private: a viewing-only page has everything the diagrams hold, but not the files themselves.
- The format has a version; an older Abstractify says it needs an update rather than opening a newer file wrongly.

## The browser tab names what is shown (2026-12-26)

The title was written once, by the export, for the first page. The viewer now sets it to the page shown, with the level inside it in front ("Engine - 2. Proposed"). The title in the file stays, for programs that only read it.
