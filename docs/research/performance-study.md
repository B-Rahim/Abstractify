# Speed, memory and Rust: study

Date: 2026-12-27. The scripts behind the numbers are in `spikes/performance/`. Step 1 was built the same day, see [Step 1 as built](#step-1-as-built); everything before that section describes the code as it was.

## In short

- **Normal projects are already fast.** The showcase (14 shapes on its main page) opens in 0.18 s, drags at 60 frames a second and uses 27 MB in the page.
- **Large pages are slow, and mostly because of our own loops, not because of JavaScript.** On a page of 250 parts, the first layout takes about 30 s, of which ELK takes 1 s.
- **Fixing those loops in TypeScript was tried.** The first layout went from 31 s to 4.4 s, and the layout work of dragging a container from 93 to 32 ms a frame. All 24 generated pages came out exactly the same.
- **Do not rewrite in Rust now.** It would make the same wasteful loops run faster, and cost us a second language in the one core that every part shares (ADR-0013). There is one place where Rust may pay later: a ready-made Rust version of ELK.
- **Memory is not a problem.** Most of it is Node and the browser, which rewriting our algorithms would not change.

## How it was measured

- AMD Ryzen 7 PRO 6850U, 12 GB, Windows 11, Node 24.16, the built packages, and the editor in the Claude desktop browser pane. The showcase was measured in the editor with `abstract.exe` 0.5.0 of 25 December, a little older than main.
- Generated pages: containers of 10 parts, every line labelled, two lines from each container to earlier ones, **everything open on one page**. This is a hard case on purpose: someone who uses levels and closed containers has far fewer shapes on screen.
- One laptop, and few runs for the slow cases. The same first layout varied between 29 and 38 s. Read the numbers as sizes, not to the digit.

## Where the time goes

Medians in ms, unless it says otherwise.

| | Showcase | 60 parts | 250 parts | 500 parts |
|---|---|---|---|---|
| Read one file (parse) | 0.9 | 0.9 | 4 | 10 |
| Edit: rename a label | 13 | 10 | 51 | 114 |
| Edit: connect two parts | 11 | 15 | 50 | 116 |
| Drag a part, layout per frame | 1.3 | 0.7 | 5 | 35 |
| Drag a container, layout per frame | 2.3 | 4 | 81 | 162 |
| **First layout, all levels** | 590 | 700 | **32,000** | **10,300** |

A frame has 16.7 ms at 60 frames a second. The first layout happens once per page: afterwards it is stored in the sidecar.

In the real editor, with 250 parts, layout and drawing together:

| Drag | Time per frame | About |
|---|---|---|
| A container | 106 ms | 9 frames a second |
| A single part | 46 ms | 22 frames a second |
| Either, in the showcase | 16.7 ms | 60 frames a second |

### 1. Leading lines past frame names: the 30 seconds

`clearTitles` in `packages/layout/src/simpler.ts` (ADR-0050) tries up to some 27,000 paths for each stretch of a line that runs through a frame's name. Every path is compared with every box, label and line on the page. At 250 parts this is over 90% of the first layout.

It depends on how many lines run through names more than on size. That is why this 500-part page is faster than the 250-part one.

### 2. Every level is arranged before anything shows

`buildBundle` lays out every level of every page, and ELK runs at least twice for each (downwards and to the right). The 500-part page has 45 more levels behind it, for about 3.5 s of the total. A project of 20 new pages with 60 parts each took 13 s. The user is looking at one page.

### 3. It all runs where the page is drawn

ELK and our layout run on the browser's main thread, so the window does not answer during a long layout.

### 4. Dragging

- **Layout.** For a container, about half is finding places for labels (`freeLabels`) and half is routing. Both compare with the whole page, and the router looks up text keys in its innermost loop.
- **Drawing.** For a single part, layout is 5 to 18 ms of the 46, so most of it is outside layout. Likely causes, from reading the code and **not yet profiled**: `moveNodes` copies every node each frame, and `keepSame` in `Canvas.tsx` writes every shape and line out as text to see what changed.

### 5. Text edits

Two thirds of an edit is changing the text safely: it is formatted three times and checked (ADR-0020). At 50 ms for 250 parts nobody notices. Leave it.

## Memory and size

| | |
|---|---|
| Page memory, showcase / 250 parts | 27 MB / 50 MB (95 MB after two drags, before clean-up) |
| `abstract.exe serve` | 49 MB of its own, mostly Node (an empty Node takes 36 MB in all) |
| 200 undo steps, showcase / 250 parts | 3 MB / 31 MB |
| `abstract.exe` | 105 MB, nearly all Node (ADR-0035) |
| Editor script | 3.0 MB, of which ELK is about 1.6 MB; the text panel is 3.4 MB more, loaded when opened |
| Exported page | 0.94 MB for the showcase, without ELK |
| `abstract check`, program / npm version | 0.32 s / 0.84 s (the program's first start took 3.5 s) |

Sharing unchanged shapes between undo steps was tried: 31 MB became 23.5 MB. Not worth the code.

## What was tried in TypeScript

An experiment changed three files in memory and compared every drawing with the original:

- **`simpler.ts`:** a stretch is compared only with what is beside its own x or y.
- **`reconcile.ts`:** a label is compared only with what is near its line.
- **`route.ts`:** the inner loop reads numbers from arrays instead of building text keys.

| Page | First layout | Drag a container | Drag a part |
|---|---|---|---|
| 120 parts (4 pages) | 1.3–5.2 s → 1.1–1.3 s | 13 → 5–6 ms | 2–9 → 2–4 ms |
| 250 parts (2 pages) | 26–31 s → 4.4–4.9 s | 88–93 → 32–35 ms | 14–18 → 6–10 ms |
| 500 parts (2 pages) | 8.7–9.7 s → 8.1–9.2 s | 181–203 → 50–76 ms | 29–90 → 17–40 ms |

The first idea, remembering each stretch already looked at, gave the same drawings but was slower, and was dropped.

The 500-part page gains little on its first layout because its time is in points 2 and 3 above.

## Step 1 as built

The same three changes, in the product. The first version made the first layout at 500 parts slower (about 10 s became 19 s): on long lines most places are tried once, and gathering everything beside them cost more than it saved. Now each list is gathered only when a path gets far enough to need it.

| Page | First layout | Drag a container, layout | Drag a part, layout |
|---|---|---|---|
| 60 parts (5 pages) | 0.5–1.1 s → 0.5–0.6 s | 3–8 → 2–5 ms | 1–3 ms, no real change |
| 120 parts (5 pages) | 1.4–8.5 s → 1.1–1.4 s | 12–22 → 8–14 ms | 2–9 → 2–6 ms, up to 1 ms slower on two pages |
| 250 parts (2 pages) | 27–33 s → 3.7–4.0 s | 83–85 → 43–45 ms | 12–19 → 7–14 ms |
| 500 parts (2 pages) | 10–12 s → 6.4–7.0 s | 173–204 → 64–88 ms | 26–93 → 18–46 ms |

- The five projects in `corpus/` and `docs/showcase`, and 19 generated pages, are drawn exactly as before, also while dragging and after a drop. Small projects take about as long as they did.
- `packages/layout/test/same-drawing.test.ts` keeps the drawings of two crowded pages, recorded with the old code.
- Frame rates in the real editor were not measured again. A drag also has drawing to do (step 4), so it gains less than the layout numbers say.

## Would Rust help?

**Rewriting our own algorithms: no.**

- The gain is in comparing less, and that works the same in any language. Even if Rust ran the present loops three times faster (an assumption, not measured), 31 s would become 10 s. The TypeScript fix gives 4.4 s.
- `packages/layout` is about 5,900 lines, tuned by many small decisions and shared by the editor, the exported page and the command line. In Rust it would be WebAssembly in each of them, with every drawing copied in and out, up to 60 times a second during a drag.
- Contributors would need a second language and toolchain.

**A Rust version of ELK: maybe, later.** [elk-rs](https://github.com/openedges/elk-rs) (`@openedges/elk-layout`) says it can replace elkjs directly and draws the same as ELK 0.12.2. Its own benchmarks claim it is over 100 times faster than elkjs. We have not run it, and there are reasons to wait:

- the project has 12 stars, and its speed claims come from one Mac;
- its WebAssembly file is 5.4 MB, against 1.6 MB for elkjs;
- its pages do not mention `INCLUDE_CHILDREN` or model order, which we depend on;
- for one large page ELK takes only 1 to 2 s. It adds up only because every level is arranged at once.

**A Rust program instead of Node: no.** It would make the 105 MB download and the 49 MB of memory much smaller. But `check`, `fmt` and `export` need our TypeScript core, so it would have to carry a JavaScript engine or a second copy of the core.

**A Rust parser: no.** Reading a file takes 1 to 10 ms.

## Recommended order

| | Step | What the user gets | Size | Risk |
|---|---|---|---|---|
| 1 | **Done.** Put the three tried changes into the product, with a test that drawings stay the same | No more 30 s waits; half the layout work when dragging a container | Small | Low: same drawings |
| 2 | Arrange the open page first, the other levels when opened or in the background | A new project shows after its first page, not after all | Medium | Medium: search, export and saving expect every level to be there |
| 3 | Run build and layout in a web worker | The window never freezes | Medium | Medium: edits and undo must keep their order |
| 4 | Profile the drawing during a drag, then send the canvas only what moved | Smooth drags on large pages | Medium | Low |
| 5 | Try elk-rs in that worker, only if step 2 still leaves real projects waiting | Faster first layouts | Small to try | Young library |

Small extras, any time: load ELK only when something needs arranging (half the editor script), bundle the npm version of the command as the program already is, and try Node's code cache for the program's start.

**Step 1 alone removes the worst of it.** Steps 2 and 3 matter for whoever opens a large project written by an agent, which has no stored layout yet.

## Run it again

```powershell
pnpm build
node --expose-gc spikes/performance/bench.mjs 60,250,500
node spikes/performance/first-layout.mjs 250
```

To compare two versions of the layout code, copy `packages/layout/dist` to `packages/layout/dist-before`, change the code, build, and run `node spikes/performance/compare.mjs 60,120 3`.

`undo-memory.mjs` in the same folder measures the undo history from a stored layout.

## Sources

- [elk-rs](https://github.com/openedges/elk-rs) and [its JavaScript package](https://github.com/openedges/elk-rs/blob/main/plugins/org.eclipse.elk.js/README.md), read 2026-12-27
- [elkjs](https://github.com/kieler/elkjs), which supports web workers
