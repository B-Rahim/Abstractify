# Abstractify opens in a window of its own

An installed program that opens as one more browser tab, below an address bar, does not feel like a program. Its icon, `abstract edit` and `abstract view` now open a clean window: no tabs, no address bar, the project's name in the title and the green mark as its icon.

- **A browser that is already there, in app mode** (`--app=<address>`), not Electron or a WebView of our own: nothing to add to the download, and the page is the same one as in a tab.
- **Which browser:** the default one if it is Brave, Chrome or Edge, otherwise Edge, then Chrome. The dark or light look and the like are kept in the browser, so the window has the same ones as the tab had. Brave was the user's choice (2026-12-24), as it is their default.
- **A normal tab** when none of these is there or it does not start. That is also how it stays on a Mac.
- **The way back to a tab:** File > **Open in browser**, only shown in a window of its own, and `--browser` in the terminal.
- **Closing and opening stay as they were** ([ADR-0036](./0036-start-window.md)): the program stops 5 minutes after its last window closed, File > Open project takes the window it is used in, and a second start opens a second window.

## How

- `packages/cli/src/app-window.ts` looks for the browsers in Windows' program folders, on Linux on the `PATH`. Newer versions of Windows 11 keep the default browser in `UserChoiceLatest` and leave an outdated one in `UserChoice`, so the first one counts.
- It is the user's normal browser profile. One of our own would be a second browser to the user: a first-run page, no settings, more memory.
- The page's icon is written inside the page, so the exported HTML has it too.

## Consequences

- The window belongs to the browser: quitting the whole browser closes it too, and the browser's own shortcuts, such as F5, still work in it.
- We can't tell whether the browser really showed the window, only that it started.
- A browser installed in an unusual folder is not found; Abstractify then uses the next one, or a tab.
