import { splitPortWays } from './port-ways.js';
import { insideSequence } from './sequence.js';
import { findElement, parentPath, walkElements, type Connection, type Diagram, type Element, type Endpoint } from '@abstractify/core';

/**
 * The unpositioned graph of one view. A view shows one container's contents
 * (or the diagram's top level): expanded children become frames, collapsed
 * children and module instances become blocks with ports, and connections to
 * the outside become stubs (ADR-0005, ADR-0006).
 */
export interface GraphNode {
  id: string;
  role: 'element' | 'frame' | 'block' | 'stub';
  element?: Element;
  label: string;
  context?: string;
  parent?: GraphNode;
  children: GraphNode[];
  ports: Map<string, GraphPort>;
  drillable: boolean;
  /** Stubs: keep inbound stubs on the left, outbound on the right. */
  side?: 'first' | 'last';
  /** A lane of a flowchart (ADR-0041): a frame at the top level, always open. */
  lane?: true;
  /** A size a human gave it, kept when the view is arranged afresh. */
  size?: { width: number; height: number };
}

export interface GraphPort {
  id: string;
  label: string;
  explicit: boolean;
  inner?: string;
}

export interface GraphEdge {
  id: string;
  connection: Connection;
  /** Several connections drawn as one line (ADR-0048): all of them, `connection` stands for the first. */
  connections?: string[];
  source: GraphNode;
  sourcePort?: string;
  target: GraphNode;
  targetPort?: string;
}

export interface ViewGraph {
  id: string;
  title: string;
  roots: GraphNode[];
  edges: GraphEdge[];
  /** A flowchart's (`page: flowchart`): its steps read in the order they are written. */
  flow?: true;
}

/** Every container of the diagram gets a view, plus the top level (''). So does each module defined in it, even an empty one. */
export function viewIds(diagram: Diagram): string[] {
  const ids = [''];
  // A sequence gets its view even while empty: a sequence page opens there to draw in it. A lane has none: it is always shown whole.
  for (const el of walkElements(diagram.elements)) if ((el.children.length || el.definition || el.kind === 'sequence') && !(el.kind === 'lane' && !el.path.includes('.')) && !insideSequence(diagram, el.path)) ids.push(el.path);
  return ids;
}

/** `grouped`: one line between two boxes, however many connections there are, and one box per outside part (ADR-0048). */
export function buildViewGraph(diagram: Diagram, viewId: string, grouped = false): ViewGraph {
  const index = new Map<string, GraphNode>();
  const container = viewId ? findElement(diagram.elements, viewId) : undefined;
  if (viewId && !container) throw new Error(`no container \`${viewId}\` in ${diagram.file}`);

  const toNode = (el: Element, parent: GraphNode | undefined, forceOpen: boolean): GraphNode => {
    // A module's own view shows it as a frame even while it is empty, to put parts in.
    // A sequence is always one block here: its inside is laid out by time, in its own view (ADR-0027).
    // A container is a frame from the start, empty too: shapes are dropped into it (draw.io).
    const lane = el.kind === 'lane' && !parent && !viewId;
    const open = lane || (el.children.length > 0 || el.kind === 'container' || (forceOpen && !!el.definition)) && (forceOpen || !el.collapsed) && el.kind !== 'sequence';
    const node: GraphNode = {
      id: el.path,
      role: open ? 'frame' : el.children.length || el.instanceOf ? 'block' : 'element',
      element: el,
      label: el.label,
      children: [],
      ports: new Map(),
      drillable: !lane && (el.children.length > 0 || !!el.definition),
      ...(lane ? { lane } : {}),
    };
    if (parent) node.parent = parent;
    for (const p of el.ports) node.ports.set(p.id, { id: p.id, label: p.label, explicit: true });
    index.set(el.path, node);
    if (open) node.children = el.children.map((c) => toNode(c, node, false));
    return node;
  };

  // The top level shows the diagram, not the modules defined beside it (each has its own view);
  // a file of modules only shows its modules.
  const own = diagram.elements.filter((e) => !e.definition);
  const top = own.length ? own : diagram.elements;
  const roots = container ? [toNode(container, undefined, true)] : top.map((e) => toNode(e, undefined, false));
  const edges: GraphEdge[] = [];
  const stubs = new Map<string, GraphNode>();

  type End = { node: GraphNode; port?: string; inferred?: GraphPort };
  const mapEnd = (ep: Endpoint): End | undefined => {
    let p = ep.path;
    while (p && !index.has(p)) p = parentPath(p);
    const node = p ? index.get(p) : undefined;
    if (!node) return undefined;
    if (p === ep.path) return ep.port ? { node, port: ep.port } : { node };
    // The end is hidden inside a collapsed block: it attaches to an inferred port.
    if (grouped) return { node };
    const key = `in:${ep.path}${ep.port ? '.' + ep.port : ''}`;
    return { node, port: key, inferred: { id: key, label: endLabel(diagram, ep), explicit: false, inner: ep.path } };
  };
  const addInferred = (end: End) => {
    if (end.inferred && !end.node.ports.has(end.inferred.id)) end.node.ports.set(end.inferred.id, end.inferred);
  };

  const stubFor = (end: Endpoint, isSource: boolean): GraphNode => {
    const ep = grouped ? { path: outsidePart(end.path, viewId) } : end;
    const key = `stub:${ep.path}${ep.port ? '.' + ep.port : ''}`;
    let stub = stubs.get(key);
    if (!stub) {
      const el = findElement(diagram.elements, ep.path);
      stub = { id: key, role: 'stub', label: endLabel(diagram, ep), children: [], ports: new Map(), drillable: false, side: isSource ? 'first' : 'last' };
      const ctx = contextOf(diagram, ep.path);
      if (ctx) stub.context = ctx;
      if (el) stub.element = el;
      stubs.set(key, stub);
      roots.push(stub);
    }
    return stub;
  };

  for (const c of diagram.connections) {
    let a = mapEnd(c.from);
    let b = mapEnd(c.to);
    if (!a && !b) continue;
    if (!a || !b) {
      // Only in a drill-in view. A module instance shows its declared ports as
      // its interface, so outside connections to those ports are not repeated.
      if (container?.instanceOf) continue;
      if (!a) a = { node: stubFor(c.from, true) };
      if (!b) b = { node: stubFor(c.to, false) };
    }
    // Between two parts hidden in one block: nothing to see here. From a node to itself: a loop (loop.ts).
    if (a.node === b.node && (a.node.role === 'block' || a.port === b.port) && !(c.from.path === a.node.id && c.to.path === a.node.id)) continue;
    addInferred(a);
    addInferred(b);
    const e: GraphEdge = { id: c.id, connection: c, source: a.node, target: b.node };
    if (a.port) e.sourcePort = a.port;
    if (b.port) e.targetPort = b.port;
    edges.push(e);
  }
  splitPortWays(edges);

  return { id: viewId, title: container ? container.label : '', roots, edges: grouped ? oneLineEach(edges) : edges, ...(diagram.page === 'flowchart' ? { flow: true as const } : {}) };
}

/** The part an outside end belongs to, seen from this view: the largest one the view is not inside of. */
function outsidePart(path: string, viewId: string): string {
  const [a, b] = [path.split('.'), viewId.split('.')];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(0, i + 1).join('.');
}

/** One line for the connections between the same two boxes. Ports a module declares stay apart: they are its pins. */
function oneLineEach(edges: GraphEdge[]): GraphEdge[] {
  const groups = new Map<string, GraphEdge[]>();
  for (const e of edges) {
    const ends = [JSON.stringify([e.source.id, e.sourcePort]), JSON.stringify([e.target.id, e.targetPort])];
    const key = e.source === e.target ? e.id : ends.sort().join();
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()].map((all) => {
    const first = all[0]!;
    if (all.length === 1) return first;
    const same = (e: GraphEdge) => e.source === first.source && e.sourcePort === first.sourcePort;
    const both = all.some((e) => e.connection.direction === 'both');
    const there = both || all.some((e) => e.connection.direction === 'forward' && same(e));
    const back = both || all.some((e) => e.connection.direction === 'forward' && !same(e));
    const named = all.find((e) => e.connection.label)?.connection.label;
    const { relation: _, ...rest } = first.connection;
    const line: GraphEdge = {
      ...first,
      connections: all.map((e) => e.connection.id),
      connection: { ...rest, label: named ? `${named} +${all.length - 1}` : `${all.length} connections`, direction: there && back ? 'both' : there || back ? 'forward' : 'none' },
    };
    if (there || !back) return line;
    // The first one says no direction, and the others come back: the line points their way.
    const { sourcePort, targetPort, ...turned } = line;
    return { ...turned, source: first.target, target: first.source, ...(targetPort ? { sourcePort: targetPort } : {}), ...(sourcePort ? { targetPort: sourcePort } : {}) };
  });
}

/** From here on a page is crowded, when one line between two boxes takes a quarter of its lines away. */
const CROWDED = 30;

/** Whether a page is easier to read with one line between two boxes. Not where each line says what it means: flowcharts, class and entity diagrams. */
export function crowded(diagram: Diagram, viewId: string, full: ViewGraph): boolean {
  if (full.flow || full.edges.length < CROWDED || full.edges.some((e) => e.connection.relation)) return false;
  return buildViewGraph(diagram, viewId, true).edges.length <= full.edges.length * 0.75;
}

/** "UART" for a port, otherwise the element's label. */
function endLabel(diagram: Diagram, ep: Endpoint): string {
  const el = findElement(diagram.elements, ep.path);
  if (!el) return ep.path;
  if (ep.port) {
    const port = el.ports.find((p) => p.id === ep.port);
    return `${el.label} · ${port?.label ?? ep.port}`;
  }
  return el.label;
}

/** Labels of the containers around an element, outermost first. */
function contextOf(diagram: Diagram, path: string): string | undefined {
  const parts: string[] = [];
  for (let p = parentPath(path); p; p = parentPath(p)) {
    const el = findElement(diagram.elements, p);
    if (el) parts.unshift(el.label);
  }
  return parts.length ? parts.join(' › ') : undefined;
}
