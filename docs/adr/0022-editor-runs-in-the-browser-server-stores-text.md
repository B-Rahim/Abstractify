# The editor parses and lays out in the browser; `serve` only stores text

`abstractify serve` hosts the editor (ADR-0012). The editor runs `core` and `layout` in the browser: it builds the project, lays it out, applies canvas edits (ADR-0020) and reconciles the layout (ADR-0021) itself. The server only reads and writes files. It knows nothing about the DSL.

- **API.**
  - `GET /api/project` returns the project's `.abs` files, `abstractify.yml`, a version for each file (a content hash, sidecars included), the layout sidecars, and the built-in libraries.
  - `PUT /api/file` takes `{ file, text, base }` and writes only if the file is still at version `base`. Otherwise it answers 409 with the current text, so an edit made against a stale version never overwrites what an agent or another tab wrote in between. A layout sidecar has a version too, and its write also names the diagram text it was laid out for (`for: { file, version }`): it is written only on top of the layout it was made from, and only while that text is on disk. Otherwise the 409 also gives the text's current version. Git or an agent may change a diagram and its layout together; the editor hears the two changes one after the other, and a layout fitted to the old text must not replace theirs. The editor then takes their layout, and saves none until it has their text (canvas feedback item 14, 2026-12-19).
  - `GET /api/events` streams changes made on disk by others. The server recognises its own writes by their version and doesn't echo them back.
- **Writes are atomic.** The server writes a temporary file and renames it, so a watcher or an agent never reads half a file.
- **Protections.** The server listens on 127.0.0.1 by default. A page from another site must not be able to read or write the project, so:
  - a request whose `Host` is not this server is refused, which stops DNS rebinding;
  - a request whose `Origin` is another site is refused;
  - writes must be JSON, which a cross-site form cannot send without a preflight;
  - every API call carries a random token, which the server puts in the editor page it serves.
- **Only diagram files, sidecars and `abstractify.yml` can be written,** and only inside the project, never in dot-folders or `node_modules`.

LikeC4 instead sends semantic change operations over Vite's websocket, and applies them on the server through its language server. It also turns off Vite's host check. We keep the server dumb because the edit logic already lives in `core`. The same code then serves the canvas, the DSL panel and, later, agents. The editor also gets the result of an edit without a round trip.

## Considered options

- **Edits applied on the server (LikeC4).** Rejected: a round trip per edit, and a second place where edit logic runs.
- **File System Access API, no server.** Rejected in ADR-0012.

## DSL panel (M2 slice 5, 2026-12-20)

The DSL panel follows the same rule: the text it shows is the model's text, and typing goes into the model, which builds, lays out and saves it. Edits are not applied in a language server. The panel is Monaco with a Monarch grammar, loaded only when the panel opens. The problems come from `buildProject` and are shown as markers. The server only learned the `.ttf` type, for Monaco's icon font. Undo is in [ADR-0023](./0023-one-undo-history-of-file-snapshots.md).

