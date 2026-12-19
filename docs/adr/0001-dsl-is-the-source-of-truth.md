# The DSL file is the source of truth; the canvas writes back to it

Humans draw on a canvas and agents write text, and both must work on the same diagrams. So the DSL file is the only source of truth for structure. Every canvas edit becomes a small text change in that file, and positions live in a separate layout sidecar. One file serves humans, agents and Git review, and moving a box never shows up as a structural change in a diff.

## Considered options

- **One-way (DSL → canvas), canvas read-only.** Rejected: architects need to draw, not only look.
- **The canvas owns the data (JSON), DSL as import/export.** Rejected: agents would write one format and read back another, and Git diffs would be JSON noise.
- **D2 / Mermaid style (text only, no manual positions).** Rejected: hand arrangement is lost on every render.

## Consequences

Two-way sync is the riskiest part of the system. It depends on ADR-0002 (canonical formatting) and ADR-0003 (a strictly declarative DSL), and it gets a throwaway prototype before the editor is built.
