// Throwaway prototype (M2 risk 2): mix pinned and auto-placed elements in
// nested containers.
//
// ELK cannot keep one node at exact coordinates while it lays out the rest
// (interactive options keep order, not position; see docs/research). So ELK
// only provides sizes and the internal shape of brand-new containers, and this
// "reconcile" step does the rest, per view, from the deepest frame up:
//   1. diff by id against the previous geometry: kept nodes keep their position
//      relative to their frame; pinned nodes never move;
//   2. siblings pushed into each other by a grown frame are moved apart
//      (never a pinned one);
//   3. each new node is placed next to its already placed neighbours, by an
//      outward search for the nearest free spot;
//   4. frames grow to fit their children (never shrink). A pinned frame keeps
//      its top-left corner; an unpinned one may also grow left and up. Absolute
//      positions of children never change because of their frame growing.
// Edges whose ends did not move keep their route; others get a simple
// orthogonal route.
import type { View, ViewEdge, ViewNode, ViewPort } from '../../../packages/layout/src/types.js';
import { layoutGraph } from '../../../packages/layout/src/elk.js';
import type { ViewGraph } from '../../../packages/layout/src/views.js';

const PAD = { top: 46, left: 22, right: 22, bottom: 22 };
const GAP = 36;
const STEP = 12;

interface Box {
  id: string;
  parent: string | undefined;
  /** Position relative to the parent frame's top-left (absolute for top-level nodes). */
  x: number;
  y: number;
  w: number;
  h: number;
  kept: boolean;
  pinned: boolean;
  /** Previous rectangle (parent-relative), for kept nodes. */
  orig?: { x: number; y: number; w: number; h: number };
}

export interface ReconcileResult {
  view: View;
  /** Nodes that were placed automatically. */
  placed: string[];
  /** Nodes moved to make room (never pinned ones). */
  pushed: string[];
  /** Pinned nodes that overlap and could not be separated. */
  conflicts: [string, string][];
}

export async function reconcile(prev: View | undefined, pinned: Set<string>, g: ViewGraph, diagram: string): Promise<ReconcileResult> {
  const fresh = await layoutGraph(g, diagram);
  if (!prev) return { view: fresh, placed: fresh.nodes.map((n) => n.id), pushed: [], conflicts: [] };

  const prevById = new Map(prev.nodes.map((n) => [n.id, n]));
  const freshById = new Map(fresh.nodes.map((n) => [n.id, n]));
  const rel = (n: ViewNode, all: Map<string, ViewNode>) => {
    const p = n.parent ? all.get(n.parent) : undefined;
    return { x: n.x - (p?.x ?? 0), y: n.y - (p?.y ?? 0) };
  };

  const boxes = new Map<string, Box>();
  for (const n of fresh.nodes) {
    const old = prevById.get(n.id);
    const kept = !!old && old.parent === n.parent;
    const at = kept ? rel(old!, prevById) : rel(n, freshById);
    // Kept frames keep their size and only grow when their children need it.
    // Other nodes take their measured size: a pin is a position, not a size.
    const w = kept && n.role === 'frame' ? old!.width : n.width;
    const h = kept && n.role === 'frame' ? old!.height : n.height;
    const box: Box = { id: n.id, parent: n.parent, x: at.x, y: at.y, w, h, kept, pinned: kept && pinned.has(n.id) };
    if (kept) box.orig = { ...at, w: old!.width, h: old!.height };
    boxes.set(n.id, box);
  }

  const childrenOf = new Map<string | undefined, Box[]>();
  for (const n of fresh.nodes) {
    const b = boxes.get(n.id)!;
    childrenOf.set(b.parent, [...(childrenOf.get(b.parent) ?? []), b]);
  }
  const depth = (id: string | undefined): number => (id ? 1 + depth(boxes.get(id)!.parent) : 0);
  // Which child of `frame` an edge end belongs to.
  const childUnder = (frame: string | undefined, id: string): string | undefined => {
    for (let c: string | undefined = id; c; c = boxes.get(c)?.parent) if (boxes.get(c)?.parent === frame) return c;
    return undefined;
  };

  const placed: string[] = [];
  const pushed: string[] = [];
  const conflicts: [string, string][] = [];
  const frames = [...new Set(fresh.nodes.filter((n) => n.role === 'frame').map((n) => n.id))].sort((a, b) => depth(b) - depth(a));

  for (const frame of [...frames, undefined]) {
    const kids = childrenOf.get(frame) ?? [];
    const fb = frame ? boxes.get(frame)! : undefined;
    // A new frame with nothing kept inside: ELK's own arrangement is the best start.
    if (fb && !fb.kept && !kids.some((k) => k.kept)) {
      placed.push(...kids.map((k) => k.id));
      continue;
    }
    const isSet = new Set<Box>(kids.filter((k) => k.kept));
    separate([...isSet], pushed, conflicts);

    const fresh = kids.filter((k) => !k.kept);
    const neighbours = (b: Box) =>
      g.edges.flatMap((e) => {
        const s = childUnder(frame, e.source.id);
        const t = childUnder(frame, e.target.id);
        if (s === b.id && t && t !== b.id) return [{ box: boxes.get(t)!, out: true }];
        if (t === b.id && s && s !== b.id) return [{ box: boxes.get(s)!, out: false }];
        return [];
      });
    // Most connected to already placed siblings first.
    const queue = [...fresh];
    while (queue.length) {
      queue.sort((a, b) => neighbours(b).filter((n) => isSet.has(n.box)).length - neighbours(a).filter((n) => isSet.has(n.box)).length);
      const b = queue.shift()!;
      const ns = neighbours(b).filter((n) => isSet.has(n.box));
      const others = [...isSet];
      const lines = edgeObstacles(prev, boxes, frame);
      const minX = fb?.pinned ? PAD.left : -Infinity;
      const minY = fb?.pinned ? PAD.top : -Infinity;
      const ideals: { x: number; y: number }[] = [];
      for (const { box: n, out } of ns) {
        const below = { x: n.x + (n.w - b.w) / 2, y: n.y + n.h + GAP };
        const above = { x: n.x + (n.w - b.w) / 2, y: n.y - GAP - b.h };
        const right = { x: n.x + n.w + GAP, y: n.y + (n.h - b.h) / 2 };
        const left = { x: n.x - GAP - b.w, y: n.y + (n.h - b.h) / 2 };
        ideals.push(...(out ? [below, right, above, left] : [above, left, below, right]));
      }
      if (!ideals.length) {
        // Unconnected: below everything, left-aligned.
        const bb = bounds(others);
        ideals.push(bb ? { x: bb.x, y: bb.y + bb.h + GAP } : { x: PAD.left, y: PAD.top });
      }
      let best: { x: number; y: number; cost: number } | undefined;
      ideals.forEach((ideal, rank) => {
        const spot = nearestFree(b, ideal, others, lines, minX, minY);
        const cost = Math.hypot(spot.x - ideal.x, spot.y - ideal.y) + rank * 6;
        if (!best || cost < best.cost) best = { ...spot, cost };
      });
      b.x = best!.x;
      b.y = best!.y;
      isSet.add(b);
      placed.push(b.id);
    }

    if (fb) fit(fb, kids);
  }

  return { view: assemble(fresh, prev, boxes, g), placed, pushed, conflicts };
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: Box, gap: number): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

function bounds(bs: Box[]) {
  if (!bs.length) return undefined;
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
}

/**
 * Segments of the previous routes inside `frame`, as thin boxes in the frame's
 * coordinates, so new nodes are not dropped onto existing lines.
 */
function edgeObstacles(prev: View, boxes: Map<string, Box>, frame: string | undefined): Box[] {
  const prevById = new Map(prev.nodes.map((n) => [n.id, n]));
  const f = frame ? prevById.get(frame) : undefined;
  if (frame && !f) return [];
  const ox = f?.x ?? 0;
  const oy = f?.y ?? 0;
  const inside = (p: { x: number; y: number }) => !f || (p.x >= f.x && p.x <= f.x + f.width && p.y >= f.y && p.y <= f.y + f.height);
  const out: Box[] = [];
  for (const e of prev.edges) {
    if (!boxes.get(e.source)?.kept || !boxes.get(e.target)?.kept) continue;
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1]!;
      const b = e.points[i]!;
      if (!inside(a) || !inside(b)) continue;
      const x = Math.min(a.x, b.x) - 6 - ox;
      const y = Math.min(a.y, b.y) - 6 - oy;
      out.push({ id: e.id, parent: frame, x, y, w: Math.abs(a.x - b.x) + 12, h: Math.abs(a.y - b.y) + 12, kept: true, pinned: true });
    }
  }
  return out;
}

/** Rings of growing radius around `ideal`, on a grid; first free spot wins, nearest within a ring. */
function nearestFree(b: Box, ideal: { x: number; y: number }, others: Box[], lines: Box[], minX: number, minY: number) {
  const free = (x: number, y: number) =>
    x >= minX && y >= minY && !others.some((o) => overlaps({ x, y, w: b.w, h: b.h }, o, GAP - 1)) && !lines.some((l) => overlaps({ x, y, w: b.w, h: b.h }, l, 0));
  for (let r = 0; r < 400; r++) {
    let hit: { x: number; y: number; d: number } | undefined;
    for (let i = -r; i <= r; i++) {
      for (const [dx, dy] of [[i, -r], [i, r], [-r, i], [r, i]] as const) {
        const x = Math.max(minX, ideal.x + dx * STEP);
        const y = Math.max(minY, ideal.y + dy * STEP);
        if (!free(x, y)) continue;
        const d = Math.hypot(x - ideal.x, y - ideal.y);
        if (!hit || d < hit.d) hit = { x, y, d };
      }
    }
    if (hit) return hit;
  }
  throw new Error('internal: no free spot');
}

/** Pushes unpinned siblings apart, in the direction that moves them least. */
function separate(kids: Box[], pushed: string[], conflicts: [string, string][]): void {
  for (let round = 0; round < 50; round++) {
    let moved = false;
    for (const a of kids) {
      for (const b of kids) {
        // Only what got closer than before counts: ELK may have put them nearer than GAP.
        if (a === b || !overlaps(a, b, Math.min(GAP - 1, clearance(a, b)))) continue;
        // Move the unpinned one; if both are free, the one further down/right.
        const [stay, go] = a.pinned && b.pinned ? [a, undefined] : a.pinned ? [a, b] : b.pinned ? [b, a] : a.y + a.x <= b.y + b.x ? [a, b] : [b, a];
        if (!go) {
          if (a.id < b.id) conflicts.push([a.id, b.id]);
          continue;
        }
        const down = stay.y + stay.h + GAP - go.y;
        const right = stay.x + stay.w + GAP - go.x;
        if (down <= right) go.y += down;
        else go.x += right;
        if (!pushed.includes(go.id)) pushed.push(go.id);
        moved = true;
      }
    }
    if (!moved) return;
  }
}

/** How far apart two kept boxes were before (Infinity-safe: GAP when unknown). */
function clearance(a: Box, b: Box): number {
  if (!a.orig || !b.orig) return GAP - 1;
  const dx = Math.max(b.orig.x - (a.orig.x + a.orig.w), a.orig.x - (b.orig.x + b.orig.w));
  const dy = Math.max(b.orig.y - (a.orig.y + a.orig.h), a.orig.y - (b.orig.y + b.orig.h));
  return Math.max(0, Math.max(dx, dy) - 1);
}

/** Grows a frame around its children. Children keep their absolute positions. */
function fit(f: Box, kids: Box[]): void {
  const bb = bounds(kids);
  if (!bb) return;
  const dx = Math.max(0, PAD.left - bb.x);
  const dy = Math.max(0, PAD.top - bb.y);
  if ((dx || dy) && f.pinned) throw new Error(`internal: child placed outside pinned frame ${f.id}`);
  f.x -= dx;
  f.y -= dy;
  for (const k of kids) {
    k.x += dx;
    k.y += dy;
  }
  f.w = Math.max(f.w + dx, bb.x + dx + bb.w + PAD.right);
  f.h = Math.max(f.h + dy, bb.y + dy + bb.h + PAD.bottom);
}

function assemble(fresh: View, prev: View, boxes: Map<string, Box>, g: ViewGraph): View {
  const abs = new Map<string, { x: number; y: number }>();
  const absOf = (id: string): { x: number; y: number } => {
    const hit = abs.get(id);
    if (hit) return hit;
    const b = boxes.get(id)!;
    const p = b.parent ? absOf(b.parent) : { x: 0, y: 0 };
    const out = { x: p.x + b.x, y: p.y + b.y };
    abs.set(id, out);
    return out;
  };
  const nodes: ViewNode[] = fresh.nodes.map((n) => {
    const b = boxes.get(n.id)!;
    const a = absOf(n.id);
    const ports: ViewPort[] = n.ports.map((p) => {
      // Keep the port on the same side, at the same relative spot, of the resized node.
      const fx = (p.x - n.x) / Math.max(n.width, 1);
      const fy = (p.y - n.y) / Math.max(n.height, 1);
      return { ...p, x: a.x + fx * b.w, y: a.y + fy * b.h };
    });
    return { ...n, x: a.x, y: a.y, width: b.w, height: b.h, ports };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const prevNodes = new Map(prev.nodes.map((n) => [n.id, n]));
  const prevEdges = new Map(prev.edges.map((e) => [e.id, e]));
  const unmoved = (id: string) => {
    const a = byId.get(id);
    const b = prevNodes.get(id);
    return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  };

  const edges: ViewEdge[] = fresh.edges.map((e) => {
    const old = prevEdges.get(e.id);
    if (old && old.source === e.source && old.target === e.target && unmoved(e.source) && unmoved(e.target)) return old;
    const pts = route(byId.get(e.source)!, e.sourcePort, byId.get(e.target)!, e.targetPort);
    const out: ViewEdge = { ...e, points: pts };
    if (e.labelBox) {
      const mid = pts[Math.floor(pts.length / 2) - 1]!;
      const mid2 = pts[Math.floor(pts.length / 2)]!;
      out.labelBox = { ...e.labelBox, x: (mid.x + mid2.x) / 2 - e.labelBox.width / 2, y: (mid.y + mid2.y) / 2 - e.labelBox.height / 2 };
    }
    return out;
  });
  void g;
  const xs = nodes.flatMap((n) => [n.x, n.x + n.width]);
  const ys = nodes.flatMap((n) => [n.y, n.y + n.height]);
  return { ...fresh, nodes, edges, width: Math.max(...xs) + 24, height: Math.max(...ys) + 24 };
}

/** Orthogonal Z-route between the facing sides of two nodes (or their ports). */
function route(s: ViewNode, sp: string | undefined, t: ViewNode, tp: string | undefined) {
  const center = (n: ViewNode, port?: string) => {
    const p = port ? n.ports.find((x) => x.id === port) : undefined;
    return p ? { x: p.x + p.width / 2, y: p.y + p.height / 2, port: true } : { x: n.x + n.width / 2, y: n.y + n.height / 2, port: false };
  };
  const a = center(s, sp);
  const b = center(t, tp);
  const vertical = Math.abs(b.y - a.y) >= Math.abs(b.x - a.x);
  if (vertical) {
    const down = b.y > a.y;
    const y1 = a.port ? a.y : down ? s.y + s.height : s.y;
    const y2 = b.port ? b.y : down ? t.y : t.y + t.height;
    const mid = (y1 + y2) / 2;
    return [{ x: a.x, y: y1 }, { x: a.x, y: mid }, { x: b.x, y: mid }, { x: b.x, y: y2 }];
  }
  const right = b.x > a.x;
  const x1 = a.port ? a.x : right ? s.x + s.width : s.x;
  const x2 = b.port ? b.x : right ? t.x : t.x + t.width;
  const mid = (x1 + x2) / 2;
  return [{ x: x1, y: a.y }, { x: mid, y: a.y }, { x: mid, y: b.y }, { x: x2, y: b.y }];
}
