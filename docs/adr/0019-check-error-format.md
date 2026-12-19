# `check` errors use the compiler format, with a stable code and a help line

The design left the exact format of `check` errors open, to be settled alongside the agent guide. Agents are the main readers, so we use the format LLMs have seen most, from GCC, Clang, rustc, tsc and D2:

```
system.abs:12:9: error[unknown-kind]: unknown kind `sensr`. Did you mean `sensor`?
  help: Kinds are core shapes (...), kinds from enabled libraries, or modules.
```

- `file:line:column`, 1-based, pointing at the offending token where we can (the kind in `id = kind`), not just the start of the statement.
- A stable kebab-case **code** in brackets. Agents and tests match on it, and it lets us reword messages without breaking anyone.
- One sentence that names the problem and, when there is an obvious fix, states it. "Did you mean" suggestions come from edit distance plus prefix matching, never from guessing across unrelated names.
- An optional indented `help:` line with context: the valid choices, an example, or the rule behind the error.
- At most one syntax error per line, because later errors on a line are usually knock-on effects. Identical diagnostics (a module placed twice) are reported once.

D2 uses the same location prefix but has no codes and only two ad-hoc hints ([research notes](../research/reference-tools.md)). We add the code and the help line because an agent fixes errors without human help only when the message says what to change.
