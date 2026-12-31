# Abstractify

**Draw it, or write it: the same diagram, as deep as your system goes.**

Abstractify is a diagram editor for engineers of every discipline. Draw blocks and arrows as in draw.io, and every change is kept as short, readable text. Or write the text, by hand or with an AI agent, and get the drawing. Open any block to see what is inside it, and share the whole project as one HTML file that opens in any browser.

![The editor: a drone delivery system, with the shapes on the left, the project's hierarchy below them and the selected block's style on the right](docs/images/editor.png)

## What it does

### Goes as deep as your system

A block can hold a whole diagram. Show its contents in place, fold it away, or open it as a level of its own: what it connects to outside stays visible around it. The bar above the canvas shows where you are and leads into the next level.

![Inside the Cloud block, with the menu that leads into the Flight planner](docs/images/levels.png)

### Text and drawing, always in step

Edit either side and the other follows. The text diffs and reviews like code, and where you put things is kept in a separate file, so moving a block never touches it. `abstract check` explains each mistake with its line and a way to fix it, which is what lets agents write diagrams that work.

![The Cloud level above the text that describes it](docs/images/text.png)

### One file to share

Export the project as a single HTML file. Whoever opens it needs nothing installed, not even a connection: they search, open blocks, follow a part's connections, read its details, or present it step by step.

![The shared page: the flight controller selected, its connections lit up and everything else dimmed](docs/images/reader.png)

### Sequence diagrams

Messages, replies, loops and alternatives, laid out for you in the order they happen. Participants can be any shape.

![A sequence diagram: a customer orders a parcel, a flight is planned and the drone reports its position in a loop](docs/images/sequence.png)

### Class diagrams

Fields and methods with their visibility, every UML relation with its own arrow, and multiplicities.

![A class diagram with an association, a composition, an aggregation and an inheritance](docs/images/classes.png)

### Shapes and icons for any field

Basic, flowchart, UML and database table shapes, searchable icons, and technology logos. Your own pictures too.

![The icon library open beside the diagram](docs/images/icons.png)

### And also

- **Reusable modules** with ports: define a part once, place it many times.
- **Styles by tag**: colour every sensor or every service in one line.
- **Automatic layout** that keeps what you placed by hand.
- **Familiar editing**: snapping, alignment, undo, copy and paste, right-click menus, side panels that hide with a click.
- **Export** as PNG, SVG or HTML from the editor, and as PNG, SVG, PDF or HTML from the command line.
- **Light and dark**, for the window and the canvas separately.

## The text

```
customer = person "Customer"

cloud = container "Cloud" {
  api = rounded  "Orders API" { icon: "api", tech: "Go" }
  db  = cylinder "Orders"     { icon: "postgresql", tech: "PostgreSQL" }

  api -> db "saves"
}

customer -> cloud.api "orders"
```

The whole language is in the [guide](packages/cli/guide.md), written so that an agent can work from it alone (`abstract guide` prints it). The project in the pictures is in [docs/showcase](docs/showcase).

## Download

Each [release](https://github.com/B-Rahim/Abstractify/releases) has the program for Windows and Linux (x64). It needs nothing else installed. On Windows, run the file ending in `-setup.exe` and start Abstractify from the Start menu: it opens in a window of its own, where you open or create a project. The window comes from Brave, Chrome or Edge; without one of them, Abstractify opens as a tab in your browser. It stops by itself a few minutes after you close its last window. The installer needs no administrator, and can add **Open with Abstractify** to the right-click menu of folders (on Windows 11 under **Show more options**).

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

`npm install -g` links the `abstract` command to this folder, so it works from anywhere; after changing the code, run `pnpm build` again. The editor opens in a window of its own. Edit `corpus/irrigation/system.abs` in any editor and the canvas follows. The editor saves layouts next to the diagram (`system.layout.json`).

| Command | What it does |
|---|---|
| `abstract edit [dir] [--port n] [--browser] [--no-open]` | open the editor in a window of its own, or with `--browser` in a normal tab, on the first free port from 4100 |
| `abstract` | open Abstractify to choose or create a project, as its icon does |
| `abstract view [dir] [--browser] [--no-open]` | open the read-only viewer the same way; the project is not changed |
| `abstract check [dir]` | validate, with errors written for agents (exit code 1 on errors) |
| `abstract fmt [dir] [--check]` | rewrite files in canonical form |
| `abstract export [dir] [-o file] [--include-project]` | write one self-contained HTML viewer; with the project in it, Abstractify can open the file and edit a copy |
| `abstract export [dir] --format png` | write pictures of every page and level (`png`, `svg` or `pdf`); `-o page.png` writes one, chosen with `--page` and `--level` |
| `abstract serve [dir]` | run the editor on a fixed port without opening the browser (for scripts) |
| `abstract guide` | print the [DSL guide for agents](packages/cli/guide.md) |

## Layout of the repo

| Path | What |
|---|---|
| `packages/core` | Langium grammar, model builder, checker, formatter. Headless. |
| `packages/layout` | views per container, ELK layout, layout sidecar, viewer bundle |
| `packages/viewer` | React + React Flow viewer, built into one HTML file |
| `packages/editor` | browser editor served by `abstract serve`; shares the viewer's canvas |
| `packages/cli` | the `abstract` command (`abstractify` works too) |
| `corpus/` | benchmark systems in Abstractify, D2 and Mermaid; also the regression suite |
| `docs/` | design, ADRs, research notes, the project and script behind the pictures above (`showcase/`); vocabulary in [GLOSSARY.md](GLOSSARY.md) |

## Development

```powershell
pnpm test
pnpm typecheck
```

Tests run against the TypeScript sources (the `source` export condition), so no build is needed before testing, except for the one that exports a page, which uses the built viewer.

`pnpm executable` builds the standalone program for the system you are on, in `packages/cli/out/`, and `pnpm --filter @abstractify/cli run executable:try` tries it. On Windows, `pnpm --filter @abstractify/cli run installer` then makes the installer ([ADR-0038](docs/adr/0038-windows-installer.md)); it needs [Inno Setup 6](https://jrsoftware.org/isinfo.php). `installer:try` installs and uninstalls it for real.

## Contributing

Bug reports, ideas, better docs and code are all welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to report a problem, set up the project and send a change. Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).

## Licence

Abstractify is under the [MIT licence](LICENSE).
