# The tool owns DSL formatting (canonical form)

Canvas edits rewrite DSL files, so hand formatting would be destroyed anyway. Instead the formatter defines one canonical form, like `gofmt`, Prettier or `d2 fmt`, and every save produces it. Comments are attached to the statement that follows them and survive rewrites.

Canonical rules include:
- body order: attributes, then elements, then connections, then styles;
- one connection per line (chains like `a -> b -> c` are accepted when parsing and expanded on save);
- each connection lives in the smallest container that holds both of its ends.

These rules give every statement exactly one home, so the canvas always knows where to write and diffs stay predictable.
