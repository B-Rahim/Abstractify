// Adapter from the M2 prototype's edit API (spikes/dsl-sync) to `applyEdit` in
// core, so the prototype's tests and the independent review's adversarial cases
// run unchanged against the real implementation.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyEdit as coreEdit, buildProject, walkElements, type AttrValue, type EditOp, type Endpoint, type ProjectInput } from '../src/index.js';
import { builtinLibraries, readConfig } from '../src/node.js';

export { comments } from '../src/edit.js';

export type Op =
  | { op: 'add'; parent: string; id: string; kind: string; label?: string }
  | { op: 'connect'; from: string; to: string; label?: string }
  | { op: 'set'; path: string; key: string; value: string }
  | { op: 'unset'; path: string; key: string }
  | { op: 'rename'; path: string; id: string }
  | { op: 'move'; path: string; parent: string }
  | { op: 'delete'; path: string };

/** Accepted and ignored: the real API reads module names from the project. */
export interface EditContext {
  modules?: string[];
}

export interface ShimResult {
  text?: string;
  error?: string;
  idDeltas?: Record<string, string>;
  droppedComments?: string[];
}

const CORPUS = join(import.meta.dirname, '../../../corpus');
const FIXTURES: Record<string, string> = { 'system.abs': 'irrigation', 'pipeline.abs': 'camera-pipeline' };

/** The corpus project of `file`, with `text` as that file's content. */
export function projectFor(file: string, text: string): ProjectInput {
  const dir = join(CORPUS, FIXTURES[file] ?? 'irrigation');
  const cfg = readConfig(dir);
  return {
    name: cfg.name,
    root: file,
    files: [
      { file, text },
      { file: 'modules.abs', text: readFileSync(join(dir, 'modules.abs'), 'utf8') },
    ],
    libraries: cfg.libraries,
    builtinLibraries: builtinLibraries(),
  };
}

/** A value written as DSL source (`"x"`, `true`, `3`) becomes a model value; anything else is a plain string. */
function value(src: string): AttrValue {
  try {
    return JSON.parse(src) as AttrValue;
  } catch {
    return src;
  }
}

function endpoint(project: ProjectInput, file: string, ref: string): Endpoint {
  const d = buildProject(project).diagrams.find((x) => x.file === file);
  const paths = new Set(d ? [...walkElements(d.elements)].map((e) => e.path) : []);
  if (paths.has(ref) || !ref.includes('.')) return { path: ref };
  const i = ref.lastIndexOf('.');
  return { path: ref.slice(0, i), port: ref.slice(i + 1) };
}

export function toCore(project: ProjectInput, file: string, op: Op): EditOp {
  switch (op.op) {
    case 'add':
      return { op: 'addElement', parent: op.parent, id: op.id, kind: op.kind, ...(op.label !== undefined ? { label: op.label } : {}) };
    case 'connect':
      return { op: 'connect', from: endpoint(project, file, op.from), to: endpoint(project, file, op.to), ...(op.label !== undefined ? { label: op.label } : {}) };
    case 'set':
      return { op: 'setAttribute', path: op.path, key: op.key, value: value(op.value) };
    case 'unset':
      return { op: 'setAttribute', path: op.path, key: op.key };
    case 'rename':
      return { op: 'rename', path: op.path, id: op.id };
    case 'move':
      return { op: 'move', path: op.path, parent: op.parent };
    case 'delete':
      return { op: 'deleteElement', path: op.path };
  }
}

export function applyEdit(file: string, text: string, op: Op, _ctx?: EditContext): ShimResult {
  const project = projectFor(file, text);
  const r = coreEdit(project, file, toCore(project, file, op));
  if (!r.ok) return { error: r.error };
  return { text: r.text, idDeltas: r.idDeltas, droppedComments: r.droppedComments };
}
