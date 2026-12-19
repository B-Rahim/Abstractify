# A local CLI serves the browser UI; diagrams live as files in a Git repo

Diagrams belong in a docs Git repo, next to the work they describe, and are reviewed like code. A plain website can't freely read and write a local repo. The File System Access API is Chromium-only and gives agents nothing. So a local CLI runs a small server that hosts the browser editor at `localhost`, the way Storybook or Vite work. The same CLI gives agents and CI `check`, `fmt` and `export`, so one tool serves humans, agents and pipelines.

## Considered options

- **Hosted web app with its own storage.** Rejected: diagrams would live outside the repo and Git review.
- **Pure web app using the File System Access API.** Rejected: browser-limited and no CLI for agents.
