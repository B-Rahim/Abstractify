import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { buildProject, type SourceFile } from './build.js';
import type { Project } from './model.js';

export interface ProjectConfig {
  name: string;
  root: string;
  libraries: string[];
}

const LIBRARY_DIR = fileURLToPath(new URL('../libraries/', import.meta.url));

/** The library files shipped with Abstractify. */
export function builtinLibraries(): SourceFile[] {
  return readdirSync(LIBRARY_DIR)
    .filter((f) => f.endsWith('.abs'))
    .map((f) => ({ file: `<builtin>/${f}`, text: readFileSync(join(LIBRARY_DIR, f), 'utf8') }));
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
    builtinLibraries: builtinLibraries(),
    configFile: 'abstractify.yml',
  });
}
