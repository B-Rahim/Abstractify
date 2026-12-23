import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { readConfig } from '@abstractify/core/node';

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

/** Makes a new project in `folder`, which must be new or empty, with `text` as its first page. */
export function createProject(name: string, folder: string, text: string): Created {
  if (!name.trim()) return { ok: false, error: 'Give the project a name.' };
  if (!isAbsolute(folder)) return { ok: false, error: 'Give the whole path of the folder, from the drive or root on.' };
  const full = resolve(folder);
  const st = statSync(full, { throwIfNoEntry: false });
  if (st && !st.isDirectory()) return { ok: false, error: `${full} is a file, not a folder.` };
  if (st && isProject(full)) return { ok: false, exists: true, error: 'There is already a project in this folder.' };
  if (st && readdirSync(full).length) return { ok: false, error: 'This folder has other files in it. Choose a new or empty one.' };
  try {
    mkdirSync(full, { recursive: true });
    // `wx`: never over a file that appeared in between.
    writeFileSync(join(full, 'abstractify.yml'), `name: ${JSON.stringify(name.trim())}\nroot: main.abs\n`, { flag: 'wx' });
    writeFileSync(join(full, 'main.abs'), text, { flag: 'wx' });
  } catch (e) {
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
