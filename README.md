# Abstractify

Diagrams as code with drill-down, for engineers of every discipline. Write architecture and block diagrams in a small declarative DSL. Agents can write it, `check` explains every mistake, and readers open a single HTML file to drill into each block and follow its connections.

Status: Milestone 1 in progress (DSL, CLI, layout, viewer). The editor comes in Milestone 2. See [docs/design.md](docs/design.md).

## Try it

Requires Node 24 and pnpm.

```powershell
pnpm install
pnpm --filter @abstractify/viewer build
pnpm --filter @abstractify/editor build
pnpm abs:dev check corpus/irrigation
pnpm abs:dev serve corpus/irrigation
```

Then open http://127.0.0.1:4100/ for the editor. Edit `corpus/irrigation/system.abs` in any editor and the canvas follows. The editor saves layouts next to the diagram (`system.layout.json`).

| Command | What it does |
|---|---|
| `abstractify check [dir]` | validate, with errors written for agents (exit code 1 on errors) |
| `abstractify fmt [dir] [--check]` | rewrite files in canonical form |
| `abstractify export [dir] [-o file]` | write one self-contained HTML viewer |
| `abstractify serve [dir]` | open the browser editor on this computer; follows changes made on disk |
| `abstractify guide` | print the [DSL guide for agents](packages/cli/guide.md) |

## Layout of the repo

| Path | What |
|---|---|
| `packages/core` | Langium grammar, model builder, checker, formatter. Headless. |
| `packages/layout` | views per container, ELK layout, layout sidecar, viewer bundle |
| `packages/viewer` | React + React Flow viewer, built into one HTML file |
| `packages/editor` | browser editor served by `abstractify serve`; shares the viewer's canvas |
| `packages/cli` | the `abstractify` command |
| `corpus/` | benchmark systems in Abstractify, D2 and Mermaid; also the regression suite |
| `docs/` | design, ADRs, research notes; vocabulary in [GLOSSARY.md](GLOSSARY.md) |

## Development

```powershell
pnpm test
pnpm typecheck
```

Tests run against the TypeScript sources (the `source` export condition), so no build is needed before testing.
