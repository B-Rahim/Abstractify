# A standalone executable, built on a version tag

People who only want to use Abstractify should not need Node, pnpm and a checkout. ADR-0013 left room for a single binary; this is it: `abstract.exe` for Windows and `abstract` for Linux, both x64, next to the npm way.

- **Node's own single executable (SEA)**, not Bun or a packer: the program then runs on the same engine as the tests. The price is size, 105 MB on Windows and 140 MB on Linux, since Node is inside.
- **How:** `packages/cli/scripts/executable.mjs` bundles the CLI into one CommonJS file with esbuild, and puts it into a copy of the Node it runs on, with the editor, the viewer page and the guide as assets. Only `packages/cli/src/assets.ts` knows where those files come from: the executable, or the installed packages.
- **Each system builds its own**, as the copy of Node is the builder's. There is no cross-building.
- **It is tried, not just built:** `try-executable.mjs` runs it alone in an empty folder with an empty `PATH`: check, export, guide, and every file of the editor compared with the original.
- **Only on a version tag** (`v*`), the user's choice (2026-12-23): building on every push is too much. `.github/workflows/release.yml` runs the type check and all tests on both systems first, and publishes only if both pass. A tag with a dash (`v0.3.0-m3`) becomes a test version.
- Next to it on Windows is `Abstractify.exe`, the app's icon ([ADR-0036](./0036-start-window.md)).

## Consequences

- The version the program reports is the tag's.
- The files are not signed, so Windows may warn about an unknown publisher. Node's own signature is removed, as it can't be valid any more. Signing needs a paid certificate.
- No Mac version for now: it needs at least an ad-hoc signature after the program is added.
- The CLI's code can't use a top-level `await`, which CommonJS doesn't have.
