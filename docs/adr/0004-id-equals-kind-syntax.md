# Declarations use `id = kind "Label"`, and every element must be declared

We studied the popular diagram DSLs and adopted the Structurizr / LikeC4 form `id = kind "Label" { ... }`. It avoids traps seen in the others:

- **Implicit creation** (D2, Mermaid, Graphviz): `a -> b` silently creates boxes, so a typo becomes a new element. Here, any undeclared reference is an error.
- **The name doubling as the label** (D2, Mermaid): people rename the id to fix the display text and break references and layout. Here, the id is stable and the label is separate.
- **Punctuation that carries meaning** (Mermaid `[( )]`): hard to read and remember. Here, kinds are words.
- **Silent merging of duplicate declarations** (D2). Here, duplicates are errors.
- **Significant indentation and layout hints in the language** (Mermaid, Graphviz). Here, braces are used, and layout stays out of the DSL.

Module instances use the same form (`telemetry = RadioLink`), and so do connection names (`bus1 = a -> b "SPI"`). Connections are never referred to by index (avoiding D2's `(a -> b)[0]`).
