# Copies keep their drawing

Copy, paste and duplicate put the right text in the file, but the drawing was made up again. The user saw it as "the connection gets messed up" (2026-12-26). Only the top left corner of each copied box was kept. New boxes were first placed by the layout, their lines drawn there, and then the boxes moved. So lines left from sides chosen for other places, sizes set by hand were lost, and a box with ports made ELK arrange the page again, which changed the originals too.

## Decision

As in draw.io, a copy looks like its original, and pasting changes nothing else.

- **Copy** keeps how the elements are drawn, beside the text on the clipboard: boxes, sizes, ports, lines, bends and labels, and the views inside the copied elements.
- **Paste** gives this drawing the new names and puts it in the stored layout before the page is laid out (`packages/layout/src/paste.ts`). To the layout the copy was there already.
- **The originals stay**, also where the copy lies over them (a duplicate goes 20 px aside). Their lines do not bend around it.
- **A frame** the copy goes into grows to hold it.
- **Lanes** stand in a row, so copied lanes that would land among the others go after the last one.
- **Text from elsewhere**, or a copy pasted without a pointer in another view, is still placed by the layout. The second one brings its insides.

## Also

The eye button (a quick look inside, ADR-0011) is only in the viewer now. In the editor it did the same as the arrow next to it.
