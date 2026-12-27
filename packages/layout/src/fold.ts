/**
 * Opening and closing a container in place (ADR-0032). Reconcile alone treats
 * an opened container as any grown box: it pushes only what overlaps, each by
 * its own amount, and nothing ever goes back. This step runs before it, on the
 * stored view, for every node that turned from a block into a frame or back:
 *   - opening keeps the top-left corner; siblings right of the block move right
 *     by the extra width, siblings below it down by the extra height; the frame
 *     around them grows by what its contents grew, and so on outwards;
 *   - closing takes exactly that back, for whatever the user did not move since;
 *   - what is not shown (the inside, the other size, earlier lines) is
 *     remembered in the sidecar.
 * Reconcile then finds everything already in place, and does the rest.
 */
import { leafSize } from './elk.js';
import type { SidecarView } from './index.js';
import { portOnBorder, segmentHits } from './reconcile.js';
import type { View, ViewEdge, ViewNode, ViewPort } from './types.js';
import type { GraphNode, ViewGraph } from './views.js';

/** Closest that closing up brings two shapes that were further apart. Same as reconcile's GAP. */
const GAP = 36;
const PAD = { right: 22, bottom: 22 };
/** Remembered routes per connection. */
const ROUTES = 3;

/** A node's size and ports, the ports relative to its corner. */
export interface Look {
  width: number;
  height: number;
  ports: ViewPort[];
}

/** What a container's other state looked like, and what opening it moved. */
export interface Fold {
  /** How much further right and down each neighbour is while it is open. */
  shifts: Record<string, [number, number]>;
  /** How much larger each frame around it is while it is open. */
  grew: Record<string, [number, number]>;
  /** While open: its block. */
  closed?: Look;
  /** While closed: its frame, and the inside, relative to its corner. */
  open?: Look & { nodes: ViewNode[]; edges: ViewEdge[] };
}

type R4 = [number, number, number, number];
/** A line as it was drawn, with its ends' boxes: drawn the same again when they are back there. */
export interface KeptRoute {
  edge: ViewEdge;
  from: R4;
  to: R4;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FoldResult {
  entry: SidecarView;
  /** Lines to draw again. */
  force: Set<string>;
  /** What was opened (true) or closed. */
  toggled: Map<string, boolean>;
}

/** `fresh` gives ELK's layout of the new graph; asked for only when something was never seen in its new state. */
export async function applyFolds(entry: SidecarView, g: ViewGraph, fresh: () => Promise<View>): Promise<FoldResult | undefined> {
  const graph = new Map<string, GraphNode>();
  const index = (n: GraphNode) => (graph.set(n.id, n), n.children.forEach(index));
  g.roots.forEach(index);
  const next = (nodes: Iterable<ViewNode>) => {
    for (const n of nodes) {
      const role = graph.get(n.id)?.role;
      if ((n.role === 'block' && role === 'frame') || (n.role === 'frame' && role === 'block')) return n.id;
    }
    return undefined;
  };
  if (!next(entry.view.nodes)) return undefined;

  // Whole pixels, as reconcile makes them: a node that stays must compare equal.
  const nodes = new Map(rounded(entry.view.nodes).map((n) => [n.id, n]));
  const before = new Map([...nodes].map(([id, n]) => [id, { ...n }]));
  const folds: Record<string, Fold> = structuredClone(entry.folds ?? {});
  const sized = new Set(entry.sized ?? []);
  const toggled = new Map<string, boolean>();
  /** Lines inside what was opened, relative to their container: opening the next one may still move it. */
  const inner = new Map<string, { edge: ViewEdge; of: string }>();
  const placed = ({ edge, of }: { edge: ViewEdge; of: string }) => shifted(edge, nodes.get(of)?.x ?? 0, nodes.get(of)?.y ?? 0);
  let laidOut: Map<string, ViewNode> | undefined;
  let laidOutEdges: ViewEdge[] = [];
  const lay = async () => {
    if (!laidOut) {
      const v = await fresh();
      laidOut = new Map(rounded(v.nodes).map((n) => [n.id, n]));
      laidOutEdges = v.edges;
    }
    return laidOut;
  };

  for (let id = next(nodes.values()); id; id = next(nodes.values())) {
    const n = nodes.get(id)!;
    const gn = graph.get(id)!;
    const opening = gn.role === 'frame';
    const fold = (folds[id] ??= { shifts: {}, grew: {} });
    toggled.set(id, opening);
    if (opening) {
      const was = fold.open;
      fold.closed = lookOf(n);
      delete fold.open;
      let look: Look;
      let inside: ViewNode[] = [];
      let edges: ViewEdge[] = [];
      if (was && samePorts(was.ports, gn)) {
        look = was;
        edges = was.edges;
        const there = new Set([id]);
        for (const k of was.nodes) {
          const gk = graph.get(k.id);
          if (!gk || gk.parent?.id !== k.parent || !there.has(k.parent ?? '')) continue;
          there.add(k.id);
          // Its connections changed meanwhile: its size and ports are new, its place is not.
          inside.push(samePorts(k.ports, gk) || gk.role !== k.role ? k : { ...k, ...at(lookOf((await lay()).get(k.id)!), k) });
        }
      }
      if (!inside.length) {
        const all = await lay();
        const f = all.get(id)!;
        look = lookOf(f);
        const within = new Set([id]);
        inside = [];
        for (const k of all.values()) {
          if (!k.parent || !within.has(k.parent)) continue;
          within.add(k.id);
          inside.push(movedBy(k, -f.x, -f.y));
        }
        edges = laidOutEdges.filter((e) => within.has(e.source) && within.has(e.target)).map((e) => shifted(e, -f.x, -f.y));
      }
      resize(nodes, n, look!, fold, sized, true);
      n.role = 'frame';
      n.ports = at(look!, n).ports;
      for (const k of inside) nodes.set(k.id, movedBy(k, n.x, n.y));
      for (const e of edges) inner.set(e.id, { edge: e, of: id });
    } else {
      const within = new Set([id]);
      for (const k of nodes.values()) if (k.parent && within.has(k.parent)) within.add(k.id);
      // The stored lines are where the container was before this step moved it.
      const was0 = before.get(id) ?? n;
      const drawn = [...[...inner.values()].map(placed), ...entry.view.edges.filter((e) => !inner.has(e.id)).map((e) => shifted(e, n.x - was0.x, n.y - was0.y))];
      fold.open = {
        ...lookOf(n),
        nodes: [...within].slice(1).map((k) => movedBy(nodes.get(k)!, -n.x, -n.y)),
        edges: drawn.filter((e) => within.has(e.source) && within.has(e.target)).map((e) => shifted(e, -n.x, -n.y)),
      };
      const min = leafSize(gn);
      const was = fold.closed;
      delete fold.closed;
      let look: Look;
      if (was && samePorts(was.ports, gn) && was.width >= min.width && was.height >= min.height) look = gn.ports.size || sized.has(id) ? was : { ...was, ...min };
      else if (gn.ports.size) look = lookOf((await lay()).get(id)!);
      else look = { ...min, ports: [] };
      for (const k of within) if (k !== id) nodes.delete(k);
      resize(nodes, n, look, fold, sized, false);
      n.role = 'block';
      n.ports = at(look, n).ports;
    }
  }

  // Parents before children, as renderers expect.
  const order: ViewNode[] = [];
  const add = (parent: string | undefined) => {
    for (const n of nodes.values()) if (n.parent === parent) (order.push(n), add(n.id));
  };
  add(undefined);

  const force = new Set<string>();
  const opened = [...toggled].filter(([, open]) => open).map(([id]) => nodes.get(id)).filter((n) => n !== undefined);
  const edges: ViewEdge[] = [];
  const drawn = new Set<string>();
  const keep = (e: ViewEdge) => (edges.push(e), drawn.add(e.id));
  // Lines that ran between the same two boxes at the same places before: as they were.
  const ends = new Map(g.edges.map((e) => [e.id, e]));
  for (const k of entry.routes ?? []) {
    const now = ends.get(k.edge.id);
    if (!now || drawn.has(k.edge.id) || now.source.id !== k.edge.source || now.target.id !== k.edge.target || now.sourcePort !== k.edge.sourcePort || now.targetPort !== k.edge.targetPort) continue;
    if (sameBox(k.from, nodes.get(k.edge.source)) && sameBox(k.to, nodes.get(k.edge.target))) keep(k.edge);
  }
  for (const k of inner.values()) if (!drawn.has(k.edge.id) && nodes.has(k.edge.source) && nodes.has(k.edge.target)) keep(placed(k));
  for (const e of entry.view.edges) {
    if (drawn.has(e.id)) continue;
    const a = shiftOf(before.get(e.source), nodes.get(e.source));
    const b = shiftOf(before.get(e.target), nodes.get(e.target));
    let out = e;
    if (a && b && a.x === b.x && a.y === b.y) out = shifted(e, a.x, a.y);
    else force.add(e.id);
    // A shape made by hand fits the places it was made for: it comes back with them.
    const crosses = () => opened.some((f) => !insideOf(nodes, e.source, f.id) && !insideOf(nodes, e.target, f.id) && out.points.some((p, i) => i > 0 && segmentHits(out.points[i - 1]!, p, f)));
    if (out.bends && (force.has(e.id) || crosses())) {
      force.add(e.id);
      out = { ...out };
      delete out.bends;
    }
    keep(out);
  }
  return { entry: { ...entry, view: { ...entry.view, nodes: order, edges }, folds }, force, toggled };
}

/**
 * Gives `n` its new size, moves its neighbours by the difference and lets the
 * frames around it grow or shrink with them, outwards to the view.
 */
function resize(nodes: Map<string, ViewNode>, n: ViewNode, size: { width: number; height: number }, fold: Fold, sized: ReadonlySet<string>, opening: boolean): void {
  let box = n;
  let to = { width: size.width, height: size.height };
  for (;;) {
    const parent = box.parent ? nodes.get(box.parent) : undefined;
    const sibs = [...nodes.values()].filter((s) => s.parent === box.parent && s !== box);
    const was = extent([box, ...sibs]);
    const old = { x: box.x, y: box.y, width: box.width, height: box.height };
    setSize(box, to);
    if (opening) {
      const dw = Math.max(0, to.width - old.width);
      const dh = Math.max(0, to.height - old.height);
      for (const s of sibs) {
        const d = (fold.shifts[s.id] ??= [s.x >= old.x + old.width ? dw : 0, s.y >= old.y + old.height ? dh : 0]);
        moveTree(nodes, s.id, d[0], d[1]);
      }
    } else {
      const loose: ViewNode[] = [];
      for (const s of sibs) {
        const d = fold.shifts[s.id];
        if (d) moveTree(nodes, s.id, -d[0], -d[1]);
        else loose.push(s);
      }
      // Never opened here, or moved since: closed up evenly, as far as nothing is in the way.
      const at = new Map(loose.map((s) => [s.id, { x: s.x, y: s.y }]));
      closeUp(nodes, box, sibs, loose.filter((s) => s.x >= old.x + old.width), 'x', old.width - to.width);
      closeUp(nodes, box, sibs, loose.filter((s) => at.get(s.id)!.y >= old.y + old.height), 'y', old.height - to.height);
      for (const s of loose) fold.shifts[s.id] = [at.get(s.id)!.x - s.x, at.get(s.id)!.y - s.y];
    }
    if (!parent) return;
    const now = extent([box, ...sibs]);
    let g = fold.grew[parent.id];
    if (!g) {
      const by = (d: number, need: number) => (sized.has(parent.id) ? (opening ? Math.max(0, need) : 0) : opening ? Math.max(0, d) : Math.max(0, -d));
      g = fold.grew[parent.id] = [by(now.right - was.right, now.right + PAD.right - parent.x - parent.width), by(now.bottom - was.bottom, now.bottom + PAD.bottom - parent.y - parent.height)];
    }
    const sign = opening ? 1 : -1;
    // Never past its contents.
    to = {
      width: Math.max(parent.width + sign * g[0], now.right + PAD.right - parent.x),
      height: Math.max(parent.height + sign * g[1], now.bottom + PAD.bottom - parent.y),
    };
    box = parent;
  }
}

/** Moves `movers` left (or up) together, by at most `by`, stopping short of what stays. */
function closeUp(nodes: Map<string, ViewNode>, box: ViewNode, sibs: ViewNode[], movers: ViewNode[], axis: 'x' | 'y', by: number): void {
  if (by <= 0 || !movers.length) return;
  const [size, cross, crossSize] = axis === 'x' ? (['width', 'y', 'height'] as const) : (['height', 'x', 'width'] as const);
  const moving = new Set(movers);
  let d = by;
  for (const m of movers) {
    for (const s of [box, ...sibs]) {
      if (moving.has(s) || s[axis] >= m[axis] || s[cross] >= m[cross] + m[crossSize] || m[cross] >= s[cross] + s[crossSize]) continue;
      const gap = m[axis] - s[axis] - s[size];
      d = Math.min(d, Math.max(0, gap - GAP));
    }
  }
  for (const m of movers) moveTree(nodes, m.id, axis === 'x' ? -d : 0, axis === 'y' ? -d : 0);
}

/** After reconcile: what it still had to push belongs to the toggle too; lines that changed are remembered. */
export function rememberFolds(prev: SidecarView, folded: FoldResult, view: View, pushed: readonly string[]): Pick<SidecarView, 'folds' | 'routes'> {
  const folds = folded.entry.folds!;
  const before = new Map(folded.entry.view.nodes.map((n) => [n.id, n]));
  const after = new Map(view.nodes.map((n) => [n.id, n]));
  const last = [...folded.toggled].at(-1)!;
  for (const id of pushed) {
    const rec = folds[last[0]]!.shifts[id];
    const [a, b] = [before.get(id), after.get(id)];
    if (!rec || !a || !b) continue;
    const [pa, pb] = [a.parent ? before.get(a.parent)! : { x: 0, y: 0 }, b.parent ? after.get(b.parent)! : { x: 0, y: 0 }];
    const sign = last[1] ? 1 : -1;
    folds[last[0]]!.shifts[id] = [rec[0] + sign * (b.x - pb.x - a.x + pa.x), rec[1] + sign * (b.y - pb.y - a.y + pa.y)];
  }

  const was = new Map(rounded(prev.view.nodes).map((n) => [n.id, n]));
  const now = new Map(view.edges.map((e) => [e.id, e]));
  const kept: KeptRoute[] = [];
  for (const e of prev.view.edges) {
    const to = now.get(e.id);
    const [s, t] = [was.get(e.source), was.get(e.target)];
    if (!to || !s || !t || (to.source === e.source && to.target === e.target && JSON.stringify(to.points) === JSON.stringify(e.points))) continue;
    kept.push({ edge: e, from: rect(s), to: rect(t) });
  }
  const count = new Map<string, number>();
  const seen = new Set<string>();
  const routes = [...kept, ...(prev.routes ?? [])].filter((k) => {
    const key = JSON.stringify([k.edge.id, k.edge.source, k.edge.target, k.from, k.to]);
    const c = count.get(k.edge.id) ?? 0;
    if (!now.has(k.edge.id) || seen.has(key) || c >= ROUTES) return false;
    seen.add(key);
    count.set(k.edge.id, c + 1);
    return true;
  });
  return { folds, ...(routes.length ? { routes } : {}) };
}

/** Ids inside closed containers: still there, only not shown. */
export function hiddenIds(folds: Record<string, Fold> | undefined): Set<string> {
  return new Set(Object.values(folds ?? {}).flatMap((f) => f.open?.nodes.map((n) => n.id) ?? []));
}

/** Drops what is remembered about containers that are gone. */
export function pruneFolds(folds: Record<string, Fold> | undefined, view: View): Record<string, Fold> | undefined {
  if (!folds) return undefined;
  const ids = new Set(view.nodes.filter((n) => n.role === 'frame' || n.role === 'block').map((n) => n.id));
  const out: Record<string, Fold> = {};
  // From the shown ones inwards: a closed one may hold others.
  const queue = [...ids];
  for (const id of queue) {
    const f = folds[id];
    if (!f || out[id]) continue;
    out[id] = f;
    queue.push(...(f.open?.nodes.map((n) => n.id) ?? []));
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The user placed or resized `ids`: closing won't move those by what opening
 * did. For a container, that goes for its neighbours at that level and outwards.
 */
export function forgetFolds(entry: SidecarView, ids: readonly string[]): Pick<SidecarView, 'folds' | 'routes'> {
  const parent = new Map(entry.view.nodes.map((n) => [n.id, n.parent]));
  const folds = entry.folds && structuredClone(entry.folds);
  for (const [f, fold] of Object.entries(folds ?? {})) {
    const chain: string[] = [];
    for (let p: string | undefined = f; p; p = parent.get(p)) chain.push(p);
    for (const id of ids) {
      delete fold.shifts[id];
      const i = parent.has(f) ? chain.indexOf(id) : -1;
      if (i < 0) continue;
      const levels = new Set(chain.slice(i).map((c) => parent.get(c)));
      for (const s of Object.keys(fold.shifts)) if (levels.has(parent.get(s))) delete fold.shifts[s];
      for (const c of chain.slice(Math.max(i, 1))) delete fold.grew[c];
    }
  }
  return { ...(folds ? { folds } : {}), ...(entry.routes ? { routes: entry.routes } : {}) };
}

/** The user shaped or fixed this line: its earlier routes are not wanted back. */
export function forgetRoutes(entry: SidecarView, edgeId: string): SidecarView {
  if (!entry.routes?.some((k) => k.edge.id === edgeId)) return entry;
  const { routes, ...rest } = entry;
  const left = routes!.filter((k) => k.edge.id !== edgeId);
  return { ...rest, ...(left.length ? { routes: left } : {}) };
}

// ---------------------------------------------------------------- geometry

const rect = (n: Box): R4 => [n.x, n.y, n.width, n.height];
const sameBox = (r: R4, n: Box | undefined) => !!n && rect(n).every((v, i) => v === r[i]);
const extent = (ns: Box[]) => ({ right: Math.max(...ns.map((n) => n.x + n.width)), bottom: Math.max(...ns.map((n) => n.y + n.height)) });
const lookOf = (n: ViewNode): Look => ({ width: n.width, height: n.height, ports: n.ports.map((p) => ({ ...p, x: p.x - n.x, y: p.y - n.y })) });
const at = (l: Look, n: { x: number; y: number }): Look => ({ width: l.width, height: l.height, ports: l.ports.map((p) => ({ ...p, x: p.x + n.x, y: p.y + n.y })) });
const movedBy = (n: ViewNode, dx: number, dy: number): ViewNode => ({ ...n, x: n.x + dx, y: n.y + dy, ports: n.ports.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) });

function samePorts(ports: readonly ViewPort[], g: GraphNode): boolean {
  return ports.length === g.ports.size && ports.every((p) => g.ports.has(p.id));
}

function shifted(e: ViewEdge, dx: number, dy: number): ViewEdge {
  if (!dx && !dy) return e;
  const move = <P extends { x: number; y: number }>(p: P): P => ({ ...p, x: p.x + dx, y: p.y + dy });
  return { ...e, points: e.points.map(move), ...(e.bends ? { bends: e.bends.map(move) } : {}), ...(e.labelBox ? { labelBox: move(e.labelBox) } : {}) };
}

/** How far a node moved; undefined when it is new, gone or another size. */
function shiftOf(a: ViewNode | undefined, b: ViewNode | undefined): { x: number; y: number } | undefined {
  return a && b && a.width === b.width && a.height === b.height ? { x: b.x - a.x, y: b.y - a.y } : undefined;
}

function insideOf(nodes: Map<string, ViewNode>, id: string, frame: string): boolean {
  for (let p: string | undefined = id; p; p = nodes.get(p)?.parent) if (p === frame) return true;
  return false;
}

function moveTree(nodes: Map<string, ViewNode>, id: string, dx: number, dy: number): void {
  if (!dx && !dy) return;
  const n = nodes.get(id)!;
  nodes.set(id, Object.assign(n, movedBy(n, dx, dy)));
  for (const k of nodes.values()) if (k.parent === id) moveTree(nodes, k.id, dx, dy);
}

/** Ports on the far sides follow the border; the others stay. */
function setSize(n: ViewNode, to: { width: number; height: number }): void {
  const dw = to.width - n.width;
  const dh = to.height - n.height;
  n.ports = n.ports.map((p) => ({ ...p, x: p.x + (p.side === 'right' ? dw : 0), y: p.y + (p.side === 'bottom' ? dh : 0) }));
  n.width = to.width;
  n.height = to.height;
}

/** Whole pixels, relative to the parent first, exactly as reconcile rounds. */
function rounded(nodes: readonly ViewNode[]): ViewNode[] {
  const old = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, ViewNode>();
  for (const n of nodes) {
    const p = n.parent ? old.get(n.parent) : undefined;
    const q = n.parent ? out.get(n.parent) : undefined;
    const to = { x: Math.round(n.x - (p?.x ?? 0)) + (q?.x ?? 0), y: Math.round(n.y - (p?.y ?? 0)) + (q?.y ?? 0), width: Math.round(n.width), height: Math.round(n.height) };
    out.set(n.id, { ...n, ...to, ports: n.ports.map((x) => portOnBorder(x, n, to)) });
  }
  return [...out.values()];
}
