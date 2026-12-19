/**
 * Layout edits the editor makes directly on the sidecar: dragging nodes, and
 * following renames so positions survive them (ADR-0021).
 */
import type { Sidecar, SidecarView } from './index.js';
import { withRoutes } from './reconcile.js';
import type { View, ViewEdge, ViewNode } from './types.js';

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
 */
export function moveNodes(sidecar: Sidecar, viewId: string, moves: NodeMove[]): Sidecar {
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
    let x = Math.round(m.x);
    let y = Math.round(m.y);
    const parent = n.parent ? nodes.get(n.parent) : undefined;
    if (parent) {
      x = Math.max(x, parent.x + PAD.left);
      y = Math.max(y, parent.y + PAD.top);
    } else {
      x = Math.max(x, 0);
      y = Math.max(y, 0);
    }
    const dx = x - n.x;
    const dy = y - n.y;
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

  // Moved positions before frames grow: routes are compared against this.
  const beforeGrowth = [...nodes.values()].map((n) => ({ ...n }));

  // Frames grow right and down to keep their children inside; never shrink.
  const depth = (n: ViewNode): number => (n.parent ? 1 + depth(nodes.get(n.parent)!) : 0);
  for (const f of [...nodes.values()].filter((n) => n.role === 'frame').sort((a, b) => depth(b) - depth(a))) {
    const kids = (children.get(f.id) ?? []).map((id) => nodes.get(id)!);
    if (!kids.length) continue;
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

  // Routes between two nodes that moved together keep their shape; routes with
  // one end moved are drawn again. `withRoutes` also redraws any route a moved
  // node or a grown frame now covers.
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
    if (e.labelBox) out.labelBox = { ...e.labelBox, x: e.labelBox.x + a.dx, y: e.labelBox.y + a.dy };
    return out;
  });
  const next: View = { ...entry.view, nodes: [...nodes.values()], edges: shifted };
  // Compared with the moved view before frames grew: routes to a grown frame are drawn again too.
  const after = withRoutes(next, { ...entry.view, nodes: beforeGrowth, edges: shifted }, force);
  const pinned = [...new Set([...(entry.pinned ?? []), ...moves.map((m) => m.id)])];
  return { ...sidecar, views: { ...sidecar.views, [viewId]: { ...entry, view: after, pinned } } };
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
  /** Node and port ids may carry a prefix: `stub:a.b`, `in:a.b`. */
  const id = (s: string): string | null => {
    const i = s.indexOf(':');
    if (i < 0) return path(s);
    const m = path(s.slice(i + 1));
    return m === null ? null : s.slice(0, i + 1) + m;
  };
  const conn = (c: string): string | null => (c in connectionDeltas ? connectionDeltas[c]! : c);

  const views: Record<string, SidecarView> = {};
  for (const [key, v] of Object.entries(sidecar.views)) {
    const vid = key === '' ? '' : path(key);
    if (vid === null) continue;
    const nodes: ViewNode[] = [];
    for (const n of v.view.nodes) {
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
    const ids = new Set(nodes.map((n) => n.id));
    const edges: ViewEdge[] = [];
    for (const e of v.view.edges) {
      const c = conn(e.connection);
      const s = id(e.source);
      const t = id(e.target);
      if (c === null || s === null || t === null || !ids.has(s) || !ids.has(t)) continue;
      const portId = (p: string | undefined) => (p === undefined ? undefined : p.includes(':') ? id(p) : p);
      const sp = portId(e.sourcePort);
      const tp = portId(e.targetPort);
      edges.push({ ...e, id: conn(e.id) ?? e.id, connection: c, source: s, target: t, ...(sp ? { sourcePort: sp } : {}), ...(tp ? { targetPort: tp } : {}) });
    }
    const pinned = v.pinned?.map(id).filter((p): p is string => p !== null && ids.has(p));
    views[vid] = { hash: v.hash, view: { ...v.view, id: vid, nodes, edges }, ...(pinned?.length ? { pinned } : {}) };
  }
  return { ...sidecar, views };
}
