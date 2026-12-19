# The DSL is strictly declarative: no loops, wildcards or variables

A canvas edit can only be written back if the edited item traces to one DSL statement that affects only that item. Loops (`for i in 1..3`), wildcards (`* -> logger`, D2's `*.style`) and substituted variables (`${db}`) break that rule: deleting one generated item or renaming a substituted label has no unambiguous text edit. So the DSL allows only *references* (modules, tags, library kinds), never constructs that *generate* items or *substitute* values. Each box and each connection on screen is exactly one statement.

## Consequences

- Provenance (which statement produced each canvas item) is tracked from day one. If generative constructs are ever added, each one needs an "unbind" rewrite, and items that come from them stay locked until unbound.
- "Detach" exists from the start for the two reference cases where local divergence is common: module instances and tag styles.
- The DSL is more verbose than D2. That doesn't matter much for agents, and repetition is handled by modules and tags.
