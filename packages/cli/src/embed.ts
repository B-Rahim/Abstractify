import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig, readSources } from '@abstractify/core/node';
import { scriptJson, sidecarPath } from './commands.js';

/**
 * The project inside its own HTML export (ADR-0037), so Abstractify can open
 * the page as a project again. The pictures are not in here: the page already
 * has them for the viewer (`images` of `abstractify-data`).
 */
export interface EmbeddedProject {
  version: 1;
  name: string;
  root: string;
  libraries: string[];
  /** The diagrams, their layouts and the settings, by their path in the project. */
  files: Record<string, string>;
}

export function embeddedProject(root: string): EmbeddedProject {
  const files: Record<string, string> = {};
  const add = (file: string, full: string) => {
    if (existsSync(full)) files[file] = readFileSync(full, 'utf8');
  };
  add('abstractify.yml', join(root, 'abstractify.yml'));
  for (const f of readSources(root)) {
    files[f.file] = f.text;
    add(f.file.replace(/\.abs$/, '.layout.json'), sidecarPath(root, f.file));
  }
  return { version: 1, ...readConfig(root), files };
}

/** What goes into the page: data the browser never runs. */
export const projectScript = (root: string) => `<script id="abstractify-project" type="application/json">${scriptJson(embeddedProject(root))}</script>\n`;
