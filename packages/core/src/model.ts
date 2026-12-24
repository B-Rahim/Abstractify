import type { Diagnostic, SourceSpan } from './diagnostics.js';
import type { PageType } from './kinds.js';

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
  /** Inline style only. The effective style is kind style < tag styles < inline style. */
  style: StyleMap;
  metadata: Record<string, AttrValue>;
  /** Whether the element is shown as a single block (drill in to see its children). */
  collapsed: boolean;
  /** A class box's rows, as written (ADR-0026). Drawn on class-like shapes only. */
  fields?: string[];
  methods?: string[];
  /** Shown as «stereotype» over the name; `abstract` also sets it in italics. */
  stereotype?: string;
  /** A picture: a built-in icon's name (`database`, `aws`). From the element, else its kind. */
  icon?: string;
  /** On a `sequence`: its messages are numbered (ADR-0027). */
  numbered?: boolean;
  /** On a `case` or a fragment of a sequence: its label as written, if it has one. `label` falls back to the id. */
  guard?: string;
  /** On a `note` in a sequence: `left`, `right` (default) or `over` its participant. */
  side?: string;
  /** Set when the element is an instance of a module. */
  instanceOf?: string;
  /**
   * Set on a module's own definition, shown and edited as an element of the file
   * that defines it: its path is the module name, its children the module's parts.
   */
  definition?: boolean;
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
  /** What the line means: `inheritance`, `composition`... (ADR-0026). */
  relation?: string;
  /** In a sequence: `call` (default), `return`, `async`, `create` or `destroy` (ADR-0027). */
  message?: string;
  /** Text by each end: a multiplicity such as `0..*`. */
  fromLabel?: string;
  toLabel?: string;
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
  /** What the page is for (`page: sequence`), which sets the editor's shapes and how the canvas behaves. Absent: a general page. */
  page?: PageType;
  elements: Element[];
  /** Every connection of the diagram, at any depth, with absolute endpoints. */
  connections: Connection[];
  /** Tag style rules: project theme first, overridden by the file's own rules. */
  tagStyles: Record<string, StyleMap>;
  /** The modules defined in this file, as elements (`definition: true`) apart from the diagram's own. */
  definitions?: Element[];
  /** The connections inside those modules, with absolute endpoints (`RadioLink.tx`). */
  definitionConnections?: Connection[];
}

/** A diagram with its module definitions as top-level elements, for views and editing. */
export function withDefinitions(d: Diagram): Diagram {
  if (!d.definitions?.length) return d;
  return { ...d, elements: [...d.elements, ...d.definitions], connections: [...d.connections, ...(d.definitionConnections ?? [])] };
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
