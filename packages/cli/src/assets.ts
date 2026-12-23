import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import * as sea from 'node:sea';
import { fileURLToPath } from 'node:url';

/**
 * The files the program needs besides its code: the editor, the viewer page and
 * the guide. Installed with npm they are files of the packages; in the
 * standalone executable they are inside it, under the names used here
 * (`scripts/executable.mjs` puts them there).
 */

/** Reads one file of the editor by its path (`assets/x.js`), or gives nothing if there is none. */
export type EditorFiles = (path: string) => Buffer | undefined;

export function viewerTemplate(): string {
  if (sea.isSea()) return sea.getAsset('viewer.html', 'utf8');
  const path = fileURLToPath(import.meta.resolve('@abstractify/viewer/template'));
  if (!existsSync(path)) throw new Error('The viewer is not built. Run `pnpm --filter @abstractify/viewer build` first.');
  return readFileSync(path, 'utf8');
}

export function guideText(): string {
  if (sea.isSea()) return sea.getAsset('guide.md', 'utf8');
  return readFileSync(fileURLToPath(new URL('../guide.md', import.meta.url)), 'utf8');
}

/** The built editor; `dir` reads it from that folder instead. */
export function editorFiles(dir?: string): EditorFiles {
  if (dir === undefined && sea.isSea()) {
    const names = new Set(sea.getAssetKeys());
    return (path) => (names.has(`editor/${path}`) ? Buffer.from(sea.getRawAsset(`editor/${path}`) as ArrayBuffer) : undefined);
  }
  const root = resolve(dir ?? dirname(fileURLToPath(import.meta.resolve('@abstractify/editor/index.html'))));
  return (path) => {
    const full = join(root, path);
    if (!full.startsWith(root + sep) || !statSync(full, { throwIfNoEntry: false })?.isFile()) return undefined;
    return readFileSync(full);
  };
}
