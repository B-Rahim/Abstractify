# The author orders, skips and joins the steps of a presentation

ADR-0031 works the steps of a show out from the diagram. The user asked for control over them (2026-12-31), as DrillFlow has, and approved a mockup.

## Decision

**View > Presentation steps** puts the page's steps in the properties' place, one row each. A row is dragged to another place, unticked to be left out, or joined to the one before (**With previous**, PowerPoint's words). **Reset order** goes back to the automatic order; a click on a row selects its shape.

- A step moves only among the steps of its own group (the shapes of one level or frame), and brings what is inside it along. A level shown whole stays first.
- Leaving a step out leaves out what is inside it.
- Two steps are joined only when they are side by side on one level, so that one view shows both.
- A shape added later comes after the one it follows automatically.
- What the author chose is kept in the layout sidecar (`present`), as step keys (`view|node|edge`). It follows renames, is undone like any edit, and goes into the exported HTML. The DSL says nothing about a show.

## Consequences

- Deleting a layout file also forgets the order. So does renaming by deleting a shape and typing a new one.
- Speaker notes and starting from the current shape are still not done.
