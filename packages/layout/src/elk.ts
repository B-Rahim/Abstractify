import ElkModule from 'elkjs/lib/elk.bundled.js';
import type { ElkExtendedEdge, ElkNode, ElkPort, LayoutOptions } from 'elkjs/lib/elk-api.js';
import { pointsUp, type Connection } from '@abstractify/core';
import { elementSize, fontSizeOf, lineCount, stubTextWidth, textWidth } from './measure.js';
import { withRoutes } from './reconcile.js';
import { simplerLines } from './simpler.js';
import type { View, ViewEdge, ViewNode, ViewPort } from './types.js';
import { hasLanes, LANE, layoutLanes } from './lanes.js';
import type { GraphEdge, GraphNode, ViewGraph } from './views.js';

// Options borrowed from D2's and Mermaid's ELK adapters (docs/research/reference-tools.md).
const ROOT_OPTIONS: LayoutOptions = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.json.shapeCoords': 'ROOT',
  'elk.json.edgeCoords': 'ROOT',
  'elk.padding': '[top=24,left=24,bottom=24,right=24]',
  'elk.spacing.nodeNode': '36',
  'elk.layered.spacing.nodeNodeBetweenLayers': '64',
  'elk.spacing.edgeNode': '20',
  'elk.spacing.edgeEdge': '14',
  'elk.layered.spacing.edgeNodeBetweenLayers': '22',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '14',
  'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
  'elk.layered.thoroughness': '10',
  'elk.edgeLabels.placement': 'CENTER',
  'elk.edgeLabels.inline': 'true',
  // Model order only at the root: ELK 0.12 crashes with it on compound nodes.
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
};

/** A flowchart's steps in the order they are written: a loop goes back up, and never lifts a later question above an earlier step (ADR-0041). */
const FLOW_OPTIONS: LayoutOptions = { 'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER' };

const FRAME_OPTIONS: LayoutOptions = {
  'elk.padding': '[top=46,left=22,bottom=22,right=22]',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.layered.considerModelOrder.strategy': 'NONE',
  'elk.portConstraints': 'FREE',
  'elk.portLabels.placement': 'OUTSIDE',
};

const BLOCK_OPTIONS: LayoutOptions = {
  'elk.portConstraints': 'FREE',
  'elk.portLabels.placement': 'INSIDE',
  'elk.nodeSize.constraints': 'PORTS PORT_LABELS NODE_LABELS MINIMUM_SIZE',
  'elk.nodeLabels.placement': 'INSIDE V_TOP H_CENTER',
  'elk.spacing.portPort': '14',
  'elk.spacing.labelPortHorizontal': '6',
};

const PORT = 10;
const PANE = { width: 1200, height: 900 };

/** Changes whenever layout settings change, so stored layouts are not reused across them. */
export const LAYOUT_FINGERPRINT = JSON.stringify([ROOT_OPTIONS, FRAME_OPTIONS, BLOCK_OPTIONS, PORT, 'auto-direction', 5, PANE]);
// elkjs is CommonJS with ESM-style typings: unwrap the default export by hand.
type ElkLayouter = { layout(graph: ElkNode): Promise<ElkNode> };
const ElkCtor = ((ElkModule as unknown as { default?: unknown }).default ?? ElkModule) as new () => ElkLayouter;
const elk = new ElkCtor();

/**
 * Lays out a view in both directions and keeps the one that can be shown
 * largest in a typical viewer pane (4:3). ELK cannot wrap long chains inside
 * nested frames, so a long pipeline stays long in either direction; ties go
 * to top-to-bottom, which scrolls more naturally.
 */
export async function layoutGraph(g: ViewGraph, diagram: string): Promise<View> {
  if (hasLanes(g)) return layoutLanes(g, diagram);
  const plain = await bestDirection(g, diagram, new Map());
  const grids = looseGrids(g);
  if (!grids.size) return simplerLines(plain, roundNodes(g));
  // Only where it lets the view be shown larger: a short row stays a row.
  const gridded = await bestDirection(g, diagram, grids);
  return simplerLines(fit(gridded) > fit(plain) * 1.05 ? gridded : plain, roundNodes(g));
}

/** How large a view can be shown in a typical pane. */
const fit = (v: { width: number; height: number }) => Math.min(PANE.width / Math.max(v.width, 1), PANE.height / Math.max(v.height, 1));

async function bestDirection(g: ViewGraph, diagram: string, grids: Grids): Promise<View> {
  const down = await layoutGraphIn(g, diagram, 'DOWN', grids);
  // Class diagrams read with parents above their children (ADR-0026).
  if (g.edges.some((e) => pointsUp(e.connection.relation))) return down;
  const right = await layoutGraphIn(g, diagram, 'RIGHT', grids);
  return fit(right) > fit(down) * 1.05 ? right : down;
}

/** Per frame (undefined: the top level): its nodes without lines, in rows, as one box for ELK. */
type Grids = Map<GraphNode | undefined, Grid>;
interface Grid {
  width: number;
  height: number;
  /** Where each node sits in the box. */
  at: Map<GraphNode, { x: number; y: number }>;
}
const GRID_GAP = 36;

/**
 * ELK can wrap what no line joins only when it lays out each frame on its own
 * (`separateConnectedComponents`); with INCLUDE_CHILDREN it puts all of it in
 * one layer, a single long row. So these nodes are set in rows here, and ELK
 * places them as one box.
 */
function looseGrids(g: ViewGraph): Grids {
  const joined = new Set(g.edges.flatMap((e) => [e.source, e.target]));
  const grids: Grids = new Map();
  const visit = (nodes: GraphNode[], frame: GraphNode | undefined) => {
    const loose = nodes.filter((n) => (n.role === 'element' || n.role === 'block') && !joined.has(n) && !n.ports.size);
    if (loose.length > 3) grids.set(frame, gridOf(loose));
    for (const n of nodes) if (n.role === 'frame') visit(n.children, n);
  };
  visit(g.roots, undefined);
  return grids;
}

/** The nodes in rows, in the order they are written, as many to a row as shows them largest. */
function gridOf(nodes: GraphNode[]): Grid {
  const sizes = nodes.map(leafSize);
  let best: Grid | undefined;
  for (let columns = 1; columns <= nodes.length; columns++) {
    const widths = Array.from({ length: columns }, (_, c) => Math.max(...sizes.filter((_, i) => i % columns === c).map((s) => s.width)));
    const at: Grid['at'] = new Map();
    let y = 0;
    for (let i = 0; i < nodes.length; i += columns) {
      const row = sizes.slice(i, i + columns);
      let x = 0;
      row.forEach((_, c) => (at.set(nodes[i + c]!, { x, y }), (x += widths[c]! + GRID_GAP)));
      y += Math.max(...row.map((s) => s.height)) + GRID_GAP;
    }
    const grid = { width: widths.reduce((a, w) => a + w + GRID_GAP, -GRID_GAP), height: y - GRID_GAP, at };
    if (!best || fit(grid) > fit(best)) best = grid;
  }
  return best!;
}

async function layoutGraphIn(g: ViewGraph, diagram: string, direction: 'DOWN' | 'RIGHT', grids: Grids): Promise<View> {
  const portIds = new Map<string, { node: GraphNode; port: string }>();
  const elkIdOf = (n: GraphNode, port?: string) => (port ? `${n.id}::${port}` : n.id);

  const gridIds = new Map<string, Grid>();
  /** A frame's nodes for ELK, those in a grid as one box. */
  const inside = (nodes: GraphNode[], frame?: GraphNode): ElkNode[] => {
    const grid = grids.get(frame);
    if (!grid) return nodes.map(toElk);
    const id = `${frame?.id ?? ''}::grid`;
    gridIds.set(id, grid);
    const rest = nodes.filter((n) => !grid.at.has(n)).map(toElk);
    return [...rest, { id, width: grid.width, height: grid.height, ...(rest.length ? { layoutOptions: { 'elk.layered.layering.layerConstraint': 'LAST_SEPARATE' } } : {}) }];
  };

  const toElk = (n: GraphNode): ElkNode => {
    const ports: ElkPort[] = [...n.ports.values()].map((p) => {
      const id = elkIdOf(n, p.id);
      portIds.set(id, { node: n, port: p.id });
      return { id, width: PORT, height: PORT, labels: [{ text: p.label, width: textWidth(p.label, true), height: 13 }] };
    });
    if (n.role === 'frame') {
      const min = leafSize(n);
      return { id: n.id, layoutOptions: { ...FRAME_OPTIONS, 'elk.nodeSize.minimum': `(${min.width}, ${min.height})`, 'elk.nodeSize.constraints': 'MINIMUM_SIZE' }, ports, children: inside(n.children, n), edges: [] };
    }
    if (n.role === 'stub') {
      const { width: w, height: h } = leafSize(n);
      return { id: n.id, width: w, height: h, layoutOptions: { 'elk.layered.layering.layerConstraint': n.side === 'first' ? 'FIRST_SEPARATE' : 'LAST_SEPARATE' } };
    }
    const size = leafSize(n);
    if (n.role === 'block') {
      const labelW = Math.max(textWidth(n.label), n.element ? textWidth(n.element.kindLabel, true) : 0) + 32;
      return {
        id: n.id,
        width: Math.max(size.width, labelW),
        height: size.height,
        ports,
        labels: [{ text: n.label, width: labelW, height: 30 + (lineCount(n.label) - 1) * 16 }],
        layoutOptions: { ...BLOCK_OPTIONS, 'elk.nodeSize.minimum': `(${Math.max(size.width, labelW)}, ${size.height})` },
      };
    }
    return { id: n.id, width: size.width, height: size.height, ports };
  };

  const root: ElkNode = { id: '__root', layoutOptions: { ...ROOT_OPTIONS, ...(g.flow ? FLOW_OPTIONS : {}), 'elk.direction': direction }, children: inside(g.roots), edges: [] };

  // Each edge goes into its ends' lowest common frame (Mermaid does the same).
  const elkNodes = new Map<string, ElkNode>();
  const index = (n: ElkNode) => {
    elkNodes.set(n.id, n);
    n.children?.forEach(index);
  };
  index(root);
  const loops = g.edges.filter((e) => e.source === e.target);
  for (const e of g.edges) {
    if (e.source === e.target) continue; // drawn afterwards, over a corner (loop.ts)
    const owner = commonFrame(e.source, e.target);
    // A child points up to its parent: ELK lays the edge out reversed, so the parent comes first.
    const up = pointsUp(e.connection.relation);
    const from = elkIdOf(e.source, e.sourcePort);
    const to = elkIdOf(e.target, e.targetPort);
    const edge: ElkExtendedEdge = { id: e.id, sources: [up ? to : from], targets: [up ? from : to] };
    if (e.connection.label) edge.labels = [{ text: e.connection.label, ...edgeLabelSize(e.connection), layoutOptions: { 'elk.edgeLabels.inline': 'true' } }];
    (owner ? elkNodes.get(owner.id)! : root).edges!.push(edge);
  }

  const out = await elk.layout(root);

  const nodes: ViewNode[] = [];
  const graphNodes = new Map<string, GraphNode>();
  const collect = (n: GraphNode) => {
    graphNodes.set(n.id, n);
    n.children.forEach(collect);
  };
  g.roots.forEach(collect);

  const visit = (en: ElkNode, parent?: string) => {
    for (const [n, p] of gridIds.get(en.id)?.at ?? []) visit({ id: n.id, ...leafSize(n), x: (en.x ?? 0) + p.x, y: (en.y ?? 0) + p.y }, parent);
    const gn = graphNodes.get(en.id);
    if (gn) {
      const vn: ViewNode = {
        id: gn.id,
        role: gn.role,
        label: gn.label,
        drillable: gn.drillable,
        x: en.x ?? 0,
        y: en.y ?? 0,
        width: en.width ?? 0,
        height: en.height ?? 0,
        ports: (en.ports ?? []).map((p) => toViewPort(p, gn, en)),
      };
      if (gn.element) vn.element = gn.element.path;
      if (gn.context) vn.context = gn.context;
      if (parent) vn.parent = parent;
      nodes.push(vn);
    }
    en.children?.forEach((c) => visit(c, gn?.role === 'frame' ? gn.id : parent));
  };
  out.children?.forEach((c) => visit(c));

  const edges: ViewEdge[] = [];
  const visitEdges = (en: ElkNode) => {
    for (const e of (en.edges ?? []) as ElkExtendedEdge[]) {
      const ge = g.edges.find((x) => x.id === e.id)!;
      const points = (e.sections ?? []).flatMap((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]);
      if (pointsUp(ge.connection.relation)) points.reverse();
      const ve: ViewEdge = {
        id: ge.id,
        connection: ge.connection.id,
        source: ge.source.id,
        target: ge.target.id,
        direction: ge.connection.direction,
        points: points.map((p) => ({ x: round(p.x), y: round(p.y) })),
      };
      if (ge.connections) ve.connections = ge.connections;
      if (ge.sourcePort) ve.sourcePort = ge.sourcePort;
      if (ge.targetPort) ve.targetPort = ge.targetPort;
      if (ge.connection.label) {
        ve.label = ge.connection.label;
        const l = e.labels?.[0];
        if (l) ve.labelBox = { x: round(l.x ?? 0), y: round(l.y ?? 0), width: l.width ?? 0, height: l.height ?? 0 };
      }
      edges.push(ve);
    }
    en.children?.forEach(visitEdges);
  };
  visitEdges(out);
  for (const e of loops) {
    const ve: ViewEdge = { id: e.id, connection: e.connection.id, source: e.source.id, target: e.target.id, direction: e.connection.direction, points: [] };
    if (roundLoop(e)) ve.round = true;
    if (e.sourcePort) ve.sourcePort = e.sourcePort;
    if (e.targetPort) ve.targetPort = e.targetPort;
    if (e.connection.label) (ve.label = e.connection.label), (ve.labelBox = { x: 0, y: 0, ...edgeLabelSize(e.connection) });
    edges.push(ve);
  }
  edges.sort((a, b) => g.edges.findIndex((e) => e.id === a.id) - g.edges.findIndex((e) => e.id === b.id));

  const view: View = { id: g.id, diagram, title: g.title, width: Math.ceil(out.width ?? 0), height: Math.ceil(out.height ?? 0), nodes: nodes.map(roundNode), edges };
  // ELK's own lines stay as they are; the loops are added to them.
  return loops.length ? withRoutes(view, { ...view, edges: edges.filter((e) => e.source !== e.target) }) : view;
}

function toViewPort(p: ElkPort, gn: GraphNode, en: ElkNode): ViewPort {
  const gp = gn.ports.get(p.id.slice(gn.id.length + 2))!;
  const x = p.x ?? 0;
  const y = p.y ?? 0;
  const nx = en.x ?? 0;
  const ny = en.y ?? 0;
  const w = en.width ?? 0;
  const h = en.height ?? 0;
  // ELK puts ports on the border; find which one.
  const d = { left: Math.abs(x + PORT / 2 - nx), right: Math.abs(x + PORT / 2 - (nx + w)), top: Math.abs(y + PORT / 2 - ny), bottom: Math.abs(y + PORT / 2 - (ny + h)) };
  const side = (Object.entries(d).sort((a, b) => a[1] - b[1])[0]![0]) as ViewPort['side'];
  const vp: ViewPort = { id: gp.id, label: gp.label, explicit: gp.explicit, side, x: round(x), y: round(y), width: PORT, height: PORT };
  if (gp.inner) vp.inner = gp.inner;
  return vp;
}

function commonFrame(a: GraphNode, b: GraphNode): GraphNode | undefined {
  const chain = (n: GraphNode) => {
    const out: GraphNode[] = [];
    for (let c: GraphNode | undefined = n; c; c = c.parent) if (c.role === 'frame') out.push(c);
    return out;
  };
  const ca = chain(a);
  const cb = new Set(chain(b));
  // An edge from a frame's own port to its child belongs to that frame.
  return ca.find((f) => cb.has(f));
}

/** The least size of a module's frame in its own view. */
export const MODULE_FRAME = { width: 360, height: 240 };

/** The least size of a container with nothing in it. */
export const CONTAINER_FRAME = { width: 200, height: 140 };

/**
 * The size ELK is given for a node without ports, which ELK keeps as is.
 * Frames get their minimum; blocks their size before ports are added.
 */
export function leafSize(n: GraphNode): { width: number; height: number } {
  if (n.size) return n.size;
  if (n.role === 'frame') {
    if (n.lane) return { width: Math.max(textWidth(n.label) + 60, LANE.width), height: LANE.height };
    // A module's own frame starts roomy: it is where its parts go, even before it has any.
    if (n.element?.definition) return { width: Math.max(textWidth(n.label) + 60, MODULE_FRAME.width), height: MODULE_FRAME.height };
    // An empty container has room for a first part.
    if (n.element && !n.element.children.length) return { width: Math.max(textWidth(n.label) + 60, CONTAINER_FRAME.width), height: CONTAINER_FRAME.height };
    return { width: textWidth(n.label) + 60, height: 60 };
  }
  if (n.role === 'stub') return { width: Math.max(stubTextWidth(n.label.replace(/\n/g, ' ')), n.context ? Math.ceil(stubTextWidth(n.context) * 0.875) : 0) + 28, height: n.context ? 40 : 28 };
  const size = n.element ? elementSize(n.element) : { width: 120, height: 54 };
  if (n.role === 'block') {
    const labelW = Math.max(textWidth(n.label), n.element ? textWidth(n.element.kindLabel, true) : 0) + 32;
    return { width: Math.round(Math.max(size.width, labelW)), height: Math.round(size.height) };
  }
  return { width: Math.round(size.width), height: Math.round(size.height) };
}

/** Shapes whose outline follows their box up to the corners, where a loop can start. */
const SQUARE = new Set(['rectangle', 'rounded', 'class', 'interface', 'entity', 'link-table', 'component', 'text']);
/** Whether this is a connection from a node to itself whose outline only meets its box mid-side. */
export function roundLoop(e: GraphEdge): boolean {
  return e.source === e.target && e.source.role === 'element' && !SQUARE.has(e.source.element?.shape ?? 'rectangle');
}

/** The shapes whose outline only meets their box mid-side: a line's end can't slide along it. */
export function roundNodes(g: ViewGraph): Set<string> {
  const out = new Set<string>();
  const visit = (n: GraphNode) => {
    if (n.role === 'element' && !SQUARE.has(n.element?.shape ?? 'rectangle')) out.add(n.id);
    n.children.forEach(visit);
  };
  g.roots.forEach(visit);
  return out;
}

/** The box a line's label takes, at the size it is drawn; `label` is what it says when that is more than its own words. */
export function edgeLabelSize(c: Connection, label = c.label ?? ''): { width: number; height: number } {
  const k = (fontSizeOf(c) ?? 11) / 11;
  return { width: Math.ceil(textWidth(label, true) * k) + 10, height: Math.round((14 + (lineCount(label) - 1) * 14) * k) + 2 };
}

/** Whole pixels: positions relative to a frame then add up exactly (reconcile.ts). */
function round(v: number): number {
  return Math.round(v);
}

function roundNode(n: ViewNode): ViewNode {
  return { ...n, x: round(n.x), y: round(n.y), width: round(n.width), height: round(n.height) };
}
