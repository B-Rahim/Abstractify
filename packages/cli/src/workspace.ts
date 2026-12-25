import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import type { ProjectInput, SourceFile } from '@abstractify/core';
import { isRoot, readConfig, readSources, withRoot } from '@abstractify/core/node';

/**
 * The project folder as the editor sees it (ADR-0012): the files it may read
 * and write, each with a version, so an edit made against an old version is
 * refused instead of overwriting a newer one (an agent or another tab may have
 * written in between). The DSL stays the source of truth: the server only
 * stores text; parsing, edits and layout happen in the browser.
 */
export interface Snapshot {
  project: ProjectInput;
  /** Why `abstractify.yml` could not be read; the last good settings (or defaults) are used. */
  configError?: string;
  /** Every editable file's version: `.abs` files, their layout sidecars (by sidecar path) and `abstractify.yml`. */
  versions: Record<string, string>;
  /** Where the project is on this computer. */
  folder: string;
  /** Layout sidecars by diagram file, as stored (any version). */
  sidecars: Record<string, unknown>;
}

/**
 * A refused sidecar write also says which version of the diagram's text is on
 * disk (`textVersion`): the layout was for another one.
 */
export type WriteResult = { ok: true; version: string } | { ok: false; conflict: true; text: string | null; version: string | null; textVersion?: string | null } | { ok: false; error: string };

/** The diagram text a layout was laid out for: a sidecar is written only for the text on disk. */
export interface LayoutFor {
  file: string;
  version: string | null;
}

/** `system.abs` → `system.layout.json`. */
export const sidecarOf = (file: string) => file.replace(/\.abs$/, '.layout.json');

export interface Change {
  file: string;
  /** The client that made the change, when it came through `write` (it does not need to hear it back). */
  by?: string;
  /** New text, or null when the file was deleted. */
  text: string | null;
  version: string | null;
}

export const versionOf = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16);

/** Files the editor may write: diagram files, their sidecars and the project settings. */
export function writable(file: string): boolean {
  return /\.abs$/.test(file) || /\.layout\.json$/.test(file) || file === 'abstractify.yml';
}

export class Workspace {
  readonly root: string;
  /** What the server last read or wrote, by file. */
  private known = new Map<string, string>();
  private watcher: FSWatcher | undefined;
  private config: ReturnType<typeof readConfig> | undefined;
  private realRoot: string;

  constructor(dir: string) {
    this.root = resolve(dir);
    this.realRoot = realpathSync(this.root);
  }

  /** Whether `full` is really inside the project, following links (a junction must not lead out). */
  private inside(full: string): boolean {
    let p = full;
    // The file may not exist yet: check the nearest existing folder above it.
    while (!existsSync(p)) {
      const up = dirname(p);
      if (up === p) return false;
      p = up;
    }
    const real = realpathSync(p);
    return real === this.realRoot || real.startsWith(this.realRoot + sep);
  }

  /** Resolves a project-relative path, refusing anything outside the project or not editable. */
  private pathOf(file: string): string | undefined {
    if (!writable(file) || file.includes('\0')) return undefined;
    // Project paths use `/`. Elsewhere than on Windows these would be odd but valid names, which Windows then can't open.
    if (/^[A-Za-z]:|\\/.test(file)) return undefined;
    const full = resolve(this.root, file);
    const rel = relative(this.root, full);
    if (!rel || rel.startsWith('..') || resolve(rel) === rel || rel.split(sep).some((p) => p.startsWith('.') || p === 'node_modules')) return undefined;
    if (!this.inside(full)) return undefined;
    return full;
  }

  private readText(file: string): string | null {
    const full = this.pathOf(file);
    if (!full || !existsSync(full) || !statSync(full).isFile()) return null;
    return readFileSync(full, 'utf8');
  }

  snapshot(): Snapshot {
    let configError: string | undefined;
    try {
      this.config = readConfig(this.root);
    } catch (e) {
      configError = `abstractify.yml: ${(e instanceof Error ? e.message.split('\n')[0]! : String(e)).replace(/[:.\s]+$/, '')}`;
      this.config ??= { name: this.root.split(/[\\/]/).pop() ?? 'project', root: 'main.abs', libraries: [] };
    }
    const config = this.config!;
    const files = this.sources();
    const versions: Record<string, string> = {};
    // Only what the server has not seen yet becomes known here: a change still
    // being debounced must still be reported to the tabs already open.
    const remember = (file: string, version: string) => {
      versions[file] = version;
      if (!this.known.has(file)) this.known.set(file, version);
    };
    for (const f of files) remember(f.file, versionOf(f.text));
    const yml = this.readText('abstractify.yml');
    if (yml !== null) remember('abstractify.yml', versionOf(yml));
    const sidecars: Record<string, unknown> = {};
    for (const f of files) {
      const p = sidecarOf(f.file);
      const text = this.readText(p);
      if (text === null) continue;
      remember(p, versionOf(text));
      try {
        sidecars[f.file] = JSON.parse(text);
      } catch {
        // A broken sidecar is laid out again from scratch.
      }
    }
    return {
      project: { ...config, files, ...(yml !== null ? { configFile: 'abstractify.yml' } : {}) },
      ...(configError ? { configError } : {}),
      versions,
      folder: this.root,
      sidecars,
    };
  }

  /** The project's diagram files, without any reached through a link to outside it. */
  private sources(): SourceFile[] {
    return readSources(this.root).filter((f) => this.pathOf(f.file) !== undefined);
  }

  /**
   * Writes `text` if the file is still at `base` (null: the file must not exist).
   * A layout sidecar is written only for the diagram text it was laid out for
   * (`layoutFor`, required): another program may have changed both, and a
   * layout made for older text, or on top of an older layout, must not replace
   * theirs.
   */
  write(file: string, text: string, base: string | null, layoutFor?: LayoutFor): WriteResult {
    const full = this.pathOf(file);
    if (!full) return { ok: false, error: `\`${file}\` is not a file the editor may write` };
    const sidecar = file.endsWith('.layout.json');
    if (sidecar && (!layoutFor || sidecarOf(layoutFor.file) !== file)) return { ok: false, error: `a layout is written with the diagram text it is for` };
    const current = this.readText(file);
    const now = current === null ? null : versionOf(current);
    if (sidecar) {
      const t = this.readText(layoutFor!.file);
      const textVersion = t === null ? null : versionOf(t);
      if (now !== base || textVersion !== layoutFor!.version) return { ok: false, conflict: true, text: current, version: now, textVersion };
    } else if (now !== base) return { ok: false, conflict: true, text: current, version: now };
    const version = versionOf(text);
    mkdirSync(dirname(full), { recursive: true });
    // Write then rename, so a watcher or an agent never reads half a file.
    const tmp = join(dirname(full), `.${Math.random().toString(36).slice(2)}.tmp`);
    try {
      writeFileSync(tmp, text);
      renameSync(tmp, full);
    } finally {
      rmSync(tmp, { force: true });
    }
    this.known.set(file, version);
    return { ok: true, version };
  }

  /**
   * Deletes a diagram file (a page) if it is still at `base`, with its layout
   * sidecar. The project opens on its main page, so that one goes only when
   * `next`, another page, takes its place: `abstractify.yml` then names `next`,
   * and the answer has the new settings.
   */
  remove(file: string, base: string, next?: string): WriteResult & { settings?: { text: string; version: string } } {
    const full = this.pathOf(file);
    if (!full || !file.endsWith('.abs')) return { ok: false, error: `\`${file}\` is not a page the editor may delete` };
    let config = this.config;
    let broken = false;
    try {
      config = readConfig(this.root);
    } catch {
      broken = true; // the last good settings say which page is the main one
    }
    const main = isRoot(config ?? { root: 'main.abs' }, file);
    if (main) {
      if (broken) return { ok: false, error: `\`${file}\` is the project's main page, and abstractify.yml has an error: correct it first` };
      if (next === undefined) return { ok: false, error: `\`${file}\` is the project's main page: another page has to take its place` };
      if (!next.endsWith('.abs') || isRoot({ root: next }, file) || this.readText(next) === null) return { ok: false, error: `\`${next}\` can't take the place of the main page` };
    }
    const current = this.readText(file);
    const now = current === null ? null : versionOf(current);
    if (now !== base) return { ok: false, conflict: true, text: current, version: now };
    let settings: { text: string; version: string } | undefined;
    if (main) {
      // The settings first: if the page can't be deleted then, they are put back.
      const yml = this.readText('abstractify.yml');
      const text = withRoot(yml ?? '', next!);
      const r = this.write('abstractify.yml', text, yml === null ? null : versionOf(yml));
      if (!r.ok) return 'conflict' in r ? { ok: false, error: 'abstractify.yml was changed just now: try again' } : r;
      settings = { text, version: r.version };
      try {
        rmSync(full, { force: true });
      } catch (e) {
        if (yml !== null) this.write('abstractify.yml', yml, r.version);
        else {
          rmSync(join(this.root, 'abstractify.yml'), { force: true });
          this.known.delete('abstractify.yml');
        }
        throw e;
      }
      this.config = readConfig(this.root);
    } else rmSync(full, { force: true });
    this.known.delete(file);
    const side = this.pathOf(sidecarOf(file));
    if (side && existsSync(side)) {
      rmSync(side, { force: true });
      this.known.delete(sidecarOf(file));
    }
    return { ok: true, version: '', ...(settings ? { settings } : {}) };
  }

  /**
   * Calls `onChange` for changes made by someone else (an agent, an editor, git).
   * The server's own writes are recognised by their version and not reported.
   */
  watch(onChange: (c: Change) => void, onError: (e: Error) => void = () => {}): void {
    let timer: NodeJS.Timeout | undefined;
    const pending = new Set<string>();
    let rescan = false;
    const flush = () => {
      timer = undefined;
      try {
        const files = new Set(pending);
        pending.clear();
        if (rescan) {
          // A folder was added, removed or renamed: compare every diagram file with what is known.
          rescan = false;
          for (const f of this.sources()) files.add(f.file);
          for (const f of this.known.keys()) if (f.endsWith('.abs')) files.add(f);
        }
        for (const file of [...files].sort()) {
          const text = this.readText(file);
          const version = text === null ? null : versionOf(text);
          if ((this.known.get(file) ?? null) === version) continue;
          if (version) this.known.set(file, version);
          else this.known.delete(file);
          onChange({ file, text, version });
        }
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    };
    this.watcher = watch(this.root, { recursive: true }, (_event, name) => {
      if (!name) return;
      const file = name.split(sep).join('/');
      if (/(^|\/)(\.|node_modules\/)/.test(file)) return;
      if (/\.abs$|^abstractify\.yml$/.test(file)) pending.add(file);
      else if (!/\.[a-z0-9]+$/i.test(file)) rescan = true; // most likely a folder
      else return;
      clearTimeout(timer);
      timer = setTimeout(flush, 80);
    });
    this.watcher.on('error', (e) => onError(e));
  }

  close(): void {
    this.watcher?.close();
  }

  /**
   * Saves a picture into the project's `images/` folder and returns its path,
   * which diagrams name in `icon:`. A picture already there with the same bytes
   * is reused; another one with the same name gets `-2`, `-3`…
   */
  saveImage(name: string, bytes: Buffer): { ok: true; file: string } | { ok: false; error: string } {
    const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
    if (!IMAGE_TYPES[ext]) return { ok: false, error: `\`${name}\` is not a picture the editor takes (${Object.keys(IMAGE_TYPES).join(', ')})` };
    const stem = (name.replace(/\.[^.]*$/, '').replace(/^.*[\\/]/, '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'image').slice(0, 60);
    const dir = join(this.root, 'images');
    if (!this.inside(dir)) return { ok: false, error: 'the images folder leads out of the project' };
    mkdirSync(dir, { recursive: true });
    for (let n = 1; ; n++) {
      const file = `images/${stem}${n > 1 ? `-${n}` : ''}.${ext === 'jpeg' ? 'jpg' : ext}`;
      const full = join(this.root, file);
      if (existsSync(full)) {
        if (readFileSync(full).equals(bytes)) return { ok: true, file };
        continue;
      }
      writeFileSync(full, bytes);
      return { ok: true, file };
    }
  }

  /** A picture of the project (as `icon:` names it), or null if it is not one or not there. */
  readImage(file: string): { bytes: Buffer; type: string } | null {
    const ext = (file.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
    const type = IMAGE_TYPES[ext];
    if (!type || file.includes('\0')) return null;
    const full = resolve(this.root, file);
    const rel = relative(this.root, full);
    if (!rel || rel.startsWith('..') || resolve(rel) === rel || rel.split(sep).some((p) => p.startsWith('.') || p === 'node_modules')) return null;
    if (!existsSync(full) || !statSync(full).isFile() || !this.inside(full)) return null;
    return { bytes: readFileSync(full), type };
  }
}

/** Pictures a diagram may show, by extension. */
export const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
