# Langium for parsing the DSL

We need:
- a syntax tree that keeps comments, for the formatter and canvas write-back;
- error recovery;
- a formatter API;
- a language server for the DSL panel and a future VS Code extension.

Langium provides all of these. LikeC4 uses it, and Mermaid is migrating to it after its old Jison parsers became a maintenance burden. Agent-oriented error messages ("unknown kind `sensr`, did you mean `sensor`?") are layered on top.

## Considered options

- **Hand-written recursive-descent parser.** Full control over errors, and the grammar is small. Kept as the fallback if Langium gets in the way.
- **Parser generators without language-server support** (Jison, Chevrotain alone). Rejected: they repeat Mermaid's experience.
