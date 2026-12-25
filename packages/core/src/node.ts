import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { isScalar, parse as parseYaml, parseDocument } from 'yaml';
import { buildProject, normalizePath, type SourceFile } from './build.js';
import type { Project } from './model.js';

export interface ProjectConfig {
  name: string;
  root: string;
  libraries: string[];
}

export function readConfig(dir: string): ProjectConfig {
  const file = join(dir, 'abstractify.yml');
  const raw = existsSync(file) ? (parseYaml(readFileSync(file, 'utf8')) ?? {}) : {};
  return {
    name: typeof raw.name === 'string' ? raw.name : dir.split(/[\\/]/).filter(Boolean).pop() ?? 'project',
    root: typeof raw.root === 'string' ? raw.root : 'main.abs',
    libraries: Array.isArray(raw.libraries) ? raw.libraries.map(String) : [],
  };
}

/** The text of `abstractify.yml` with another main page; the rest, comments included, stays as written. */
export function withRoot(yml: string, root: string): string {
  const doc = parseDocument(yml);
  if (doc.errors.length) throw doc.errors[0]!;
  const now = doc.get('root', true);
  if (isScalar(now) && typeof now.value === 'string' && now.range) return yml.slice(0, now.range[0]) + JSON.stringify(root) + yml.slice(now.range[1]);
  doc.set('root', root);
  return doc.toString();
}

/** Whether `file` is the main page the settings name (`./main.abs` is `main.abs`). */
export const isRoot = (config: Pick<ProjectConfig, 'root'>, file: string): boolean => normalizePath(config.root) === normalizePath(file);

/** Every `.abs` file under `dir`, with paths relative to it (forward slashes). */
export function readSources(dir: string): SourceFile[] {
  const out: SourceFile[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const full = join(d, name);
      const st = lstatSync(full);
      // Links (and Windows junctions) are not followed: they may lead out of the project, or loop.
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (st.isFile() && name.endsWith('.abs')) out.push({ file: relative(dir, full).split(sep).join('/'), text: readFileSync(full, 'utf8') });
    }
  };
  walk(dir);
  return out;
}

/** Loads and builds the project in `dir` (the folder holding abstractify.yml). */
export function loadProject(dir: string): Project {
  const config = readConfig(dir);
  return buildProject({
    ...config,
    files: readSources(dir),
    configFile: 'abstractify.yml',
    hasPicture: (path) => {
      const p = resolve(dir, path);
      return p.startsWith(resolve(dir) + sep) && existsSync(p);
    },
  });
}
