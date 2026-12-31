/**
 * Layout edits the editor makes directly on the sidecar: dragging nodes, and
 * following renames so positions survive them (ADR-0021).
 */
import type { Sidecar, SidecarView } from './index.js';
import { fitArrows } from './arrows.js';
import { fitLanes } from './lanes.js';
import { forgetFolds, forgetRoutes, hiddenIds, type Fold } from './fold.js';
import { anchorable, portOnBorder, withRoutes } from './reconcile.js';
import { labelAnchor, unkink } from './route.js';
import type { Anchor, ArrowEnd, ShowSetup, View, ViewEdge, ViewNode, ViewPort } from './types.js';

/** Frame padding; matches FRAME_OPTIONS in elk.ts. */
const PAD = { top: 46, left: 22, right: 22, bottom: 22 };

export interface NodeMove {
  /** Node id in the view. */
  id: string;
  /** New absolute top-left corner. */
  x: number;
  y: number;
}

/**
 * Moves nodes the user dragged and pins them. Everything inside a moved frame
 * moves with it, routes inside it keep their shape; frames grow to keep moved
 * nodes inside (a node is kept within its frame's padding); edges whose ends
 * moved, or that a moved node now covers, are routed again.
 * With `preview`, while they are still being dragged: only the lines follow.
 * Frames and lanes make room on release, as the canvas draws them unchanged until then.
 */
export function moveNodes(sidecar: Sidecar, viewId: string, moves: NodeMove[], preview = false): Sidecar {
  const entry = sidecar.views[viewId];
  if (!entry) throw new Error(`no layout for view \`${viewId}\``);
  const nodes = new Map(entry.view.nodes.map((n) => [n.id, { ...n, ports: n.ports.map((p) => ({ ...p })) }]));
  const children = new Map<string, string[]>();
  for (const n of nodes.values()) if (n.parent) children.set(n.parent, [...(children.get(n.parent) ?? []), n.id]);
  const subtree = (id: string): string[] => [id, ...(children.get(id) ?? []).flatMap(subtree)];

  const moved = new Map<string, { dx: number; dy: number }>();
  // Frames before their children, so a child's target position is where it ends up.
  const depthOf = (id: string): number => {
    const n = nodes.get(id);
    return n?.parent ? 1 + depthOf(n.parent) : 0;
  };
  for (const m of [...moves].sort((a, b) => depthOf(a.id) - depthOf(b.id))) {
    const n = nodes.get(m.id);
    if (!n) throw new Error(`no node \`${m.id}\` in view \`${viewId}\``);
    const x = Math.round(m.x);
    const y = Math.round(m.y);
    // A node goes where it is dropped, at the top level too: the view grows left or up (draw.io's
    // endless canvas), and inside a frame the frame grows to hold it, on any side (finish).
    const dx = x - n.x;
    // A lane moves along the row of lanes only, unless they all move.
    const dy = n.lane && [...nodes.values()].some((o) => o.lane && !moves.some((k) => k.id === o.id)) ? 0 : y - n.y;
    if (!dx && !dy) continue;
    for (const id of subtree(m.id)) {
      const c = nodes.get(id)!;
      c.x += dx;
      c.y += dy;
      for (const p of c.ports) {
        p.x += dx;
        p.y += dy;
      }
      const was = moved.get(id);
      moved.set(id, { dx: dx + (was?.dx ?? 0), dy: dy + (was?.dy ?? 0) });
    }
  }

  // Routes between two nodes that moved together keep their shape; routes with
  // one end moved are drawn again.
  const force = new Set<string>();
  const shifted: ViewEdge[] = entry.view.edges.map((e) => {
    const a = moved.get(e.source);
    const b = moved.get(e.target);
    if (!a && !b) return e;
    if (!a || !b || a.dx !== b.dx || a.dy !== b.dy) {
      force.add(e.id);
      return e;
    }
    const out: ViewEdge = { ...e, points: e.points.map((p) => ({ x: p.x + a.dx, y: p.y + a.dy })) };
    if (e.bends) out.bends = e.bends.map((p) => ({ x: p.x + a.dx, y: p.y + a.dy }));
    if (e.labelBox) out.labelBox = { ...e.labelBox, x: e.labelBox.x + a.dx, y: e.labelBox.y + a.dy };
    return out;
  });
  return finish(sidecar, viewId, entry, nodes, shifted, force, { pinned: moves.map((m) => m.id) }, preview);
}

/** Smallest size a resized node may take. */
const MIN = { width: 40, height: 24 };

/**
 * Resizes a node to the rectangle the user dragged (absolute), and pins it:
 * its size and position are a human's now, kept by reconcile. A frame can't
 * shrink past its children; a node stays within its frame's padding; frames
 * around it grow. Its edges are routed again.
 */
export function resizeNode(sidecar: Sidecar, viewId: string, id: string, rect: { x: number; y: number; width: number; height: number }): Sidecar {
  const entry = sidecar.views[viewId];
  if (!entry) throw new Error(`no layout for view \`${viewId}\``);
  const nodes = new Map(entry.view.nodes.map((n) => [n.id, { ...n, ports: n.ports.map((p) => ({ ...p })) }]));
  const n = nodes.get(id);
  if (!n) return sidecar;
  let left = Math.round(rect.x);
  let top = Math.round(rect.y);
  let right = Math.round(rect.x + rect.width);
  let bottom = Math.round(rect.y + rect.height);
  const kids = [...nodes.values()].filter((k) => k.parent === id);
  if (kids.length) {
    left = Math.min(left, Math.min(...kids.map((k) => k.x)) - PAD.left);
    top = Math.min(top, Math.min(...kids.map((k) => k.y)) - PAD.top);
    right = Math.max(right, Math.max(...kids.map((k) => k.x + k.width)) + PAD.right);
    bottom = Math.max(bottom, Math.max(...kids.map((k) => k.y + k.height)) + PAD.bottom);
  }
  // Below the minimum, the dragged edge stops and the opposite edge stays put.
  const draggedLeft = Math.round(rect.x) !== n.x;
  const draggedTop = Math.round(rect.y) !== n.y;
  if (right - left < MIN.width) {
    if (draggedLeft) left = right - MIN.width;
    else right = left + MIN.width;
  }
  if (bottom - top < MIN.height) {
    if (draggedTop) top = bottom - MIN.height;
    else bottom = top + MIN.height;
  }
  // Then the frame's padding: the whole rectangle stays inside it (the frame grows right and down).
  // A top-level node has no such bound: it may be left of or above the origin, as when dragged there.
  const parent = n.parent ? nodes.get(n.parent) : undefined;
  const minLeft = parent ? parent.x + PAD.left : -Infinity;
  const minTop = parent ? parent.y + PAD.top : -Infinity;
  if (left < minLeft) [left, right] = [minLeft, Math.max(right, minLeft + MIN.width)];
  if (top < minTop) [top, bottom] = [minTop, Math.max(bottom, minTop + MIN.height)];
  const old = { x: n.x, y: n.y, width: n.width, height: n.height };
  n.x = left;
  n.y = top;
  n.width = right - left;
  n.height = bottom - top;
  // Lanes are equally high: the others follow, as far as what is in them lets them.
  if (n.lane) {
    for (const o of nodes.values()) {
      if (!o.lane || o === n) continue;
      const inside = [...nodes.values()].filter((k) => k.parent === o.id);
      const upper = Math.min(top, ...inside.map((k) => k.y - PAD.top));
      o.height = Math.max(bottom, ...inside.map((k) => k.y + k.height + PAD.bottom)) - upper;
      o.y = upper;
    }
  }
  // Ports keep their side and their place along it.
  n.ports = n.ports.map((p) => portOnBorder(p, old, n));
  const force = new Set(entry.view.edges.filter((e) => e.source === id || e.target === id).map((e) => e.id));
  return finish(sidecar, viewId, entry, nodes, entry.view.edges, force, { pinned: [id], sized: [id] });
}

/**
 * Fixes one end of an edge to a point on its node's border (draw.io's fixed
 * connection point), or lets it float again (`undefined`). The edge is routed again.
 * An end that a port decides (see `anchorable`) is left as it is.
 */
export function setAnchor(sidecar: Sidecar, viewId: string, edgeId: string, end: 'source' | 'target', anchor: Anchor | undefined): Sidecar {
  const entry = sidecar.views[viewId];
  const edge = entry?.view.edges.find((e) => e.id === edgeId);
  // A port, or an inward start, decides where this end attaches: there is no point to fix.
  if (!entry || !edge || (anchor && !anchorable(entry.view, edge, end))) return sidecar;
  const key = end === 'source' ? 'sourceAnchor' : 'targetAnchor';
  const changed: ViewEdge = { ...edge };
  if (anchor) changed[key] = { side: anchor.side, at: Math.round(Math.min(1, Math.max(0, anchor.at)) * 1000) / 1000 };
  else delete changed[key];
  const edges = entry.view.edges.map((e) => (e.id === edgeId ? changed : e));
  const view = withRoutes({ ...entry.view, edges }, entry.view, new Set([edgeId]));
  return { ...sidecar, views: { ...sidecar.views, [viewId]: { ...forgetRoutes(entry, edgeId), view } } };
}

/**
 * Locks both ends of a connection where they are drawn, or frees them, so the
 * router picks their sides again. Freeing also drops a shape made by hand,
 * which would fix the ends again at the next move. Ends a port decides are left.
 */
export function lockEnds(sidecar: Sidecar, viewId: string, edgeId: string, locked: boolean): Sidecar {
  const entry = sidecar.views[viewId];
  const edge = entry?.view.edges.find((e) => e.id === edgeId);
  if (!entry || !edge) return sidecar;
  let changed: ViewEdge;
  if (locked) {
    changed = fixEnds(entry.view, new Map(entry.view.nodes.map((n) => [n.id, n])), edge);
    if (changed.sourceAnchor === edge.sourceAnchor && changed.targetAnchor === edge.targetAnchor) return sidecar;
  } else {
    if (!edge.sourceAnchor && !edge.targetAnchor && !edge.bends) return sidecar;
    const { sourceAnchor: _a, targetAnchor: _b, bends: _c, ...free } = edge;
    changed = free;
  }
  const next = { ...entry.view, edges: entry.view.edges.map((e) => (e.id === edgeId ? changed : e)) };
  // Locked: kept as drawn. Freed: routed again.
  const view = locked ? withRoutes(next, next) : withRoutes(next, entry.view, new Set([edgeId]));
  return { ...sidecar, views: { ...sidecar.views, [viewId]: { ...forgetRoutes(entry, edgeId), view } } };
}

/**
 * Shapes an edge's route by hand (ADR-0024): `points` is the whole route as
 * drawn, ends included, orthogonal. It is kept as drawn, but for kinks of a few
 * pixels; its inner corners are stored as the bends. `undefined` drops the bends and routes it again.
 */
export function setBends(sidecar: Sidecar, viewId: string, edgeId: string, points: { x: number; y: number }[] | undefined): Sidecar {
  const entry = sidecar.views[viewId];
  const edge = entry?.view.edges.find((e) => e.id === edgeId);
  if (!entry || !edge) return sidecar;
  const changed: ViewEdge = { ...edge };
  if (points) {
    const route = unkink(points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
    if (route.length < 2) return sidecar;
    changed.points = route;
    // A bend on the stretch next to a box, where the line is straight for now, still marks the height it was placed at.
    if (route.length > 2) changed.bends = [...marked(edge.bends, route[0]!, route[1]!).slice(0, 1), ...route.slice(1, -1), ...marked(edge.bends, route.at(-2)!, route.at(-1)!).slice(-1)];
    else delete changed.bends;
    // The label goes with the route: on its longest segment, as for a routed one.
    if (edge.labelBox) {
      const m = labelAnchor(route);
      changed.labelBox = { ...edge.labelBox, x: Math.round(m.x - edge.labelBox.width / 2), y: Math.round(m.y - edge.labelBox.height / 2) };
    }
  } else {
    if (!edge.bends) return sidecar;
    delete changed.bends;
  }
  const edges = entry.view.edges.map((e) => (e.id === edgeId ? changed : e));
  const next = { ...entry.view, edges };
  // Shaped: kept as drawn (compared with itself, nothing moved). Reset: routed again.
  const view = points ? withRoutes(next, next) : withRoutes(next, entry.view, new Set([edgeId]));
  return { ...sidecar, views: { ...sidecar.views, [viewId]: { ...forgetRoutes(entry, edgeId), view } } };
}

/** The bends inside a stretch of the line: on it, and not at its ends. */
function marked(bends: ViewEdge['bends'], a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number }[] {
  const between = (v: number, p: number, q: number) => v > Math.min(p, q) && v < Math.max(p, q);
  return (bends ?? []).filter((p) => (a.x === b.x ? p.x === a.x && between(p.y, a.y, b.y) : p.y === a.y && between(p.x, a.x, b.x)));
}

/**
 * Shared end of the layout edits: frames grow right and down to keep their
 * children inside (never shrink), routes are drawn again where needed, and the
 * touched nodes are recorded as pinned (and sized).
 */
export function finish(sidecar: Sidecar, viewId: string, entry: SidecarView, nodes: Map<string, ViewNode>, input: ViewEdge[], force: Set<string>, mark: { pinned: string[]; sized?: string[] }, preview = false, keep?: ReadonlySet<string>): Sidecar {
  if (preview) {
    const next = { ...entry.view, nodes: [...nodes.values()], edges: keepEnds(entry.view, nodes, input) };
    return { ...sidecar, views: { ...sidecar.views, [viewId]: { ...entry, view: fitArrows(withRoutes(next, next, force)) } } };
  }
  // Positions before frames grow: routes are compared against this.
  const beforeGrowth = [...nodes.values()].map((n) => ({ ...n }));
  const children = new Map<string, ViewNode[]>();
  for (const n of nodes.values()) if (n.parent) children.set(n.parent, [...(children.get(n.parent) ?? []), n]);
  const depth = (n: ViewNode): number => (n.parent ? 1 + depth(nodes.get(n.parent)!) : 0);
  for (const f of [...nodes.values()].filter((n) => n.role === 'frame').sort((a, b) => depth(b) - depth(a))) {
    const kids = children.get(f.id) ?? [];
    if (!kids.length) continue;
    // Left and top first: a child moved past them pushes the border out, and
    // nothing else moves (draw.io). A view may then reach into negative space.
    const left = Math.min(f.x, Math.min(...kids.map((k) => k.x)) - PAD.left);
    const top = Math.min(f.y, Math.min(...kids.map((k) => k.y)) - PAD.top);
    if (left !== f.x || top !== f.y) {
      for (const p of f.ports) {
        if (p.side === 'left') p.x += left - f.x;
        if (p.side === 'top') p.y += top - f.y;
      }
      f.width += f.x - left;
      f.height += f.y - top;
      f.x = left;
      f.y = top;
    }
    const right = Math.max(...kids.map((k) => k.x + k.width)) + PAD.right;
    const bottom = Math.max(...kids.map((k) => k.y + k.height)) + PAD.bottom;
    const w = Math.max(f.width, right - f.x);
    const h = Math.max(f.height, bottom - f.y);
    if (w !== f.width || h !== f.height) {
      for (const p of f.ports) {
        // Ports on the right or bottom side follow the border.
        if (p.side === 'right') p.x += w - f.width;
        if (p.side === 'bottom') p.y += h - f.height;
      }
      f.width = w;
      f.height = h;
    }
  }
  // Connections stay where they attach when a box moves or changes size (draw.io).
  const edges = keepEnds(entry.view, nodes, input);
  const lanes = fitLanes({ ...entry.view, nodes: [...nodes.values()], edges }, { ...entry.view, nodes: beforeGrowth, edges }, entry.view);
  // Compared with the view before frames grew: routes to a grown frame are drawn again too.
  // Loose arrows attached to a moved box follow it now, not at the next layout.
  const after = fitArrows(withRoutes(lanes.view, lanes.prev, new Set([...force, ...lanes.force]), keep));
  const pinned = [...new Set([...(entry.pinned ?? []), ...mark.pinned])];
  const sized = [...new Set([...(entry.sized ?? []), ...(mark.sized ?? [])])];
  return { ...sidecar, views: { ...sidecar.views, [viewId]: { ...entry, ...forgetFolds(entry, mark.pinned), view: after, pinned, ...(sized.length ? { sized } : {}) } } };
}

/**
 * A floating end stays floating when its box moves or changes size, so the
 * router picks its side again (draw.io). A line shaped by hand (it has bends)
 * is the exception: its ends are part of the shape, and are fixed where they are.
 */
function keepEnds(before: View, nodes: Map<string, ViewNode>, edges: ViewEdge[]): ViewEdge[] {
  const old = new Map(before.nodes.map((n) => [n.id, n]));
  const changed = (id: string) => {
    const a = old.get(id);
    const b = nodes.get(id);
    return !!a && !!b && (a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height);
  };
  const swapped = lanesSwapped(before, nodes);
  return edges.map((e) => {
    if (!changed(e.source) && !changed(e.target)) return e;
    if (swapped(e)) {
      // Now on each other's other side: a line that left to the left would go around its step.
      const { sourceAnchor: a, targetAnchor: b, ...free } = e;
      const upright = (x: Anchor | undefined) => x && (x.side === 'top' || x.side === 'bottom');
      return { ...free, ...(upright(a) ? { sourceAnchor: a! } : {}), ...(upright(b) ? { targetAnchor: b! } : {}) };
    }
    // A loop keeps to its node's corner by itself (loop.ts).
    if (e.source === e.target || !e.bends?.length) return e;
    return fixEnds(before, old, e);
  });
}

/** `e` with each floating end fixed at the point it is drawn at (side, and fraction along it). */
function fixEnds(view: View, nodes: Map<string, ViewNode>, e: ViewEdge): ViewEdge {
  const out = { ...e };
  for (const end of ['source', 'target'] as const) {
    const key = end === 'source' ? 'sourceAnchor' : 'targetAnchor';
    const n = nodes.get(end === 'source' ? e.source : e.target);
    const p = end === 'source' ? e.points[0] : e.points[e.points.length - 1];
    if (out[key] || !n || !p || !anchorable(view, e, end)) continue;
    out[key] = anchorAt(n, p);
  }
  return out;
}

/** Whether a line's two lanes changed places (ADR-0041). */
function lanesSwapped(before: View, nodes: Map<string, ViewNode>): (e: ViewEdge) => boolean {
  const old = new Map(before.nodes.filter((n) => n.lane).map((n) => [n.id, n]));
  const middle = (n: ViewNode) => n.x + n.width / 2;
  const laneOf = (id: string): string | undefined => {
    for (let n = nodes.get(id); n; n = n.parent ? nodes.get(n.parent) : undefined) if (n.lane) return n.id;
    return undefined;
  };
  return (e) => {
    const [a, b] = [laneOf(e.source), laneOf(e.target)];
    if (!a || !b || a === b || !old.has(a) || !old.has(b)) return false;
    return middle(old.get(a)!) < middle(old.get(b)!) !== middle(nodes.get(a)!) < middle(nodes.get(b)!);
  };
}

/** The anchor of a point on (or next to) a node's border: the nearest side, and how far along it. */
function anchorAt(n: { x: number; y: number; width: number; height: number }, p: { x: number; y: number }): Anchor {
  const d = { left: Math.abs(p.x - n.x), right: Math.abs(p.x - n.x - n.width), top: Math.abs(p.y - n.y), bottom: Math.abs(p.y - n.y - n.height) };
  const side = (Object.keys(d) as Anchor['side'][]).reduce((a, b) => (d[b] < d[a] ? b : a));
  const f = side === 'left' || side === 'right' ? (p.y - n.y) / Math.max(n.height, 1) : (p.x - n.x) / Math.max(n.width, 1);
  return { side, at: Math.round(Math.min(1, Math.max(0, f)) * 1000) / 1000 };
}

/**
 * Follows an edit's id changes (from core's `applyEdit`) so renamed and
 * re-parented elements keep their geometry and pins. Deleted ones are dropped.
 * The views' hashes no longer match, so the next `layoutDiagram` reconciles.
 */
export function applyIdDeltas(sidecar: Sidecar, idDeltas: Record<string, string | null>, connectionDeltas: Record<string, string | null> = {}): Sidecar {
  const keys = Object.keys(idDeltas).sort((a, b) => b.length - a.length);
  /** Maps an element path, or a path followed by `.port`; undefined when unchanged, null when deleted. */
  const mapPath = (p: string): string | null | undefined => {
    if (p in idDeltas) return idDeltas[p]!;
    const k = keys.find((k) => p.startsWith(k + '.'));
    if (k === undefined) return undefined;
    const to = idDeltas[k];
    return to === null ? null : to + p.slice(k.length);
  };
  const path = (p: string): string | null => {
    const m = mapPath(p);
    return m === undefined ? p : m;
  };
  /** Node and port ids may carry a prefix: `stub:a.b`, `in:a.b`, `out:a.b`. */
  const id = (s: string): string | null => {
    const i = s.indexOf(':');
    if (i < 0) return path(s);
    const m = path(s.slice(i + 1));
    return m === null ? null : s.slice(0, i + 1) + m;
  };
  const conn = (c: string): string | null => (c in connectionDeltas ? connectionDeltas[c]! : c);

  const mapNodes = (list: ViewNode[]): ViewNode[] => {
    const nodes: ViewNode[] = [];
    for (const n of list) {
      const nid = id(n.id);
      if (nid === null) continue;
      const out: ViewNode = { ...n, id: nid, ports: n.ports.flatMap((p) => {
        // Explicit ports are named by the module, not by a path.
        const pid = p.explicit ? p.id : id(p.id);
        if (pid === null) return [];
        const inner = p.inner === undefined ? undefined : path(p.inner);
        return [{ ...p, id: pid, ...(inner === undefined ? {} : inner === null ? { inner: undefined } : { inner }) }];
      }) };
      if (n.element !== undefined) {
        const e = path(n.element);
        if (e === null) continue;
        out.element = e;
      }
      if (n.parent !== undefined) {
        const p = id(n.parent);
        if (p === null) continue;
        out.parent = p;
      }
      nodes.push(out);
    }
    return nodes;
  };
  const mapEdges = (list: ViewEdge[], ids?: ReadonlySet<string>): ViewEdge[] => {
    const edges: ViewEdge[] = [];
    for (const e of list) {
      // A line for several connections stays while one of them does.
      const all = e.connections?.map(conn).filter((x): x is string => x !== null);
      const c = all ? (all[0] ?? null) : conn(e.connection);
      const s = id(e.source);
      const t = id(e.target);
      if (c === null || s === null || t === null || (ids && (!ids.has(s) || !ids.has(t)))) continue;
      const portId = (p: string | undefined) => (p === undefined ? undefined : p.includes(':') ? id(p) : p);
      const sp = portId(e.sourcePort);
      const tp = portId(e.targetPort);
      const { connections: _, ...rest } = e;
      edges.push({ ...rest, id: all ? c : conn(e.id) ?? e.id, connection: c, ...(all && all.length > 1 ? { connections: all } : {}), source: s, target: t, ...(sp ? { sourcePort: sp } : {}), ...(tp ? { targetPort: tp } : {}) });
    }
    return edges;
  };
  const mapKeys = <T>(r: Record<string, T>, keep: (from: string, to: string) => boolean = () => true): Record<string, T> =>
    Object.fromEntries(Object.entries(r).flatMap(([k, x]) => {
      const to = id(k);
      return to !== null && keep(k, to) ? [[to, x]] : [];
    }));
  const parentOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('.')));
  const mapFold = (f: Fold): Fold => {
    const out: Fold = {
      ...f,
      // What moved into another frame was not moved by this one.
      shifts: mapKeys(f.shifts, (a, b) => a.includes(':') || path(parentOf(a)) === parentOf(b)),
      grew: mapKeys(f.grew),
    };
    const ports = (ps: ViewPort[]) => mapNodes([{ id: '', role: 'block', label: '', drillable: false, x: 0, y: 0, width: 0, height: 0, ports: ps }])[0]!.ports;
    if (f.closed) out.closed = { ...f.closed, ports: ports(f.closed.ports) };
    if (f.open) out.open = { ...f.open, ports: ports(f.open.ports), nodes: mapNodes(f.open.nodes), edges: mapEdges(f.open.edges) };
    return out;
  };

  /** A step's key, `view|node|edge`: gone with what it names. */
  const stepKey = (k: string): string[] => {
    const [v = '', n = '', c = ''] = k.split('|');
    const to = [v && path(v), n && id(n), c && conn(c)];
    return to.some((x) => x === null) ? [] : [to.join('|')];
  };
  const show = (s: ShowSetup): ShowSetup => Object.fromEntries(Object.entries(s).map(([k, list]) => [k, (list as string[]).flatMap(stepKey)]));

  const mapView = (vid: string, v: SidecarView): SidecarView => {
    const nodes = mapNodes(v.view.nodes);
    const ids = new Set(nodes.map((n) => n.id));
    const edges = mapEdges(v.view.edges, ids);
    const folds = v.folds && Object.fromEntries(Object.entries(mapKeys(v.folds)).map(([k, f]) => [k, mapFold(f)]));
    const routes = v.routes?.flatMap((k) => mapEdges([k.edge]).map((edge) => ({ ...k, edge })));
    const known = new Set([...ids, ...hiddenIds(folds)]);
    // A loose arrow's end follows its node; on a deleted node it stays where it was, loose.
    const end = (e: ArrowEnd): ArrowEnd => {
      if (e.node === undefined) return e;
      const n = id(e.node);
      return n === null || !ids.has(n) ? { x: e.x, y: e.y } : { ...e, node: n };
    };
    const arrows = v.view.arrows?.map((a) => ({ ...a, source: end(a.source), target: end(a.target) }));
    const pinned = v.pinned?.map(id).filter((p): p is string => p !== null && known.has(p));
    const sized = v.sized?.map(id).filter((p): p is string => p !== null && known.has(p));
    const order = v.view.order?.map(id).filter((p): p is string => p !== null && ids.has(p));
    const { order: _, ...rest } = v.view;
    return { hash: v.hash, view: { ...rest, id: vid, nodes, edges, ...(arrows ? { arrows } : {}), ...(order?.length ? { order } : {}) }, ...(pinned?.length ? { pinned } : {}), ...(sized?.length ? { sized } : {}), ...(folds ? { folds } : {}), ...(routes?.length ? { routes } : {}), ...(v.simpler ? { simpler: v.simpler } : {}), ...(v.lines ? { lines: v.lines } : {}), ...(v.other ? { other: mapView(vid, v.other) } : {}) };
  };
  const views: Record<string, SidecarView> = {};
  for (const [key, v] of Object.entries(sidecar.views)) {
    const vid = key === '' ? '' : path(key);
    if (vid !== null) views[vid] = mapView(vid, v);
  }
  return { ...sidecar, views, ...(sidecar.present ? { present: show(sidecar.present) } : {}) };
}
