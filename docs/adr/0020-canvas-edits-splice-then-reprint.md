# Canvas edits are written back by splicing the text, then re-printing it

The editor must write every canvas edit (add, connect, set attribute, rename, move, delete) back into the DSL, and keep comments. D2 edits its AST and re-prints the whole file; LikeC4 makes small span edits through the Langium CST but only for a few view properties. We combine the two, because our canonical formatter (ADR-0002) already re-prints files and decides which comments belong to which statement:

1. Normalize the file with the formatter, so every connection already sits in its smallest container and chains are expanded.
2. Splice: small text edits located through the CST (insert before a body's `}`, replace a name or endpoint token, cut and paste a statement with its attached comments). A connection that has to change container is re-added at the top level with absolute paths.
3. Re-print with the formatter, which moves connections into their smallest container and makes their paths relative.
4. Verify by re-parsing: no syntax errors, no comment lost except those of deleted statements (reported to the user), formatting stable, and the model changed exactly as intended. An edit that fails verification is refused, never written.

Each edit returns ID deltas (old path to new path) so positions in the layout sidecar and the selection follow renames and moves. Edits take the project context, not just the file: module names are project-wide, and module instance bodies take attributes only.

Consequence: the first visual edit of a file that was never formatted rewrites the whole file into canonical form. The editor shows that diff the first time. Evidence: [m2-risk-prototypes.md](../research/m2-risk-prototypes.md).
