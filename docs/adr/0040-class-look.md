# Class boxes have the colour of what they are

A page of classes was grey boxes that all looked alike, hard to read (the user, 2026-12-25, on 12 pages of a real backend). We compared D2 and Eraser on one of those pages. D2 puts the name on a solid band and the types on the right, in code type. Eraser gives a box one colour, for its border and a very faint tint, with an icon by the name.

## Decision

- **One colour per box, and it means something.** Blue is a class, violet an interface, amber one that holds data, red an error. It is on the outline, on the name's band (a light tint) and on a small icon, so the difference is not in the colour alone. None of the four is the green of what is chosen (ADR-0034).
- **It comes from what is written, never from a guess**: the shape, and the `stereotype` (`model`, `entity`, `enumeration`..., `exception`, `error`, `interface`, `protocol`). A class with only fields is not taken for data. So the colour is never wrong about the text, and changing the text changes it. An unknown word is a plain class.
- **The words are offered, never required** (2026-12-25, the user's request: nobody knows that a word changes the colour). The Stereotype field shows the icon and colour its word gives, and its arrow lists the usual words the same way. Any other word can still be typed. The UML palette has a tile for each colour: Class, Interface, Data class (`data`) and Exception (`exception`). The last two are classes with that word already written, not new shapes.
- **A picked colour wins.** A line colour takes the place of the box's own. With a picked fill the box has no band and no colour of its own.
- **Types are lined up on the right**, in code type, and the name is on the left after the icon.
- **An empty compartment is not shown.** A class without rows is its name alone. Its size stays the layout's, so stored layouts do not move, and a double-click under the name still adds a row (ADR-0026): a field, in a class without rows.
- **Zoomed out below 50 %**, where rows cannot be read, a class shows only its name, as large as fits. A picture (Export) always has the rows.

## Considered

- **D2's solid dark bands.** Clearer from afar, but heavy on a page of twenty classes.
- **Eraser's hand-drawn look and hard shadows.** Style without more clarity.
- **A colour per page or folder.** Says where a class is, which its page already says.
- **Themes** (a set of colours for a whole project) can come later; these colours are variables in `styles.css`.
