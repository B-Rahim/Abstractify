/**
 * Reconcile: lay out a view again after the model changed, keeping what a
 * human placed (ADR-0021). ELK cannot keep one node at exact coordinates while
 * it lays out the rest, so ELK only provides sizes and the arrangement inside
 * brand-new containers; this step does the rest, per view, from the deepest
 * frame up:
 *   1. kept nodes (same id, same frame) keep their position relative to their frame;
 *   2. kept siblings pushed into each other by a grown frame are moved apart
 *      (never a pinned one);
 *   3. each new node goes next to its already placed neighbours, at the nearest
 *      spot free of nodes and existing lines;
 *   4. frames grow to fit their children, never shrink. Absolute positions of
 *      children never change because their frame grew.
 * Routes whose ends did not move, and that no node now covers, are kept; the
 * others are routed again around the nodes (route.ts).
 */
import { CLASS_SHAPES } from '@abstractify/core';
import { fitLanes } from './lanes.js';
import { boundsOf, loopLabel, selfLoop } from './loop.js';
import { connectionPoints } from './points.js';
import { routeEdges, labelAnchor, simplify, unkink, type Point, type Rect, type RouteEnd, type RouteRequest, type Side } from './route.js';
import type { Anchor, View, ViewEdge, ViewNode, ViewPort } from './types.js';
import type { ViewGraph } from './views.js';

/** Frame padding; matches FRAME_OPTIONS in elk.ts. */
const PAD = { top: 46, left: 22, right: 22, bottom: 22 };
/** Margin around the whole view; matches ROOT_OPTIONS in elk.ts. */
const MARGIN = 24;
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
  /** Shown open, around its children. */
  frame: boolean;
  /** Previous rectangle (parent-relative), for kept nodes. */
  orig?: { x: number; y: number; w: number; h: number };
  /** Where it starts from: its previous place, or around its previous middle if its text made it another size. */
  start?: Point;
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

/**
 * @param prev the view as it was shown before the change
 * @param pinned ids of nodes a human placed
 * @param fresh ELK's layout of the new graph: sizes, and the inside of new containers
 * @param force edges to route again although their ends did not move
 */
export function reconcile(prev: View, pinned: ReadonlySet<string>, g: ViewGraph, fresh: View, sized: ReadonlySet<string> = new Set(), force: ReadonlySet<string> = new Set()): ReconcileResult {
  const prevById = new Map(prev.nodes.map((n) => [n.id, n]));
  const freshById = new Map(fresh.nodes.map((n) => [n.id, n]));
  const rel = (n: ViewNode, all: Map<string, ViewNode>) => {
    const p = n.parent ? all.get(n.parent) : undefined;
    return { x: n.x - (p?.x ?? 0), y: n.y - (p?.y ?? 0) };
  };

  const shapes = new Map<string, string>();
  const shapeOf = (n: ViewGraph['roots'][number]) => (n.element && shapes.set(n.id, n.element.shape), n.children.forEach(shapeOf));
  g.roots.forEach(shapeOf);
  const boxes = new Map<string, Box>();
  for (const n of fresh.nodes) {
    const old = prevById.get(n.id);
    const kept = !!old && old.parent === n.parent;
    const at = kept ? rel(old!, prevById) : rel(n, freshById);
    // A size a human set is kept (frames still grow to fit their children, below).
    // Other kept frames keep their size and only grow when their children need it.
    // Other nodes take their measured size: a pin is a position, not a size.
    // A size is the human's wherever the node goes: it survives a move to another frame too.
    const own = !!old && sized.has(n.id) && n.role === old.role;
    const w = own ? old!.width : kept && n.role === 'frame' ? Math.max(old!.width, n.width) : n.width;
    const h = own ? old!.height : kept && n.role === 'frame' ? Math.max(old!.height, n.height) : n.height;
    const box: Box = { id: n.id, parent: n.parent, x: Math.round(at.x), y: Math.round(at.y), w: Math.round(w), h: Math.round(h), kept, pinned: kept && pinned.has(n.id), frame: n.role === 'frame' };
    if (kept) box.orig = { x: box.x, y: box.y, w: Math.round(old!.width), h: Math.round(old!.height) };
    // A shape its text made wider or narrower grows to both sides, as its text does (a class box downwards).
    if (box.orig && !own && n.role === 'element' && !n.ports.length) {
      box.x += Math.trunc((box.orig.w - box.w) / 2);
      if (!CLASS_SHAPES.has(shapes.get(n.id) ?? '')) box.y += Math.trunc((box.orig.h - box.h) / 2);
    }
    if (box.orig) box.start = { x: box.x, y: box.y };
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

  const lanes = new Set(fresh.nodes.filter((n) => n.lane).map((n) => n.id));
  const laneOf = (id: string): string | undefined => [...lanes].find((l) => childUnder(l, id));
  const placed: string[] = [];
  const pushed: string[] = [];
  const conflicts: [string, string][] = [];
  const frames = fresh.nodes.filter((n) => n.role === 'frame').map((n) => n.id).sort((a, b) => depth(b) - depth(a));

  for (const frame of [...frames, undefined]) {
    const kids = childrenOf.get(frame) ?? [];
    const fb = frame ? boxes.get(frame)! : undefined;
    // A new frame with nothing kept inside: ELK's own arrangement is the best start.
    if (fb && !fb.kept && !kids.some((k) => k.kept)) {
      placed.push(...kids.map((k) => k.id));
      continue;
    }
    const isSet = new Set<Box>(kids.filter((k) => k.kept));
    if (!frame) {
      // A frame that grew up or left may have crossed the view's margin: move it back in.
      for (const k of isSet) {
        if (k.pinned || (k.x >= MARGIN && k.y >= MARGIN) || (k.start && k.x >= k.start.x && k.y >= k.start.y)) continue;
        k.x = Math.max(k.x, Math.min(MARGIN, k.orig?.x ?? MARGIN));
        k.y = Math.max(k.y, Math.min(MARGIN, k.orig?.y ?? MARGIN));
        if (!pushed.includes(k.id)) pushed.push(k.id);
      }
    }
    // Lanes find their places in their row at the end (lanes.ts).
    separate([...isSet].filter((b) => !lanes.has(b.id)), pushed, conflicts);

    const neighbours = (b: Box) =>
      g.edges.flatMap((e) => {
        const s = childUnder(frame, e.source.id);
        const t = childUnder(frame, e.target.id);
        if (s === b.id && t && t !== b.id) return [{ box: boxes.get(t)!, out: true }];
        if (t === b.id && s && s !== b.id) return [{ box: boxes.get(s)!, out: false }];
        return [];
      });
    // Inside a pinned frame, and at the top level, new nodes stay right of and below the padding.
    const minX = !frame ? MARGIN : fb!.pinned ? PAD.left : -Infinity;
    const minY = !frame ? MARGIN : fb!.pinned ? PAD.top : -Infinity;
    const lines = edgeObstacles(prev, boxes, frame);
    // Most connected to already placed siblings first.
    const queue = kids.filter((k) => !k.kept);
    while (queue.length) {
      queue.sort((a, b) => neighbours(b).filter((n) => isSet.has(n.box)).length - neighbours(a).filter((n) => isSet.has(n.box)).length);
      const b = queue.shift()!;
      const ns = neighbours(b).filter((n) => isSet.has(n.box));
      const others = [...isSet];
      const ideals: Point[] = [];
      for (const { box: n, out } of ns) {
        const below = { x: n.x + (n.w - b.w) / 2, y: n.y + n.h + GAP };
        const above = { x: n.x + (n.w - b.w) / 2, y: n.y - GAP - b.h };
        const right = { x: n.x + n.w + GAP, y: n.y + (n.h - b.h) / 2 };
        const left = { x: n.x - GAP - b.w, y: n.y + (n.h - b.h) / 2 };
        ideals.push(...(out ? [below, right, above, left] : [above, left, below, right]));
      }
      if (!ideals.length && frame && lanes.has(frame)) {
        // Its neighbours are in other lanes: beside them, in the middle of its own.
        for (const e of g.edges) {
          const other = childUnder(frame, e.source.id) === b.id ? e.target.id : childUnder(frame, e.target.id) === b.id ? e.source.id : undefined;
          const lane = other && laneOf(other);
          const n = lane ? boxes.get(childUnder(lane, other)!)! : undefined;
          if (n?.kept) ideals.push({ x: (fb!.w - b.w) / 2, y: n.y + (n.h - b.h) / 2 });
        }
      }
      if (!ideals.length) {
        // Unconnected: below everything, left-aligned.
        const bb = bounds(others);
        ideals.push(bb ? { x: bb.x, y: bb.y + bb.h + GAP } : { x: frame ? PAD.left : MARGIN, y: frame ? PAD.top : MARGIN });
      }
      let best: (Point & { cost: number }) | undefined;
      ideals.forEach((ideal, rank) => {
        const spot = nearestFree(b, { x: Math.round(ideal.x), y: Math.round(ideal.y) }, others, lines, minX, minY);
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

  return { view: assemble(fresh, prev, boxes, force), placed, pushed, conflicts };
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
  const inside = (p: Point) => !f || (p.x >= f.x && p.x <= f.x + f.width && p.y >= f.y && p.y <= f.y + f.height);
  const out: Box[] = [];
  for (const e of prev.edges) {
    if (!boxes.get(e.source)?.kept || !boxes.get(e.target)?.kept) continue;
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1]!;
      const b = e.points[i]!;
      if (!inside(a) || !inside(b)) continue;
      out.push({ id: e.id, parent: frame, x: Math.min(a.x, b.x) - 6 - ox, y: Math.min(a.y, b.y) - 6 - oy, w: Math.abs(a.x - b.x) + 12, h: Math.abs(a.y - b.y) + 12, kept: true, pinned: true, frame: false });
    }
  }
  return out;
}

/** Rings of growing radius around `ideal`, on a grid; first free spot wins, nearest within a ring. */
function nearestFree(b: Box, ideal: Point, others: Box[], lines: Box[], minX: number, minY: number): Point {
  const free = (x: number, y: number) =>
    x >= minX && y >= minY && !others.some((o) => overlaps({ x, y, w: b.w, h: b.h }, o, GAP - 1)) && !lines.some((l) => overlaps({ x, y, w: b.w, h: b.h }, l, 0));
  for (let r = 0; r < 1000; r++) {
    let hit: (Point & { d: number }) | undefined;
    for (let i = -r; i <= r; i++) {
      for (const [dx, dy] of [[i, -r], [i, r], [-r, i], [r, i]] as const) {
        const x = Math.max(minX, ideal.x + dx * STEP);
        const y = Math.max(minY, ideal.y + dy * STEP);
        if (!free(x, y)) continue;
        const d = Math.hypot(x - ideal.x, y - ideal.y);
        if (!hit || d < hit.d) hit = { x, y, d };
      }
    }
    if (hit) return { x: hit.x, y: hit.y };
  }
  // Nothing free nearby (cannot happen with finite boxes): below everything.
  const bb = bounds(others);
  return { x: Math.max(minX, bb?.x ?? 0), y: (bb ? bb.y + bb.h : 0) + GAP };
}

/**
 * Makes room for what this change made larger: unpinned siblings are pushed
 * apart, in the direction that moves them least. Nothing else moves: boxes that
 * overlapped before stay as the user left them (as in draw.io), and so do those
 * that only came close. A grown frame, and whatever it pushed, clears the usual
 * gap; an element that grew with its text only moves what it now covers, and
 * only while neither was placed by hand.
 */
function separate(kids: Box[], pushed: string[], conflicts: [string, string][]): void {
  const moved = (b: Box) => !!b.start && (b.x !== b.start.x || b.y !== b.start.y);
  const grew = (b: Box) => !!b.orig && (b.w > b.orig.w || b.h > b.orig.h);
  for (let round = 0; round < 50; round++) {
    let again = false;
    for (const a of kids) {
      for (const b of kids) {
        // Only what got closer than before counts: ELK may have put them nearer than GAP.
        if (a === b || !overlaps(a, b, Math.min(GAP - 1, clearance(a, b)))) continue;
        if (a.pinned && b.pinned) {
          if (a.id < b.id && !conflicts.some(([x, y]) => x === a.id && y === b.id)) conflicts.push([a.id, b.id]);
          continue;
        }
        if (overlappedBefore(a, b)) continue;
        const strong = [a, b].some((k) => moved(k) || (k.frame && grew(k)));
        if (!strong && (a.pinned || b.pinned || !(grew(a) || grew(b)) || !overlaps(a, b, 0))) continue;
        // Move the unpinned one; if both are free, the one that didn't grow, else the one further down/right.
        const aStays = a.pinned !== b.pinned ? a.pinned : !strong && grew(a) !== grew(b) ? grew(a) : a.y + a.x <= b.y + b.x;
        const [stay, go] = aStays ? [a, b] : [b, a];
        const down = stay.y + stay.h + GAP - go.y;
        const right = stay.x + stay.w + GAP - go.x;
        if (down <= right) go.y += down;
        else go.x += right;
        if (!pushed.includes(go.id)) pushed.push(go.id);
        again = true;
      }
    }
    if (!again) return;
  }
}

function overlappedBefore(a: Box, b: Box): boolean {
  if (!a.orig || !b.orig) return false;
  return overlaps(a.orig, { ...b, ...b.orig }, 0);
}

/** How far apart two kept boxes were before. */
function clearance(a: Box, b: Box): number {
  if (!a.orig || !b.orig) return GAP - 1;
  const dx = Math.max(b.orig.x - (a.orig.x + a.orig.w), a.orig.x - (b.orig.x + b.orig.w));
  const dy = Math.max(b.orig.y - (a.orig.y + a.orig.h), a.orig.y - (b.orig.y + b.orig.h));
  return Math.max(0, Math.max(dx, dy) - 1);
}

/**
 * Grows a frame around its children; children keep their absolute positions.
 * A pinned frame keeps its corner: children placed too far up or left inside
 * it are moved instead (only ELK-placed ones can be, by rounding).
 */
function fit(f: Box, kids: Box[]): void {
  const bb = bounds(kids);
  if (!bb) return;
  // Up to 2 px short of the padding is rounding (ELK's sizes vs ours): only the border itself must hold.
  const short = (need: number, have: number) => (need - have > 2 || have < 0 ? Math.max(0, need - have) : 0);
  const dx = short(PAD.left, bb.x);
  const dy = short(PAD.top, bb.y);
  if (f.pinned) {
    for (const k of kids) {
      k.x += dx;
      k.y += dy;
    }
  } else {
    f.x -= dx;
    f.y -= dy;
    for (const k of kids) {
      k.x += dx;
      k.y += dy;
    }
  }
  const w = f.w + (f.pinned ? 0 : dx);
  const h = f.h + (f.pinned ? 0 : dy);
  f.w = w + short(bb.x + dx + bb.w + PAD.right, w);
  f.h = h + short(bb.y + dy + bb.h + PAD.bottom, h);
  if (bb.x + dx + bb.w > f.w) f.w = bb.x + dx + bb.w + PAD.right;
  if (bb.y + dy + bb.h > f.h) f.h = bb.y + dy + bb.h + PAD.bottom;
}

function assemble(fresh: View, prev: View, boxes: Map<string, Box>, force: ReadonlySet<string>): View {
  const abs = new Map<string, Point>();
  const absOf = (id: string): Point => {
    const hit = abs.get(id);
    if (hit) return hit;
    const b = boxes.get(id)!;
    const p = b.parent ? absOf(b.parent) : { x: 0, y: 0 };
    const out = { x: p.x + b.x, y: p.y + b.y };
    abs.set(id, out);
    return out;
  };
  const prevNodes = new Map(prev.nodes.map((n) => [n.id, n]));
  const nodes: ViewNode[] = fresh.nodes.map((n) => {
    const b = boxes.get(n.id)!;
    const a = absOf(n.id);
    // A kept node keeps its ports where they were (side and relative spot); new ports come from ELK.
    const old = b.kept ? prevNodes.get(n.id) : undefined;
    const ports: ViewPort[] = n.ports.map((p) => {
      const was = old?.ports.find((q) => q.id === p.id);
      return portOnBorder(was ?? p, was ? old! : n, { x: a.x, y: a.y, width: b.w, height: b.h });
    });
    return { ...n, x: a.x, y: a.y, width: b.w, height: b.h, ports };
  });
  // Fixed attachment points stay with their connection while its ends stay the same.
  const prevEdges = new Map(prev.edges.map((e) => [e.id, e]));
  const edges = fresh.edges.map((e) => {
    const o = prevEdges.get(e.id);
    if (!o || o.source !== e.source || o.target !== e.target) return e;
    return { ...e, ...(o.sourceAnchor ? { sourceAnchor: o.sourceAnchor } : {}), ...(o.targetAnchor ? { targetAnchor: o.targetAnchor } : {}), ...(o.bends ? { bends: o.bends } : {}) };
  });
  const lanes = fitLanes({ ...fresh, nodes, edges }, prev);
  return withRoutes(lanes.view, lanes.prev, new Set([...force, ...lanes.force]));
}

/**
 * Keeps the routes of edges whose ends did not move and that no node now
 * covers; routes the others around the nodes. Also sets the view's size.
 * Those in `keep` stay across a node too, as long as their ends don't move.
 */
export function withRoutes(input: View, prev: View | undefined, force: ReadonlySet<string> = new Set(), keep: ReadonlySet<string> = new Set()): View {
  let view = input;
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const prevNodes = new Map(prev?.nodes.map((n) => [n.id, n]) ?? []);
  const prevEdges = new Map(prev?.edges.map((e) => [e.id, e]) ?? []);
  const same = (id: string) => {
    const a = byId.get(id);
    const b = prevNodes.get(id);
    return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  };
  const around = new Map<string, Set<string>>();
  const ancestors = (id: string): Set<string> => {
    let out = around.get(id);
    if (out) return out;
    out = new Set<string>();
    for (let p = byId.get(id)?.parent; p; p = byId.get(p)?.parent) out.add(p);
    around.set(id, out);
    return out;
  };
  // Its ends and the frames around them are not in its way; what is inside an end is behind that end's own box.
  // Nor is a lane: lines go across it (ADR-0041).
  const inWay = (e: ViewEdge, n: ViewNode) =>
    !n.lane && n.id !== e.source && n.id !== e.target && !ancestors(e.source).has(n.id) && !ancestors(e.target).has(n.id) && !(n.parent && (ancestors(n.id).has(e.source) || ancestors(n.id).has(e.target)));
  const obstaclesFor = (e: ViewEdge): ViewNode[] => view.nodes.filter((n) => inWay(e, n));
  // Every line against every node, on every edit: what it touches first, then whether that is in its way.
  const crossed = (e: ViewEdge, pts: Point[]) => {
    const { x, y, width, height } = boundsOf(pts);
    return view.nodes.some((n) => n.x < x + width && n.x + n.width > x && n.y < y + height && n.y + n.height > y && pts.some((a, i) => i > 0 && segmentHits(pts[i - 1]!, a, n)) && inWay(e, n));
  };

  const kept = new Map<string, ViewEdge>();
  const todo: ViewEdge[] = [];
  // An end that a port or an inward start decides can't have a fixed point: drop any (it would be ignored).
  const cleaned = view.edges.map((e) => {
    if ((!e.sourceAnchor || anchorable(view, e, 'source')) && (!e.targetAnchor || anchorable(view, e, 'target'))) return e;
    const out = { ...e };
    if (!anchorable(view, e, 'source')) delete out.sourceAnchor;
    if (!anchorable(view, e, 'target')) delete out.targetAnchor;
    return out;
  });
  view = { ...view, edges: cleaned };
  for (const e of view.edges) {
    const old = prevEdges.get(e.id);
    const loop = e.source === e.target;
    const sameAnchors = JSON.stringify([old?.sourceAnchor, old?.targetAnchor, old?.bends]) === JSON.stringify([e.sourceAnchor, e.targetAnchor, e.bends]);
    // A route shaped by hand stays even across a box: that is the human's choice (ADR-0024).
    if (!force.has(e.id) && old && old.points.length > 1 && sameAnchors && old.source === e.source && old.target === e.target && old.sourcePort === e.sourcePort && old.targetPort === e.targetPort && same(e.source) && same(e.target) && (e.bends?.length || keep.has(e.id) || !crossed(e, old.points))) {
      const k: ViewEdge = { ...e, points: old.points };
      delete k.labelBox;
      if (e.labelBox) {
        // Same label: same box, grown away from its line when only the text's size changed. New or changed label: centred on the kept route.
        if (old.labelBox && old.label === e.label) k.labelBox = resizedLabel(old.labelBox, e.labelBox, old.points);
        else {
          const m = labelAnchor(old.points);
          k.labelBox = loop ? loopLabel(rectOf(byId.get(e.source)!), old.points, e.labelBox) : { ...e.labelBox, x: Math.round(m.x - e.labelBox.width / 2), y: Math.round(m.y - e.labelBox.height / 2) };
        }
      }
      kept.set(e.id, k);
    } else todo.push(e);
  }
  // A shaped route is routed only from each end to its nearest bend; the bends between stay (ADR-0024).
  // The corners next to a moved end keep ahead of its box, or go once there is no room for them (`ahead`).
  // Bends an end's box now covers mean nothing any more: they go, with those between them and that end.
  const within = (p: Point, n: ViewNode | undefined) => !!n && p.x >= n.x && p.x <= n.x + n.width && p.y >= n.y && p.y <= n.y + n.height;
  for (let i = 0; i < todo.length; i++) {
    const e = todo[i]!;
    if (!e.bends?.length) continue;
    let b = e.bends;
    const was = prevEdges.get(e.id)?.points;
    if (e.source !== e.target && was && was.length > 1) {
      const from = endOf(byId.get(e.source)!, e.sourcePort, ancestors(e.target).has(e.source), e.sourceAnchor);
      const to = endOf(byId.get(e.target)!, e.targetPort, ancestors(e.source).has(e.target), e.targetAnchor);
      b = ahead(b, from, was, to.port ?? was[was.length - 1]!);
      b = ahead([...b].reverse(), to, [...was].reverse(), from.port ?? was[0]!).reverse();
    }
    const src = byId.get(e.source);
    const tgt = byId.get(e.target);
    b = b.slice(b.findLastIndex((p) => within(p, src)) + 1);
    const cut = b.findIndex((p) => within(p, tgt));
    if (cut >= 0) b = b.slice(0, cut);
    if (b.length === e.bends.length && b.every((p, k) => p === e.bends![k])) continue;
    const t: ViewEdge = { ...e, bends: b };
    if (!b.length) delete t.bends;
    todo[i] = t;
  }
  const trimmed = new Map(todo.map((e) => [e.id, e]));
  const at = (p: Point): RouteEnd => ({ rect: { x: p.x, y: p.y, width: 0, height: 0 }, point: true });
  // Connections from a node to itself have their own shape, each over a corner with room.
  const isLoop = (e: ViewEdge) => e.source === e.target && !e.bends?.length;
  const loops = new Map<string, Point[]>();
  for (const e of todo.filter(isLoop)) {
    const n = byId.get(e.source)!;
    const inside = (id: string) => ancestors(id).has(n.id);
    const others = view.nodes.filter((o) => o.id !== n.id && !inside(o.id) && !ancestors(n.id).has(o.id)).map(rectOf);
    const own = view.edges.filter((o) => o !== e && o.source === n.id && o.target === n.id).map((o) => loops.get(o.id) ?? kept.get(o.id)?.points).filter((p): p is Point[] => !!p).map(boundsOf);
    loops.set(e.id, selfLoop({ node: rectOf(n), source: endOf(n, e.sourcePort, false, e.sourceAnchor).port, target: endOf(n, e.targetPort, false, e.targetAnchor).port, round: !!e.round, taken: [...others, ...own] }));
  }
  const reqs: RouteRequest[] = todo.filter((e) => !isLoop(e)).flatMap((e): RouteRequest[] => {
    const source = endOf(byId.get(e.source)!, e.sourcePort, ancestors(e.target).has(e.source), e.sourceAnchor);
    const target = endOf(byId.get(e.target)!, e.targetPort, ancestors(e.source).has(e.target), e.targetAnchor);
    const obstacles = obstaclesFor(e).map(rectOf);
    const b = e.bends;
    if (!b?.length) return [{ id: e.id, source, target, obstacles }];
    return [
      { id: `${e.id}\0head`, line: e.id, source, target: at(b[0]!), obstacles },
      { id: `${e.id}\0tail`, line: e.id, source: at(b[b.length - 1]!), target, obstacles },
    ];
  });
  const flow = view.nodes.some((n) => n.lane);
  if (flow) {
    // Lines that can be straight first, then the short ones down the chart; what goes back up, or far, finds its way around them.
    const middle = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
    const cost = ({ source, target, obstacles }: RouteRequest) => {
      const [a, b] = [middle(source.rect), middle(target.rect)];
      const [dx, dy] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
      // In line with each other, and no other step between them.
      const straight = (dx <= 1 || dy <= 1) && !obstacles.some((o) => segmentHits(a, dx <= dy ? { x: a.x, y: b.y } : { x: b.x, y: a.y }, o));
      return dx + dy + (straight ? 0 : 1e4) + (b.y < a.y - 1 ? 1e6 : 0);
    };
    if (reqs.every((r) => !r.line)) reqs.sort((a, b) => cost(a) - cost(b));
  }
  const routes = routeEdges(reqs, { flow, existing: [...kept.values()].map((e) => e.points) });
  const edges = view.edges.map((original) => {
    const k = kept.get(original.id);
    if (k) return k;
    const e = trimmed.get(original.id)!;
    const routed = loops.get(e.id) ?? (e.bends?.length ? shapedRoute(e.bends, routes.get(`${e.id}\0head`)!, routes.get(`${e.id}\0tail`)!, endOf(byId.get(e.source)!, e.sourcePort, ancestors(e.target).has(e.source), e.sourceAnchor), endOf(byId.get(e.target)!, e.targetPort, ancestors(e.source).has(e.target), e.targetAnchor)) : routes.get(e.id)!);
    const out: ViewEdge = { ...e, points: routed };
    // The bends stay as the human placed them, also where the line is straight for now, so that the
    // next move finds them. Only a line that is straight all the way is an ordinary one again.
    if (routed.length < 3) delete out.bends;
    const points = out.points;
    if (e.labelBox) {
      const m = labelAnchor(points);
      out.labelBox = e.source === e.target ? loopLabel(rectOf(byId.get(e.source)!), points, e.labelBox) : { ...e.labelBox, x: Math.round(m.x - e.labelBox.width / 2), y: Math.round(m.y - e.labelBox.height / 2) };
    }
    return out;
  });
  const drawn = new Set(todo.map((e) => e.id));
  if (flow) clearLabels(edges, view.nodes, drawn);
  else freeLabels(edges, view.nodes, drawn, keep);
  const xs = [...view.nodes.map((n) => n.x + n.width), ...edges.flatMap((e) => [...e.points.map((p) => p.x), ...(e.labelBox ? [e.labelBox.x + e.labelBox.width] : [])])];
  const ys = [...view.nodes.map((n) => n.y + n.height), ...edges.flatMap((e) => [...e.points.map((p) => p.y), ...(e.labelBox ? [e.labelBox.y + e.labelBox.height] : [])])];
  // The view starts at 0, or further left and up where a part was dragged there, with the margin around it.
  const lefts = [...view.nodes.map((n) => n.x), ...edges.flatMap((e) => [...e.points.map((p) => p.x), ...(e.labelBox ? [e.labelBox.x] : [])])];
  const tops = [...view.nodes.map((n) => n.y), ...edges.flatMap((e) => [...e.points.map((p) => p.y), ...(e.labelBox ? [e.labelBox.y] : [])])];
  const ox = Math.min(0, Math.floor(Math.min(...lefts, MARGIN) - MARGIN));
  const oy = Math.min(0, Math.floor(Math.min(...tops, MARGIN) - MARGIN));
  const need = { w: Math.ceil(Math.max(0, ...xs)) - ox, h: Math.ceil(Math.max(0, ...ys)) - oy };
  // The previous size stays while it covers everything with no more than the margin to spare.
  const size = (want: number, was: number | undefined) => (was !== undefined && was >= want && was <= want + MARGIN ? was : want + MARGIN);
  const { x: _x, y: _y, ...rest } = view;
  return { ...rest, ...(ox ? { x: ox } : {}), ...(oy ? { y: oy } : {}), edges, width: size(need.w, (prev?.x ?? 0) === ox ? prev?.width : undefined), height: size(need.h, (prev?.y ?? 0) === oy ? prev?.height : undefined) };
}

/**
 * A flowchart's labels go where they cover no other line, step or label: near
 * the step their line leaves, where an answer is looked for (ADR-0041).
 */
function clearLabels(edges: ViewEdge[], nodes: ViewNode[], drawn: ReadonlySet<string>): void {
  const steps = nodes.filter((n) => n.role !== 'frame');
  for (const e of edges) {
    const box = e.labelBox;
    if (!box || e.points.length < 2 || !drawn.has(e.id)) continue;
    const covers = (r: Rect, pad: number) => {
      let cost = 0;
      for (const n of steps) if (r.x < n.x + n.width + pad && n.x < r.x + r.width + pad && r.y < n.y + n.height + pad && n.y < r.y + r.height + pad) cost += 1000;
      for (const o of edges) {
        if (o === e) continue;
        if (o.points.some((p, i) => i > 0 && segmentHits(o.points[i - 1]!, p, r))) cost += 400;
        if (o.labelBox && r.x < o.labelBox.x + o.labelBox.width && o.labelBox.x < r.x + r.width && r.y < o.labelBox.y + o.labelBox.height && o.labelBox.y < r.y + r.height) cost += 400;
      }
      return cost;
    };
    let best: { x: number; y: number; cost: number } | undefined;
    let gone = 0;
    for (let i = 1; i < e.points.length; i++) {
      const [a, b] = [e.points[i - 1]!, e.points[i]!];
      const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const own = a.x === b.x ? box.height : box.width;
      for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        const x = Math.round(a.x + (b.x - a.x) * t - box.width / 2);
        const y = Math.round(a.y + (b.y - a.y) * t - box.height / 2);
        const cost = covers({ x, y, width: box.width, height: box.height }, 2) + (gone + length * t) * 0.3 + Math.abs(t - 0.5) * 60 + (length < own + 16 ? 200 : 0);
        if (!best || cost < best.cost) best = { x, y, cost };
      }
      gone += length;
    }
    e.labelBox = { ...box, x: best!.x, y: best!.y };
  }
}

/**
 * After an edit there is no room kept for labels, as a new layout has. So a
 * label of a line drawn again, or one that something now covers, moves along
 * its line to the nearest place where it covers no box, title, line or label,
 * or as little as possible (ADR-0049). The others stay.
 */
function freeLabels(edges: ViewEdge[], nodes: ViewNode[], drawn: ReadonlySet<string>, keep: ReadonlySet<string>): void {
  const boxes = nodes.filter((n) => n.role !== 'frame').map(rectOf);
  const titles = nodes.filter((n) => n.role === 'frame').map((n) => ({ x: n.x, y: n.y, width: Math.min(n.width, n.label.length * 8 + 28), height: 28 }));
  const over = (r: Rect, o: Rect, pad = 2) => r.x < o.x + o.width + pad && o.x < r.x + r.width + pad && r.y < o.y + o.height + pad && o.y < r.y + r.height + pad;
  const page = { boxes, titles, edges };
  const covers = (r: Rect, e: ViewEdge, by = page) => {
    let cost = 0;
    for (const b of by.boxes) if (over(r, b)) cost += 2000;
    for (const t of by.titles) if (over(r, t, 0)) cost += 1000;
    for (const o of by.edges) if (o !== e && o.labelBox && over(r, o.labelBox)) cost += 1500;
    return cost;
  };
  // Every line's stretches, those of one line next to each other.
  const stretches = edges.flatMap((line) => line.points.slice(1).map((b, k) => ({ line, a: line.points[k]!, b })));
  const place = (e: ViewEdge) => {
    const was = e.labelBox!;
    let best = was;
    let least = Infinity;
    for (let i = 1; i < e.points.length; i++) {
      const [a, b] = [e.points[i - 1]!, e.points[i]!];
      const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const own = a.x === b.x ? was.height : was.width;
      // On a stretch shorter than the label the line would disappear under it.
      const short = length < own + 16;
      const from = short ? length / 2 : own / 2 + 8;
      // Many places are tried along the stretch: they are compared with what is near it, not with the whole page.
      const [w, h] = [was.width / 2 + 4, was.height / 2 + 4];
      const zone = { x: Math.min(a.x, b.x) - w, y: Math.min(a.y, b.y) - h, width: Math.abs(a.x - b.x) + 2 * w, height: Math.abs(a.y - b.y) + 2 * h };
      const by = { boxes: boxes.filter((o) => over(zone, o)), titles: titles.filter((o) => over(zone, o)), edges: edges.filter((o) => o.labelBox && over(zone, o.labelBox)) };
      const lines = stretches.filter((s) => s.line !== e && over(zone, boundsOf([s.a, s.b])));
      for (let at = from; at <= length - from + 0.01; at += 8) {
        const x = Math.round(a.x + Math.sign(b.x - a.x) * at - was.width / 2);
        const y = Math.round(a.y + Math.sign(b.y - a.y) * at - was.height / 2);
        const near = Math.abs(x - was.x) + Math.abs(y - was.y) + (short ? 300 : 0);
        if (near >= least) continue;
        const r = { x, y, width: was.width, height: was.height };
        let cost = near + covers(r, e, by);
        // A line counts once, however many of its stretches the label covers.
        let last: ViewEdge | undefined;
        for (const s of lines) {
          if (cost >= least) break;
          if (s.line !== last && segmentHits(s.a, s.b, r)) (cost += 500), (last = s.line);
        }
        if (cost < least) (least = cost), (best = r);
      }
    }
    e.labelBox = best;
  };
  const labelled = edges.filter((e) => e.labelBox && e.points.length > 1 && e.source !== e.target);
  for (const e of labelled) if (drawn.has(e.id)) place(e);
  for (const e of labelled) if (!drawn.has(e.id) && !keep.has(e.id) && covers(e.labelBox!, e)) place(e);
}

/** Room a corner next to a box keeps from it when the box comes closer: the router's margin. */
const JOG = 12;

/** An end's leaving direction: the axis it runs on, the one across, and which way. */
const leaving = (side: Side): { a: 'x' | 'y'; c: 'x' | 'y'; dir: number } => (side === 'left' || side === 'right' ? { a: 'x', c: 'y', dir: side === 'right' ? 1 : -1 } : { a: 'y', c: 'x', dir: side === 'bottom' ? 1 : -1 });

/**
 * The bends of a shaped route, seen from an end whose box may have moved past
 * the first ones: those would make the line turn back for them. The step next
 * to the box moves along in front of it, so the stretch the human placed stays
 * at its height; what has no room left goes. `was` is the route before, from
 * this end; `far` where the other end is.
 */
function ahead(bends: Point[], end: RouteEnd, was: Point[], far: Point): Point[] {
  if (!bends.length || !end.port || end.inward) return bends;
  const { a, c, dir } = leaving(end.port.side);
  const at = end.port[a];
  // Only a route that left this side straight out has a step in front of it.
  if (was[0]![c] !== was[1]![c] || Math.sign(was[1]![a] - was[0]![a]) !== dir) return bends;
  // A step drawn closer than that stays that close.
  const before = (bends[0]![a] - was[0]![a]) * dir;
  const room = before > 0 ? Math.min(JOG, before) : JOG;
  let b = bends;
  while (b.length && (b[0]![a] - at) * dir < room) {
    const to = at + room * dir;
    // The corners on one line across move together.
    let n = 1;
    while (n < b.length && b[n]![a] === b[0]![a]) n++;
    const next = b[n];
    if (next ? (next[a] - to) * dir > 0 : (far[a] - to) * dir >= room) return b.map((p, i) => (i < n ? { ...p, [a]: to } : p));
    b = b.slice(n);
  }
  return b;
}

/** A shaped route: from each end to its nearest bend, and the bends between. */
function shapedRoute(bends: Point[], head: Point[], tail: Point[], source: RouteEnd, target: RouteEnd): Point[] {
  // A step closer to the box than the router's margin: straight out to it, and across.
  const close = (end: RouteEnd, bend: Point): Point[] | undefined => {
    if (!end.port || end.inward) return undefined;
    const { a, dir } = leaving(end.port.side);
    const gap = (bend[a] - end.port[a]) * dir;
    return gap > 0 && gap < JOG ? [{ x: end.port.x, y: end.port.y }, a === 'x' ? { x: bend.x, y: end.port.y } : { x: end.port.x, y: bend.y }, bend] : undefined;
  };
  const first = close(source, bends[0]!) ?? head;
  const last = close(target, bends[bends.length - 1]!)?.reverse() ?? tail;
  // Half a pixel aside is level: boxes sit on whole pixels, their middles needn't.
  return unkink([...first, ...bends.slice(1, -1), ...last], 1);
}

/** A shaped route in an older file loses its kinks of a pixel; once straight, it is an ordinary line again. A wider step may be where a box was left. */
export function withoutKinks(e: ViewEdge): ViewEdge {
  // Without points it still has to be drawn (follow.ts): its bends stay until then.
  if (!e.bends?.length || e.points.length < 2) return e;
  const points = unkink(e.points, 1);
  if (points.length === e.points.length && points.length > 2) return e;
  const { bends: _, ...rest } = e;
  return { ...rest, points, ...(points.length > 2 ? { bends: points.slice(1, -1) } : {}) };
}

const rectOf = (n: { x: number; y: number; width: number; height: number }): Rect => ({ x: n.x, y: n.y, width: n.width, height: n.height });

/**
 * A port moved to a node's new rectangle: it stays on its side, at the same
 * fraction along it, and as far from that side as it was (ELK puts ports
 * just outside the border).
 */
export function portOnBorder<P extends ViewPort>(p: P, from: { x: number; y: number; width: number; height: number }, to: { x: number; y: number; width: number; height: number }): P {
  const cx0 = p.x + p.width / 2;
  const cy0 = p.y + p.height / 2;
  const fx = (cx0 - from.x) / Math.max(from.width, 1);
  const fy = (cy0 - from.y) / Math.max(from.height, 1);
  let cx = to.x + fx * to.width;
  let cy = to.y + fy * to.height;
  if (p.side === 'left') cx = to.x + (cx0 - from.x);
  if (p.side === 'right') cx = to.x + to.width + (cx0 - from.x - from.width);
  if (p.side === 'top') cy = to.y + (cy0 - from.y);
  if (p.side === 'bottom') cy = to.y + to.height + (cy0 - from.y - from.height);
  return { ...p, x: Math.round(cx - p.width / 2), y: Math.round(cy - p.height / 2) };
}

/**
 * Whether an end of an edge can be fixed to a point (an anchor). Not when a
 * port decides where it attaches (collapsed containers and modules attach
 * through ports, ADR-0006), nor on a frame an edge leaves inwards (towards
 * something inside it).
 */
export function anchorable(view: View, e: ViewEdge, end: 'source' | 'target'): boolean {
  if (end === 'source' ? e.sourcePort : e.targetPort) return false;
  const [me, other] = end === 'source' ? [e.source, e.target] : [e.target, e.source];
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  for (let p = byId.get(other)?.parent; p; p = byId.get(p)?.parent) if (p === me) return false;
  return true;
}

/** Point on a node's border for an anchor; also used by the canvas to draw connection points. */
export function anchorPoint(n: { x: number; y: number; width: number; height: number }, a: Anchor): Point {
  const t = Math.min(1, Math.max(0, a.at));
  switch (a.side) {
    case 'left':
      return { x: n.x, y: Math.round(n.y + t * n.height) };
    case 'right':
      return { x: n.x + n.width, y: Math.round(n.y + t * n.height) };
    case 'top':
      return { x: Math.round(n.x + t * n.width), y: n.y };
    case 'bottom':
      return { x: Math.round(n.x + t * n.width), y: n.y + n.height };
  }
}

function endOf(n: ViewNode, portId: string | undefined, inward: boolean, anchor?: Anchor): RouteEnd {
  const end: RouteEnd = { rect: rectOf(n), ...(inward ? { inward } : {}) };
  const p = portId ? n.ports.find((q) => q.id === portId) : undefined;
  // A port decides where an end attaches; otherwise a human's fixed point does (not when leaving inwards).
  if (!p && anchor && !inward) end.port = { ...anchorPoint(n, anchor), side: anchor.side };
  // A floating end takes one of its shape's connection points.
  if (!p && !anchor && !inward) end.points = connectionPoints(n.shape ?? 'rectangle');
  if (p) {
    const cx = p.x + p.width / 2;
    const cy = p.y + p.height / 2;
    const at: Record<Side, Point> = { left: { x: n.x, y: cy }, right: { x: n.x + n.width, y: cy }, top: { x: cx, y: n.y }, bottom: { x: cx, y: n.y + n.height } };
    end.port = { ...at[p.side], side: p.side };
  }
  return end;
}

export function segmentHits(a: Point, b: Point, r: Rect): boolean {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return x1 > r.x + 0.5 && x0 < r.x + r.width - 0.5 && y1 > r.y + 0.5 && y0 < r.y + r.height - 0.5;
}

/**
 * A line's label whose text changed size: it grows away from its line, or
 * around its middle where the line runs through it.
 */
function resizedLabel(old: NonNullable<ViewEdge['labelBox']>, now: { width: number; height: number }, line: Point[]): NonNullable<ViewEdge['labelBox']> {
  if (old.width === now.width && old.height === now.height) return old;
  const cx = old.x + old.width / 2;
  const cy = old.y + old.height / 2;
  // The point of the line nearest the label's middle.
  let near = line[0]!;
  let least = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const len = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = len ? Math.max(0, Math.min(1, ((cx - a.x) * (b.x - a.x) + (cy - a.y) * (b.y - a.y)) / len)) : 0;
    const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    const d = (p.x - cx) ** 2 + (p.y - cy) ** 2;
    if (d < least) (least = d), (near = p);
  }
  const x = near.x <= old.x ? old.x : near.x >= old.x + old.width ? old.x + old.width - now.width : cx - now.width / 2;
  const y = near.y <= old.y ? old.y : near.y >= old.y + old.height ? old.y + old.height - now.height : cy - now.height / 2;
  // Half pixels go up as it grows and down as it shrinks: back at its size, it is back at its place.
  const whole = (v: number, grows: boolean) => (grows ? Math.round(v) : Math.ceil(v - 0.5));
  return { x: whole(x, now.width > old.width), y: whole(y, now.height > old.height), width: now.width, height: now.height };
}
