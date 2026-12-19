import type { Diagnostic, SourceSpan } from './diagnostics.js';

export type Scalar = string | number | boolean;
export type AttrValue = Scalar | AttrValue[] | { [key: string]: AttrValue };
export type StyleMap = Record<string, Scalar>;

/** An element of a diagram. Its `path` (e.g. `node.pwr.batt`) is its stable identity. */
export interface Element {
  id: string;
  path: string;
  /** The kind as written, e.g. `sensor`, `hardware.sensor` or a module name. */
  kind: string;
  /** Human name of the kind, for the details panel. */
  kindLabel: string;
  /** The core shape the kind renders as. */
  shape: string;
  label: string;
  description?: string;
  tech?: string;
  link?: string;
  tooltip?: string;
  tags: string[];
  /** Inline style plus the kind's default style. Tag styles are applied by the renderer. */
  style: StyleMap;
  metadata: Record<string, AttrValue>;
  /** Whether the element is shown as a single block (drill in to see its children). */
  collapsed: boolean;
  /** Set when the element is an instance of a module. */
  instanceOf?: string;
  /** Explicit ports (module instances only). Inferred ports are computed per view by the layout. */
  ports: Port[];
  children: Element[];
  span: SourceSpan;
}

export interface Port {
  id: string;
  label: string;
  description?: string;
}

/** A connection endpoint: an element, or an explicit port on a module instance. */
export interface Endpoint {
  path: string;
  port?: string;
}

export interface Connection {
  /** Stable id: `owner.name` for named connections, otherwise derived from the endpoints. */
  id: string;
  name?: string;
  from: Endpoint;
  to: Endpoint;
  /** `a <- b` is stored as `b -> a`, so direction is never "back". */
  direction: 'forward' | 'both' | 'none';
  label?: string;
  type?: string;
  description?: string;
  tags: string[];
  style: StyleMap;
  metadata: Record<string, AttrValue>;
  /** Path of the container the connection belongs to ('' for the top level). */
  owner: string;
  span: SourceSpan;
}

export interface Diagram {
  file: string;
  title: string;
  elements: Element[];
  /** Every connection of the diagram, at any depth, with absolute endpoints. */
  connections: Connection[];
  /** Tag style rules: project theme first, overridden by the file's own rules. */
  tagStyles: Record<string, StyleMap>;
}

export interface KindInfo {
  name: string;
  label: string;
  library?: string;
  shape: string;
  icon?: string;
  style: StyleMap;
}

export interface Project {
  name: string;
  /** File of the root diagram. */
  root: string;
  diagrams: Diagram[];
  kinds: Record<string, KindInfo>;
  modules: string[];
  diagnostics: Diagnostic[];
}

/** Visits every element of a tree, parents before children. */
export function* walkElements(elements: Element[]): Generator<Element> {
  for (const e of elements) {
    yield e;
    yield* walkElements(e.children);
  }
}

export function findElement(elements: Element[], path: string): Element | undefined {
  let level = elements;
  let found: Element | undefined;
  for (const id of path.split('.')) {
    found = level.find((e) => e.id === id);
    if (!found) return undefined;
    level = found.children;
  }
  return found;
}

export function parentPath(path: string): string {
  const i = path.lastIndexOf('.');
  return i < 0 ? '' : path.slice(0, i);
}
