import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import type { ProjectInput, SourceFile } from '@abstractify/core';
import { builtinLibraries, readConfig, readSources } from '@abstractify/core/node';

/**
 * The project folder as the editor sees it (ADR-0012): the files it may read
 * and write, each with a version, so an edit made against an old version is
 * refused instead of overwriting a newer one (an agent or another tab may have
 * written in between). The DSL stays the source of truth: the server only
 * stores text; parsing, edits and layout happen in the browser.
 */
export interface Snapshot {
  project: ProjectInput;
  /** Every editable file's version: `.abs` files and `abstractify.yml`. */
  versions: Record<string, string>;
  /** Layout sidecars by diagram file, as stored (any version). */
  sidecars: Record<string, unknown>;
}

export type WriteResult = { ok: true; version: string } | { ok: false; conflict: true; text: string | null; version: string | null } | { ok: false; error: string };

export interface Change {
  file: string;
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

  constructor(dir: string) {
    this.root = resolve(dir);
  }

  /** Resolves a project-relative path, refusing anything outside the project or not editable. */
  private pathOf(file: string): string | undefined {
    if (!writable(file) || file.includes('\0')) return undefined;
    const full = resolve(this.root, file);
    const rel = relative(this.root, full);
    if (!rel || rel.startsWith('..') || resolve(rel) === rel || rel.split(sep).some((p) => p.startsWith('.') || p === 'node_modules')) return undefined;
    return full;
  }

  private readText(file: string): string | null {
    const full = this.pathOf(file);
    if (!full || !existsSync(full)) return null;
    return readFileSync(full, 'utf8');
  }

  snapshot(): Snapshot {
    const config = readConfig(this.root);
    const files: SourceFile[] = readSources(this.root);
    const versions: Record<string, string> = {};
    for (const f of files) {
      versions[f.file] = versionOf(f.text);
      this.known.set(f.file, versions[f.file]!);
    }
    const yml = this.readText('abstractify.yml');
    if (yml !== null) {
      versions['abstractify.yml'] = versionOf(yml);
      this.known.set('abstractify.yml', versions['abstractify.yml']);
    }
    const sidecars: Record<string, unknown> = {};
    for (const f of files) {
      const p = f.file.replace(/\.abs$/, '.layout.json');
      const text = this.readText(p);
      if (text === null) continue;
      this.known.set(p, versionOf(text));
      try {
        sidecars[f.file] = JSON.parse(text);
      } catch {
        // A broken sidecar is laid out again from scratch.
      }
    }
    return {
      project: { ...config, files, builtinLibraries: builtinLibraries(), ...(yml !== null ? { configFile: 'abstractify.yml' } : {}) },
      versions,
      sidecars,
    };
  }

  /**
   * Writes `text` if the file is still at `base` (null: the file must not exist).
   * Sidecars are layout, not content: they are written whatever their version.
   */
  write(file: string, text: string, base: string | null): WriteResult {
    const full = this.pathOf(file);
    if (!full) return { ok: false, error: `\`${file}\` is not a file the editor may write` };
    const current = this.readText(file);
    const now = current === null ? null : versionOf(current);
    if (!file.endsWith('.layout.json') && now !== base) return { ok: false, conflict: true, text: current, version: now };
    const version = versionOf(text);
    this.known.set(file, version);
    mkdirSync(dirname(full), { recursive: true });
    // Write then rename, so a watcher or an agent never reads half a file.
    const tmp = join(dirname(full), `.${Math.random().toString(36).slice(2)}.tmp`);
    writeFileSync(tmp, text);
    renameSync(tmp, full);
    return { ok: true, version };
  }

  /**
   * Calls `onChange` for changes made by someone else (an agent, an editor, git).
   * The server's own writes are recognised by their version and not reported.
   */
  watch(onChange: (c: Change) => void): void {
    const timers = new Map<string, NodeJS.Timeout>();
    this.watcher = watch(this.root, { recursive: true }, (_event, name) => {
      if (!name) return;
      const file = name.split(sep).join('/');
      if (!/\.abs$|^abstractify\.yml$/.test(file) || this.pathOf(file) === undefined) return;
      clearTimeout(timers.get(file));
      timers.set(
        file,
        setTimeout(() => {
          timers.delete(file);
          const text = this.readText(file);
          const version = text === null ? null : versionOf(text);
          if ((this.known.get(file) ?? null) === version) return;
          if (version) this.known.set(file, version);
          else this.known.delete(file);
          onChange({ file, text, version });
        }, 80),
      );
    });
  }

  close(): void {
    this.watcher?.close();
  }
}
