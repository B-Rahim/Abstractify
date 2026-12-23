# Abstractify

Diagrams as code with drill-down, for engineers of every discipline. Write architecture and block diagrams in a small declarative DSL. Agents can write it, `check` explains every mistake, and readers open a single HTML file to drill into each block and follow its connections.

Status: Milestone 1 in progress (DSL, CLI, layout, viewer). The editor comes in Milestone 2. See [docs/design.md](docs/design.md).

## Download

Each [release](https://github.com/B-Rahim/Abstractify/releases) has the program for Windows and Linux (x64). It needs nothing else installed. On Windows, run the file ending in `-setup.exe` and start Abstractify from the Start menu: it opens in your browser, where you open or create a project. It stops by itself a few minutes after you close its last tab. The installer needs no administrator, and can add **Open with Abstractify** to the right-click menu of folders (on Windows 11 under **Show more options**).

It also adds the `abstract` command to new terminals:

```powershell
abstract edit path\to\project
```

Without installing, unpack the `.zip` and double-click `Abstractify.exe`. On Linux, unpack the `.tar.gz`: `./abstract` for the window, `./abstract edit path/to/project` for a project; put the folder on your `PATH` to call it `abstract` from anywhere. The program is not signed, so Windows may warn about an unknown publisher.

## Saving and sharing

A project is a folder of text files, and the editor saves every change to it by itself (the status bar says so; **File > Show in folder** opens it). To share it, use **File > Export as HTML**: one file that anyone can view in a browser, also offline. With **Include the project** ticked, someone with Abstractify can open that file with **File > Open project > From HTML file** and edit their own copy.

## Run it from source

Requires Node 24 and pnpm.

```powershell
pnpm install
pnpm build
npm install -g ./packages/cli
abstract edit corpus/irrigation
```

`npm install -g` links the `abstract` command to this folder, so it works from anywhere; after changing the code, run `pnpm build` again. The editor opens in your browser. Edit `corpus/irrigation/system.abs` in any editor and the canvas follows. The editor saves layouts next to the diagram (`system.layout.json`).

| Command | What it does |
|---|---|
| `abstract edit [dir] [--port n] [--no-open]` | open the editor in the browser, on the first free port from 4100 |
| `abstract` | open Abstractify to choose or create a project, as its icon does |
| `abstract view [dir] [--no-open]` | open the read-only viewer in the browser; the project is not changed |
| `abstract check [dir]` | validate, with errors written for agents (exit code 1 on errors) |
| `abstract fmt [dir] [--check]` | rewrite files in canonical form |
| `abstract export [dir] [-o file] [--include-project]` | write one self-contained HTML viewer; with the project in it, Abstractify can open the file and edit a copy |
| `abstract serve [dir]` | run the editor on a fixed port without opening the browser (for scripts) |
| `abstract guide` | print the [DSL guide for agents](packages/cli/guide.md) |

## Layout of the repo

| Path | What |
|---|---|
| `packages/core` | Langium grammar, model builder, checker, formatter. Headless. |
| `packages/layout` | views per container, ELK layout, layout sidecar, viewer bundle |
| `packages/viewer` | React + React Flow viewer, built into one HTML file |
| `packages/editor` | browser editor served by `abstractify serve`; shares the viewer's canvas |
| `packages/cli` | the `abstract` command (`abstractify` works too) |
| `corpus/` | benchmark systems in Abstractify, D2 and Mermaid; also the regression suite |
| `docs/` | design, ADRs, research notes; vocabulary in [GLOSSARY.md](GLOSSARY.md) |

## Development

```powershell
pnpm test
pnpm typecheck
```

Tests run against the TypeScript sources (the `source` export condition), so no build is needed before testing, except for the one that exports a page, which uses the built viewer.

`pnpm executable` builds the standalone program for the system you are on, in `packages/cli/out/`, and `pnpm --filter @abstractify/cli run executable:try` tries it. On Windows, `pnpm --filter @abstractify/cli run installer` then makes the installer ([ADR-0038](docs/adr/0038-windows-installer.md)); it needs [Inno Setup 6](https://jrsoftware.org/isinfo.php). `installer:try` installs and uninstalls it for real. A version tag makes GitHub test, build and publish it for Windows and Linux ([ADR-0035](docs/adr/0035-standalone-executable.md)); pushes without a tag build nothing:

```powershell
git tag v0.3.0
git push origin main v0.3.0
```
