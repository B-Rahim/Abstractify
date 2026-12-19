# Canvas edits are written back by splicing the text, then re-printing it

The editor must write every canvas edit (add, connect, set attribute, rename, move, delete) back into the DSL, and keep comments. D2 edits its AST and re-prints the whole file; LikeC4 makes small span edits through the Langium CST but only for a few view properties. We combine the two, because our canonical formatter (ADR-0002) already re-prints files and decides which comments belong to which statement:

1. Normalize the file with the formatter, so every connection already sits in its smallest container and chains are expanded.
2. Splice: small text edits located through the CST (insert before a body's `}`, replace a name or endpoint token, cut and paste a statement with its attached comments). A connection that has to change container is re-added at the top level with absolute paths.
3. Re-print with the formatter, which moves connections into their smallest container and makes their paths relative.
4. Verify by re-parsing: no syntax errors, no comment lost except those of deleted statements (reported to the user), formatting stable, and the model changed exactly as intended. An edit that fails verification is refused, never written.

Each edit returns ID deltas (old path to new path) so positions in the layout sidecar and the selection follow renames and moves. Edits take the project context, not just the file: module names are project-wide, and module instance bodies take attributes only.

Consequence: the first visual edit of a file that was never formatted rewrites the whole file into canonical form. The editor shows that diff the first time. Evidence: [m2-risk-prototypes.md](../research/m2-risk-prototypes.md).

## As built (M2 slice 1, 2026-12-19)

`applyEdit` / `applyEdits` in `@abstractify/core` (`packages/core/src/edit.ts`). Rules settled while building it:

- **Verification is part of every edit.** The result must:
  - parse, and format to itself;
  - keep every comment except those reported in `droppedComments`;
  - add no new kind of error;
  - change the model of the file's elements and connections exactly as intended.

  Anything else is refused with a reason, and nothing is written.
- **Deltas.** `idDeltas` and `connectionDeltas` map old to new, or to `null` when deleted. A batch reports only things that existed before it, and never identity entries.
- **Labels.** An element without a label shows its id, so renaming it changes what it shows. No label is written for it.
- **Named connections.** A named connection keeps its container, because its id depends on it. Its ends outside that container are written as absolute paths. If a new or moved element would shadow one of those paths, the connection moves to the container holding both its ends.
- **Modules are never edited here.**
  - Parts of an instance, and connections inside a module definition (even one in the same file), are refused: "edit the module instead".
  - Attributes on an instance are allowed.
- **Comments.**
  - A comment on the line where a statement ends belongs to that statement, also after `}` or a trailing comma. It is printed above the statement when the statement spans several lines.
  - New statements go above comments that end a body or the file.
  - Comments inside replaced text, such as a list, are reported as dropped.
- **Values are typed** (`AttrValue`) and always quoted or escaped, so no text can be injected. `\r\n` becomes `\n`, and other control characters are refused.
- **Duplicate keys.** A key written twice is already an error. An edit sets the first copy and removes the others.
- **Speed.** About 8 ms per edit on the camera-pipeline corpus.
