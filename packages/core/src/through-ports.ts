import type { ProjectInput } from './build.js';
import { buildProject } from './build.js';
import { placementsOf, type EditOp } from './edit.js';
import { walkElements, withDefinitions, type Connection, type Element, type Endpoint, type Port, type Project } from './model.js';

/**
 * A line drawn to a part inside a module instance goes through one of the
 * module's ports (ADR-0006, ADR-0033): one that already leads to that part, or
 * a new one. Nothing is changed here: the result says which edits to make.
 */
export type ThroughPorts =
  | {
      ok: true;
      /** The ends to write: an end inside an instance became a port of that instance. */
      from: Endpoint;
      to: Endpoint;
      /** Edits to make first, in this order: new ports, in the files that define the modules. */
      setup: { file: string; ops: EditOp[] }[];
      /** The port each such end goes through. */
      via: { end: 'from' | 'to'; module: string; moduleLabel: string; port: Port; added: boolean; copies: number }[];
    }
  /** Several ports lead there: ask, and call again with `picked` (a port id, or `NEW_PORT`). */
  | { ok: false; why: 'choose'; end: 'from' | 'to'; instance: string; ports: Port[] }
  /** Both ends are in the same instance: that line belongs in the module itself. */
  | { ok: false; why: 'same-module'; module: string; moduleLabel: string }
  | { ok: false; why: 'refused'; error: string };

/** Not an id a port can have. */
export const NEW_PORT = '+';

type Side = 'in' | 'out' | 'io';

export function throughPorts(input: ProjectInput, file: string, from: Endpoint, to: Endpoint, direction: Connection['direction'] = 'forward', picked: { from?: string; to?: string } = {}): ThroughPorts {
  const project = buildProject(input);
  const found = project.diagrams.find((d) => d.file === file);
  if (!found) return { ok: false, why: 'refused', error: `\`${file}\` is not a diagram file; edit diagrams only` };
  const elements = withDefinitions(found).elements;
  const a = instanceAround(elements, from.path);
  const b = instanceAround(elements, to.path);
  const shared = a && (a.path === b?.path || a.path === to.path) ? a : b && b.path === from.path ? b : undefined;
  if (shared) return { ok: false, why: 'same-module', module: shared.instanceOf!, moduleLabel: definition(project, shared.instanceOf!)?.el.label ?? shared.instanceOf! };

  const out: Extract<ThroughPorts, { ok: true }> = { ok: true, from, to, setup: [], via: [] };
  for (const [end, instance] of [['from', a], ['to', b]] as const) {
    if (!instance) continue;
    const side: Side = direction !== 'forward' ? 'io' : end === 'to' ? 'in' : 'out';
    const r = enter(project, instance, out[end], side, direction, out.setup, picked[end]);
    if ('error' in r) return { ok: false, why: 'refused', error: r.error };
    if ('ports' in r) return { ok: false, why: 'choose', end, instance: instance.path, ports: r.ports };
    out[end] = { path: instance.path, port: r.port.id };
    const module = instance.instanceOf!;
    out.via.push({ end, module, moduleLabel: definition(project, module)!.el.label, port: r.port, added: r.added, copies: placementsOf(project, module).length });
  }
  return out;
}

/** The outermost module instance that `path` is a part of. */
function instanceAround(elements: Element[], path: string): Element | undefined {
  for (const e of walkElements(elements)) if (e.instanceOf && path.startsWith(e.path + '.')) return e;
  return undefined;
}

function definition(project: Project, module: string): { file: string; el: Element; connections: Connection[] } | undefined {
  for (const d of project.diagrams) {
    const el = d.definitions?.find((e) => e.path === module);
    if (el) return { file: d.file, el, connections: d.definitionConnections ?? [] };
  }
  return undefined;
}

type Entry = { port: Port; added: boolean } | { ports: Port[] } | { error: string };

/** The port of `instance`'s module that leads to its part `ep`; new ones are added to `setup`. */
function enter(project: Project, instance: Element, ep: Endpoint, side: Side, direction: Connection['direction'], setup: { file: string; ops: EditOp[] }[], picked: string | undefined): Entry {
  const module = instance.instanceOf!;
  const def = definition(project, module);
  if (!def) return { error: `module \`${module}\` is not defined in this project` };
  let inner: Endpoint = { ...ep, path: module + ep.path.slice(instance.path.length) };
  // The part may be inside another module placed in this one: through that one's port first.
  const nested = instanceAround([def.el], inner.path);
  if (nested) {
    const r = enter(project, nested, inner, side, direction, setup, undefined);
    if ('error' in r) return r;
    inner = { path: nested.path, port: 'ports' in r ? r.ports[0]!.id : r.port.id };
  }

  const is = (e: Endpoint, x: Endpoint) => e.path === x.path && e.port === x.port;
  const isPort = (e: Endpoint) => e.path === module && e.port !== undefined;
  const there = new Set<string>();
  for (const c of def.connections) {
    const [port, way]: [Endpoint | undefined, Side] = isPort(c.from) && is(c.to, inner) ? [c.from, 'in'] : isPort(c.to) && is(c.from, inner) ? [c.to, 'out'] : [undefined, 'io'];
    // A port that carries the other direction is not the way in (or out).
    if (port && (c.direction !== 'forward' || way === side)) there.add(port.port!);
  }
  const ports = def.el.ports.filter((p) => there.has(p.id));
  if (picked !== NEW_PORT) {
    const one = picked ? ports.find((p) => p.id === picked) : ports.length === 1 ? ports[0] : undefined;
    if (one) return { port: one, added: false };
    if (ports.length) return { ports };
  }

  // As Make module names them: after the part, and which way the line goes.
  const taken = new Set([...def.el.children.map((c) => c.id), ...def.el.ports.map((p) => p.id)]);
  for (const s of setup) for (const op of s.ops) if (op.op === 'addPort' && op.module === module) taken.add(op.id);
  const base = `${(inner.port ?? inner.path.split('.').pop()!).replace(/-/g, '_')}_${side}`;
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}${i}`;
  const part = [...walkElements([def.el])].find((e) => e.path === inner.path);
  const label = (inner.port !== undefined && part?.ports.find((p) => p.id === inner.port)?.label) || part?.label || id;
  const outside: Endpoint = { path: module, port: id };
  setup.push({
    file: def.file,
    ops: [
      { op: 'addPort', module, id, label },
      { op: 'connect', from: side === 'out' ? inner : outside, to: side === 'out' ? outside : inner, ...(direction === 'forward' ? {} : { direction }) },
    ],
  });
  return { port: { id, label }, added: true };
}
