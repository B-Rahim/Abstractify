# Pictures from the command line are drawn by the computer's browser

`check` finds mistakes in the text, but an agent could not see whether its drawing is easy to read (issue 47). The editor exports pictures; the command line did not.

## Decision

**`abstract export` also writes PNG, SVG and PDF.** What the output file ends in, or `--format`, chooses. A file is one picture: the first page, or the one of `--page`, or the inside of a block with `--level`. Otherwise every page and level goes in a folder (`out/` in the project), named `page.level.png`.

- **Edge, Chrome or Brave draws them**, the one the app's window uses (ADR-0039), without a window. It opens the viewer page with `?pictures`, where the page offers its levels and the function behind the editor's Export. So a picture from here is the same as one from the editor. We talk to the browser through pipes: no port is opened. It gets an empty profile in the temp folder, removed afterwards.
- **A PDF is the SVG on a sheet of its own size**, so shapes and text stay sharp.
- **Always light**, whatever the computer has: pictures go into documents.
- **The project's files are not changed**, unlike with an HTML export, which keeps the layout: looking at a drawing must not change it.

## Considered

- **Without a browser** (a renderer for SVG in the program). The canvas is React Flow with HTML text measured by the browser; drawing it again in another way would look different and need care forever. Every Windows computer has Edge.
- **Shipping a browser.** Well over 100 MB for something nearly every computer has.

## Also

A page with only modules had each of them twice in its drawing, one on the other: the definitions were added by `buildBundle` and again by `layoutDiagram`. Now only by the second.
