# TypeScript everywhere

The editor and the exported viewer must run in a browser, and the CLI, server, editor and viewer all need the same parser, formatter, checker and layout code. D2 chose Go for single-binary installs and paid for it with constant Go↔JavaScript bridging (JS layout engines embedded, a WebAssembly playground). With TypeScript everywhere (as in LikeC4 and Mermaid), one headless core runs unchanged in every host. Distribution is via npm (`npx abstractify`). A single binary can come later through Bun or Node single-executable builds.
