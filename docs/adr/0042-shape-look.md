# Shapes have a soft colour by what they are

Every shape was a white box with a grey line until someone picked a colour. The user found other tools' diagrams better looking (2026-12-25) and asked for research first. D2, Eraser and FigJam all start from soft fills with a stronger line of the same hue. Three looks were tried on the user's own diagrams: soft colours by kind of shape, one colour for all, and white paper cards.

## Decision

- **A colour by kind of shape** (`shape-look.ts`): steps and parts blue, decisions amber, storage blue-green, queues violet, documents rose; people, clouds and ovals grey. A colour always means the same, and the shape says it too, so nothing depends on colour alone.
- **Greyed**, to fit the quiet greys of the app (ADR-0034). None is the green of what is chosen.
- **Picked colours win**, whole: with a fill or a line of its own, from the element, a tag or a library kind, a shape is drawn as before.
- **Drawing only.** Nothing is written in the text, sizes do not change, so diagrams made before get the look by themselves.
- **Containers without a colour stay told apart**, more quietly: open ones have a thin tinted line and almost no fill, closed ones a pale fill, dark in the dark theme (it was bright in both).
- Sequence heads have the same colours; lifelines stay grey. Notes, text, icons, UML marks and draw.io's symbols keep the plain look. Classes have their own (ADR-0040).

## Considered

- **One colour for all.** Tidy, but says nothing.
- **White cards with shadows.** Good on their own, lost between containers, and at odds with the flat look of the app.
- **Themes** can come later: the colours are variables in `styles.css`.
