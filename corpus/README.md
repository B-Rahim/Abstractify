# Benchmark corpus

Reference systems from different engineering domains. Each is written in Abstractify, D2 and Mermaid, so we can compare the text and the rendered result side by side. The corpus is also the regression suite: `pnpm test` checks and lays out every system here.

| System | Domains | What it exercises |
|---|---|---|
| [irrigation](./irrigation/) | embedded, power, radio, cloud backend, mobile | collapsed container, module instance with ports, cross-level connections, tags, inline style, `link` |
| [camera-pipeline](./camera-pipeline/) | FPGA/VHDL, SoC, industrial control, web | three nesting levels, a module with three ports, undirected bus connections (`--`), connection `type` |
| [uml-shop](./uml-shop/) | software design (UML class diagram) | class rows (`fields`, `methods`), `stereotype`, every `relation`, multiplicities with `from-label`/`to-label` |
| [uml-login](./uml-login/) | software design (UML sequence diagram) | a `sequence` in time order: participants, `message` kinds, self-message, `alt` with `case` parts, `loop`, a note |

## Rules for writing a system

- Write the Abstractify version first, then translate it to D2 and Mermaid as faithfully as each language allows. Where a language can't express something (collapse, ports, modules), say so in a comment at the top of the file rather than faking it.
- Keep examples mixed-domain. No system should read as if the tool were only for one industry.
- Element names and labels must match across the three versions, so the comparison is fair.

## What the comparison shows so far

| | Abstractify | D2 | Mermaid |
|---|---|---|---|
| Reusable module with ports | yes (`module`, `port`) | no: inlined | no: inlined |
| Collapse and drill-down | yes | no | no |
| Typed elements | kinds from libraries (`sensor`, `ipblock`, `service`) | shapes only | shapes only |
| Description, tech, metadata | attributes, shown in the details panel | squeezed into labels | squeezed into labels |
| Typos in references | error from `check` | silently creates a new box | silently creates a new node |
