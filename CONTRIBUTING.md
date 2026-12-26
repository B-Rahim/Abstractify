# Contributing to Abstractify

Thank you for helping. You don't have to write code: a clear bug report, an idea or a better sentence in the docs is just as welcome.

## Report a bug

Open an [issue](https://github.com/B-Rahim/Abstractify/issues) with:

- the release you use, or the commit if you run from source, and your system (Windows or Linux)
- the steps that lead to the problem
- what you expected, and what happened instead; a picture helps
- the smallest diagram that shows it: the `.abs` file, and its `.layout.json` if the problem is in the drawing

Issues are public, so leave out anything confidential from your diagram.

## Suggest a feature

Open an issue before you write code, so we can agree on the idea first. Describe what you are trying to do and where you get stuck. If another tool does it well (draw.io, Vivado, D2...), say which one and how.

## Set up

You need Git, Node 24 and pnpm 10.

```powershell
git clone https://github.com/B-Rahim/Abstractify.git
cd Abstractify
pnpm install
pnpm build
```

Then open an example in the editor:

```powershell
pnpm abs edit corpus/irrigation
```

`pnpm abs` runs the `abstract` command from your copy of the code. Run `pnpm build` again after a change to see it in the editor. The editor saves what you do, so check `git status` for changes to the example before you commit.

## Find your way

| To change | Look in |
|---|---|
| the language, its checks or the formatter | `packages/core` |
| where boxes and lines go | `packages/layout` |
| how diagrams look, and the shared HTML page | `packages/viewer` |
| the editor | `packages/editor` |
| the `abstract` command, and the guide to the language | `packages/cli` |

Read these before a larger change:

- [docs/design.md](docs/design.md): what Abstractify is for, and how it works
- [GLOSSARY.md](GLOSSARY.md): the words we use in the code, the docs and the editor
- [docs/adr](docs/adr): the decisions made so far, and why

## What we aim for

- **For every field.** Abstractify serves electronics and irrigation as much as software. Keep features and examples free of any one industry.
- **Familiar first.** Put commands where people know them from draw.io or Office, and don't invent new gestures.
- **Text and drawing stay in step.** What the editor can draw, the text can say. Positions go in the layout file, never in the text.
- **Fix the cause.** Find out why a problem happens and fix it there, not only in the case that was reported.

## Send a change

1. Fork the repository and make a branch for one topic.
2. Add a test for any change in behaviour. For a bug, write one that fails without your fix. Tests are in the `test` folder of each package.
3. Update the docs your change affects. A change to the language also goes in the [guide](packages/cli/guide.md).
4. If you make a decision that others will need to understand later, add a short record to `docs/adr` with the next free number.
5. Run the checks. Both must pass:

   ```powershell
   pnpm typecheck
   ```

   ```powershell
   pnpm test
   ```

6. Open a pull request to `main`. Say what changes for the user and why, and add a picture if it changes how something looks.

To run only some of the tests while you work, give part of a file name: `pnpm test lanes`.

## Licence

Abstractify is under the [MIT licence](LICENSE). By sending a change, you agree that it is shared under the same licence.
