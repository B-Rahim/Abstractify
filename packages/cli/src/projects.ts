import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { readConfig } from '@abstractify/core/node';
import { IMAGE_TYPES, writable } from './workspace.js';

/** Where the program keeps its own few files (the recent projects), by the system's habits. */
export function homeDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return join(env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'Abstractify');
  if (platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Abstractify');
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'abstractify');
}

export interface ProjectRef {
  /** Names the project in the editor's address; the same folder always has the same one. */
  id: string;
  name: string;
  folder: string;
}

const MAX_RECENT = 12;

/** The same folder, however it was typed (Windows ignores case). */
const same = (folder: string) => (process.platform === 'win32' ? folder.toLowerCase() : folder);
export const projectId = (folder: string) => createHash('sha1').update(same(resolve(folder))).digest('hex').slice(0, 12);

const isFolder = (p: string) => !!statSync(p, { throwIfNoEntry: false })?.isDirectory();

/** Whether `folder` holds an Abstractify project: its settings file, or a diagram. Looks at this folder only. */
export function isProject(folder: string): boolean {
  return isFolder(folder) && readdirSync(folder).some((f) => f === 'abstractify.yml' || f.endsWith('.abs'));
}

/** The projects opened lately, the last one first; kept in `file`, or only in memory without one. */
export class Recent {
  private list: string[] = [];
  constructor(private file?: string) {}

  /** Read each time: another Abstractify may have written it. */
  private read(): string[] {
    if (this.file) {
      try {
        const data = JSON.parse(readFileSync(this.file, 'utf8')) as { projects?: unknown };
        this.list = Array.isArray(data.projects) ? data.projects.filter((p): p is string => typeof p === 'string' && isAbsolute(p)) : [];
      } catch {
        // None yet, or a broken file: start again.
        this.list = [];
      }
    }
    return this.list;
  }

  add(folder: string): void {
    const full = resolve(folder);
    this.list = [full, ...this.read().filter((f) => same(f) !== same(full))].slice(0, MAX_RECENT);
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ projects: this.list }, null, 1) + '\n');
      renameSync(tmp, this.file);
    } catch {
      // Only a convenience: a project still opens when the list can't be kept.
    }
  }

  /** The folder with this id, if it was opened before. */
  find(id: string): string | undefined {
    return this.read().find((f) => projectId(f) === id);
  }

  /** The ones still there. */
  projects(): ProjectRef[] {
    return this.read().filter(isFolder).map((folder) => ({ id: projectId(folder), name: nameOf(folder), folder }));
  }

  /** Where a new project is put unless the user says otherwise: beside the last one. */
  parent(): string {
    const last = this.read().find(isFolder);
    return last ? dirname(last) : join(homedir(), 'Documents');
  }
}

function nameOf(folder: string): string {
  try {
    return readConfig(folder).name;
  } catch {
    return folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;
  }
}

export type Created = { ok: true; folder: string } | { ok: false; error: string; exists?: boolean };

const settings = (name: string, root = 'main.abs') => `name: ${JSON.stringify(name)}\nroot: ${JSON.stringify(root)}\n`;

/** Makes a new project in `folder`, which must be new or empty, with `text` as its first page, drawn as `layout` if given. */
export function createProject(name: string, folder: string, text: string, layout?: unknown): Created {
  if (!name.trim()) return { ok: false, error: 'Give the project a name.' };
  return fill(folder, { 'abstractify.yml': settings(name.trim()).replace('"main.abs"', 'main.abs'), 'main.abs': text, ...(layout ? { 'main.layout.json': JSON.stringify(layout, null, 1) + '\n' } : {}) });
}

/** A project path that is safe to write on every system, from a file someone sent. */
function safe(file: string): boolean {
  if (file.length > 200 || /[\\<>:"|?*\u0000-\u001f]/.test(file)) return false;
  return file.split('/').every((p) => p !== '' && !p.startsWith('.') && !/[. ]$/.test(p) && p !== 'node_modules' && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p));
}

/**
 * Makes a project from the files of an HTML export (ADR-0037). The file may
 * come from anyone: only diagrams, layouts, settings and pictures are written,
 * and only inside `folder`, which must be new or empty.
 */
export function unpackProject(folder: string, from: { name: string; root: string; files: Record<string, unknown>; images: Record<string, unknown> }): Created {
  const out: Record<string, string | Buffer> = {};
  for (const [file, text] of Object.entries(from.files)) {
    if (typeof text !== 'string' || !writable(file) || !safe(file)) return { ok: false, error: `This HTML file is damaged: \`${file}\` can't be part of a project.` };
    out[file] = text;
  }
  for (const [file, uri] of Object.entries(from.images)) {
    const data = typeof uri === 'string' ? /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]*)$/.exec(uri) : null;
    if (!data || !IMAGE_TYPES[file.split('.').pop()!.toLowerCase()] || !safe(file)) return { ok: false, error: `This HTML file is damaged: \`${file}\` is not a picture.` };
    out[file] = Buffer.from(data[1]!, 'base64');
  }
  if (!Object.keys(out).some((f) => f.endsWith('.abs'))) return { ok: false, error: 'This HTML file is damaged: it has no diagrams.' };
  out['abstractify.yml'] ??= settings(from.name, from.root);
  return fill(folder, out);
}

/** Writes a new project's files, all or none, in a folder that must be new or empty. */
function fill(folder: string, files: Record<string, string | Buffer>): Created {
  if (!isAbsolute(folder)) return { ok: false, error: 'Give the whole path of the folder, from the drive or root on.' };
  const full = resolve(folder);
  const st = statSync(full, { throwIfNoEntry: false });
  if (st && !st.isDirectory()) return { ok: false, error: `${full} is a file, not a folder.` };
  if (st && isProject(full)) return { ok: false, exists: true, error: 'There is already a project in this folder.' };
  if (st && readdirSync(full).length) return { ok: false, error: 'This folder has other files in it. Choose a new or empty one.' };
  const written: string[] = [];
  try {
    mkdirSync(full, { recursive: true });
    for (const [file, data] of Object.entries(files)) {
      const to = join(full, file.split('/').join(sep));
      mkdirSync(dirname(to), { recursive: true });
      // `wx`: never over a file that appeared in between.
      writeFileSync(to, data, { flag: 'wx' });
      written.push(to);
    }
  } catch (e) {
    for (const f of written) rmSync(f, { force: true });
    return { ok: false, error: `Could not create the project: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { ok: true, folder: full };
}

export type Found = { ok: true; folder: string } | { ok: false; error: string };

/** Checks a folder the user chose to open. */
export function findProject(folder: string): Found {
  if (!isAbsolute(folder)) return { ok: false, error: 'Give the whole path of the folder, from the drive or root on.' };
  const full = resolve(folder);
  if (!existsSync(full)) return { ok: false, error: `${full} is no longer there.` };
  try {
    if (!isProject(full)) return { ok: false, error: `There is no Abstractify project in ${full}. To start one, choose New project.` };
  } catch (e) {
    return { ok: false, error: `Could not read ${full}: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { ok: true, folder: full };
}
