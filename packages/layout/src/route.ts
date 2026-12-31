/**
 * Orthogonal connector routing around obstacles (our own, see ADR-0021).
 *
 * The approach of libavoid's orthogonal router (Wybrow, Marriott and Stuckey,
 * "Orthogonal connector routing", 2009), simplified: a sparse grid made of the
 * lines that run along every obstacle at a fixed margin, plus the channel
 * midlines between neighbouring obstacles, and A* over (grid point, heading)
 * with a cost for length, bends and segments other edges already use. Routes
 * never enter an obstacle; they leave and enter nodes perpendicular to a side
 * (or a port's side).
 */
export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface RouteEnd {
  rect: Rect;
  /** A fixed attachment point on the rect's border, and the side it is on. */
  port?: Point & { side: Side };
  /** The other end lies inside this rect: leave it inwards. */
  inward?: boolean;
  /** The only places a floating end may attach: sides, and how far along them. */
  points?: { side: Side; at: number }[];
  /** A free point (a hand-placed bend, ADR-0024): the rect is that point; reached from any side, and no obstacle. */
  point?: boolean;
}

export interface RouteRequest {
  id: string;
  /** Requests that are parts of one connection (the two ends of a hand-shaped one), next to each other in the list: they may share a path. */
  line?: string;
  source: RouteEnd;
  target: RouteEnd;
  /** Rects the route must not cross. The ends' own rects are added automatically unless `inward`. */
  obstacles: Rect[];
}

export interface RouteOptions {
  /** Distance kept from obstacles. */
  margin?: number;
  /** Cost of one bend, in pixels of length. */
  bend?: number;
  /** Cost per segment another route already uses, in pixels per pixel. */
  shared?: number;
  /** Distance between parallel segments of different routes. */
  spacing?: number;
  /**
   * A flowchart's lines (ADR-0041): from and to the middles of sides, beside
   * the middle where that is taken, crossing and running over as few others as possible.
   */
  flow?: boolean;
  /** Routes already drawn, which new routes prefer not to share lines with. */
  existing?: Point[][];
}

const DIRS: Record<Side, Point> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };
const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];

/** Routes edges one after the other; later ones avoid the segments earlier ones use. */
export function routeEdges(requests: RouteRequest[], options: RouteOptions = {}): Map<string, Point[]> {
  const out = options.flow ? routeFlow(requests, options) : routeApart(requests, options);
  // Each route may only be nudged into space that was free for it.
  const boxes = new Map(requests.map((r) => [r.id, [...r.obstacles, ...(r.source.inward || r.source.point ? [] : [r.source.rect]), ...(r.target.inward || r.target.point ? [] : [r.target.rect])]]));
  nudge(out, boxes, options.spacing ?? 6, new Map(requests.map((r) => [r.id, r.line ?? r.id])));
  return out;
}

/** The stretches other lines take, by the grid line they are on. */
type Used = Map<string, [number, number][]>;
function take(used: Used, pts: Point[]): void {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const key = segKey(a, b);
    const [p, q] = a.x === b.x ? [a.y, b.y] : [a.x, b.x];
    used.set(key, [...(used.get(key) ?? []), [Math.min(p, q), Math.max(p, q)]]);
  }
}

/** Lines that keep from running over others. */
function routeApart(requests: RouteRequest[], options: RouteOptions): Map<string, Point[]> {
  const used: Used = new Map();
  const out = new Map<string, Point[]>();
  // Where lines leave and arrive: one of each at the same point would look like one line passing by.
  const ends: Drawn['ends'] = [];
  const attach = (pts: Point[]) => ends.push(...drawnFrom([pts]).ends);
  for (const pts of options.existing ?? []) (take(used, pts), attach(pts));
  // The parts of one connection don't avoid each other: they count as taken once all are drawn.
  let own: Point[][] = [];
  requests.forEach((r, i) => {
    const pts = routeOne(r, options, used, undefined, ends);
    out.set(r.id, pts);
    attach(pts);
    own.push(pts);
    if (r.line !== undefined && requests[i + 1]?.line === r.line) return;
    for (const p of own) take(used, p);
    own = [];
  });
  return out;
}

/**
 * A flowchart's lines. Each is led around those drawn before it, which could
 * not know of it. So the ones in each other's way are then drawn once more,
 * now that all the others are there. (More rounds find next to nothing.)
 */
function routeFlow(requests: RouteRequest[], options: RouteOptions): Map<string, Point[]> {
  const out = new Map<string, Point[]>();
  const others = (id: string) => [...(options.existing ?? []), ...[...out].flatMap(([o, pts]) => (o === id ? [] : [pts]))];
  const route = (r: RouteRequest) => out.set(r.id, routeOne(r, options, new Map(), drawnFrom(others(r.id))));
  requests.forEach(route);
  for (const r of requests) if (inTheWay(out.get(r.id)!, others(r.id))) route(r);
  return out;
}

/**
 * Spreads overlapping collinear segments of different routes apart, like
 * libavoid's nudging. Only inner segments move (the ones not touching a node),
 * so ends stay put and routes stay orthogonal; a shift that would hit a box is skipped.
 */
function nudge(routes: Map<string, Point[]>, boxes: Map<string, Rect[]>, spacing: number, lineOf: Map<string, string>): void {
  interface Seg { id: string; k: number; at: number; lo: number; hi: number; vertical: boolean }
  const segs: Seg[] = [];
  for (const [id, pts] of routes) {
    for (let k = 1; k < pts.length - 2; k++) {
      const a = pts[k]!;
      const b = pts[k + 1]!;
      const vertical = a.x === b.x;
      segs.push({ id, k, vertical, at: vertical ? a.x : a.y, lo: vertical ? Math.min(a.y, b.y) : Math.min(a.x, b.x), hi: vertical ? Math.max(a.y, b.y) : Math.max(a.x, b.x) });
    }
  }
  const groups = new Map<string, Seg[]>();
  for (const sg of segs) {
    const key = `${sg.vertical ? 'v' : 'h'}${sg.at}`;
    groups.set(key, [...(groups.get(key) ?? []), sg]);
  }
  for (const group of groups.values()) {
    if (new Set(group.map((g) => lineOf.get(g.id))).size < 2) continue;
    // Clusters of segments whose spans overlap.
    group.sort((a, b) => a.lo - b.lo);
    let cluster: Seg[] = [];
    let end = -Infinity;
    const flush = () => {
      if (new Set(cluster.map((c) => lineOf.get(c.id))).size > 1) {
        cluster.forEach((c, i) => shift(routes, boxes, c, (i - (cluster.length - 1) / 2) * spacing));
      }
      cluster = [];
    };
    for (const sg of group) {
      if (sg.lo >= end) flush();
      cluster.push(sg);
      end = Math.max(end, sg.hi);
    }
    flush();
  }
}

function shift(routes: Map<string, Point[]>, boxes: Map<string, Rect[]>, sg: { id: string; k: number; vertical: boolean }, by: number): void {
  if (!by) return;
  const pts = routes.get(sg.id)!;
  const moved = pts.map((p) => ({ ...p }));
  for (const i of [sg.k, sg.k + 1]) {
    if (sg.vertical) moved[i]!.x += by;
    else moved[i]!.y += by;
  }
  for (let i = sg.k - 1; i <= sg.k + 1; i++) {
    const a = moved[i]!;
    const b = moved[i + 1]!;
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    if (boxes.get(sg.id)!.some((r) => x1 > r.x + 0.5 && x0 < r.x + r.width - 0.5 && y1 > r.y + 0.5 && y0 < r.y + r.height - 0.5)) return;
  }
  routes.set(sg.id, moved);
}

/**
 * How far apart two places may be and still be the same one to the eye. Boxes
 * stand on whole pixels, so the middles of an odd and an even one differ by
 * half a pixel, and `unjog` draws such a line straight: a drawn line may be this
 * far from the middle it was led to. So places are compared by distance, never
 * by equal coordinates.
 */
const SAME = 1;

/** What a flowchart's line keeps clear of: the stretches of the others, and the points they leave from and arrive at. */
interface Drawn {
  segs: Seg[];
  ends: { at: Point; way: 'out' | 'in' }[];
}
/** A straight stretch: at `at`, from `lo` to `hi`. */
interface Seg {
  upright: boolean;
  at: number;
  lo: number;
  hi: number;
}
const segsOf = (pts: Point[]): Seg[] =>
  pts.slice(1).map((b, i) => {
    const a = pts[i]!;
    return a.x === b.x ? { upright: true, at: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) } : { upright: false, at: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) };
  });
const drawnFrom = (lines: Point[][]): Drawn => ({
  segs: lines.flatMap(segsOf),
  ends: lines.filter((l) => l.length > 1).flatMap((l) => [{ at: l[0]!, way: 'out' as const }, { at: l[l.length - 1]!, way: 'in' as const }]),
});
/** Whether a line crosses one of the others, or runs over it. */
function inTheWay(line: Point[], others: Point[][]): boolean {
  const theirs = others.flatMap(segsOf);
  return segsOf(line).some((s) =>
    theirs.some((o) => (s.upright === o.upright ? Math.abs(s.at - o.at) <= SAME && Math.min(s.hi, o.hi) > Math.max(s.lo, o.lo) : o.lo < s.at && s.at < o.hi && s.lo < o.at && o.at < s.hi)),
  );
}
/** The stretches a line along x (or y, when not upright) = `at` would run over. */
const drawnAlong = (d: Drawn, upright: boolean, at: number) => d.segs.filter((s) => s.upright === upright && Math.abs(s.at - at) <= SAME);
/** Crossing a line costs as much as a detour of this many pixels. */
const CROSSING = 300;
/**
 * Getting onto a line costs more than crossing it, however short the stretch:
 * two lines on top of each other look like one, and a line that turns onto
 * another and off again on its far side has crossed it too.
 */
const ONTO = 600;
/** And each pixel along it. */
const ALONG = 3;
/** Leaving or arriving beside the middle of a side: better than sharing the middle with a line that goes the other way, worse than a free side near by. */
const BESIDE = 120;
/** Off a flowchart, a middle wins over the points beside it, unless one of those saves a bend. */
const OFF_MIDDLE = 16;
/** Sharing a point with a line that goes the other way costs more than stepping off the middle. */
const TAKEN = 60;
function attachCost(ends: Drawn['ends'], s: Start, way: 'out' | 'in'): number {
  const taken = ends.some((e) => e.way !== way && Math.abs(e.at.x - s.at.x) <= SAME && Math.abs(e.at.y - s.at.y) <= SAME);
  return (s.beside ? OFF_MIDDLE : 0) + (taken ? TAKEN : 0);
}
/**
 * What it costs to attach at a point, with the short stretch from there to the
 * grid. Two arriving lines may meet; an answer never leaves where another line is.
 */
function endCost(d: Drawn, s: Start, way: 'out' | 'in'): number {
  const near = (p: Point) => Math.abs(p.x - s.at.x) <= SAME && Math.abs(p.y - s.at.y) <= SAME;
  let cost = s.beside ? BESIDE : 0;
  for (const e of d.ends) if (near(e.at)) cost += way === 'in' && e.way === 'in' ? 60 : 400;
  const [stub] = segsOf([s.at, s.stub]);
  for (const o of d.segs) {
    if (o.upright !== stub!.upright) {
      if (o.at > stub!.lo && o.at < stub!.hi && stub!.at > o.lo && stub!.at < o.hi) cost += CROSSING;
    } else if (Math.abs(o.at - stub!.at) <= SAME && Math.min(o.hi, stub!.hi) > Math.max(o.lo, stub!.lo)) {
      // Lines that end at this very point are counted above.
      const [a, b] = o.upright ? [{ x: o.at, y: o.lo }, { x: o.at, y: o.hi }] : [{ x: o.lo, y: o.at }, { x: o.hi, y: o.at }];
      if (!near(a) && !near(b)) cost += ONTO;
    }
  }
  return cost;
}

const r1 = (v: number) => Math.round(v * 2) / 2;
const segKey = (a: Point, b: Point) => (a.x === b.x ? `v${r1(a.x)}` : `h${r1(a.y)}`);

interface Start {
  /** Point on the border. */
  at: Point;
  /** First grid point, `margin` away from the border. */
  stub: Point;
  dir: Point;
  /** Beside the middle of a side, for when that is taken or a straight line is to be had. */
  beside?: true;
}

/** Where an end may attach: its connection points; without them a side's centre, and points facing the other end. */
function starts(end: RouteEnd, other: Rect, margin: number, flow = false): Start[] {
  const { rect: r } = end;
  if (end.point) return SIDES.map((side) => ({ at: { x: r.x, y: r.y }, stub: { x: r.x, y: r.y }, dir: DIRS[side] }));
  if (end.port) {
    const d = DIRS[end.port.side];
    const s = end.inward ? -1 : 1;
    const dir = { x: d.x * s, y: d.y * s };
    return [{ at: { x: end.port.x, y: end.port.y }, stub: { x: end.port.x + dir.x * margin, y: end.port.y + dir.y * margin }, dir }];
  }
  if (end.points) {
    // A shape with no point on its outline (a cloud) takes its side middles.
    const points = end.points.length ? end.points : SIDES.map((side) => ({ side, at: 0.5 }));
    return points.map(({ side, at: part }) => {
      const dir = DIRS[side];
      const at = dir.x ? { x: dir.x > 0 ? r.x + r.width : r.x, y: r1(r.y + r.height * part) } : { x: r1(r.x + r.width * part), y: dir.y > 0 ? r.y + r.height : r.y };
      return { at, stub: { x: at.x + dir.x * margin, y: at.y + dir.y * margin }, dir, ...(part === 0.5 ? {} : { beside: true as const }) };
    });
  }
  const inset = Math.min(10, r.width / 4, r.height / 4);
  // A side's centre, and the middle of the span both boxes share on that axis
  // (so boxes that overlap get a straight line). Only when they do overlap: the
  // span is empty otherwise, and its "middle" would be a corner of the box.
  const facing = (lo: number, size: number, olo: number, osize: number) => {
    const a = Math.max(lo, olo);
    const b = Math.min(lo + size, olo + osize);
    return !flow && b > a ? [Math.max(lo + inset, Math.min(lo + size - inset, (a + b) / 2))] : [];
  };
  // Along x (top/bottom sides) and along y (left/right sides).
  const alongX = [r.x + r.width / 2, ...facing(r.x, r.width, other.x, other.width)];
  const alongY = [r.y + r.height / 2, ...facing(r.y, r.height, other.y, other.height)];
  const out: Start[] = [];
  const s = end.inward ? -1 : 1;
  for (const side of SIDES) {
    const d = DIRS[side];
    const dir = { x: d.x * s, y: d.y * s };
    for (const v of new Set((d.x ? alongY : alongX).map(r1))) {
      const at = d.x ? { x: d.x > 0 ? r.x + r.width : r.x, y: v } : { x: v, y: d.y > 0 ? r.y + r.height : r.y };
      out.push({ at, stub: { x: at.x + dir.x * margin, y: at.y + dir.y * margin }, dir });
    }
    if (!flow) continue;
    for (const part of [0.25, 0.75]) {
      const at = d.x ? { x: d.x > 0 ? r.x + r.width : r.x, y: r1(r.y + r.height * part) } : { x: r1(r.x + r.width * part), y: d.y > 0 ? r.y + r.height : r.y };
      out.push({ at, stub: { x: at.x + dir.x * margin, y: at.y + dir.y * margin }, dir, beside: true });
    }
  }
  return out;
}

/**
 * Routes within a window around the two ends first (a route rarely needs to
 * go far), then over everything if the window has no way through.
 */
function routeOne(req: RouteRequest, opt: RouteOptions, used: Used, drawn?: Drawn, ends: Drawn['ends'] = []): Point[] {
  const a = req.source.rect;
  const b = req.target.rect;
  const pad = 240;
  const win = { x0: Math.min(a.x, b.x) - pad, y0: Math.min(a.y, b.y) - pad, x1: Math.max(a.x + a.width, b.x + b.width) + pad, y1: Math.max(a.y + a.height, b.y + b.height) + pad };
  const pts = routeIn(req, opt, used, win, drawn, ends) ?? routeIn(req, opt, used, undefined, drawn, ends) ?? straight(req);
  // A route from or to a hand-placed bend must end exactly on it.
  return req.source.point || req.target.point ? pts : unjog(pts);
}

/**
 * Two ends that miss each other by a pixel at most are drawn as one straight
 * line. Boxes sit on whole pixels, so the middles of an odd and an even box
 * can never agree exactly.
 */
function unjog(pts: Point[]): Point[] {
  if (pts.length !== 4) return pts;
  const [a, b, c, d] = pts as [Point, Point, Point, Point];
  if (a.x === b.x && c.x === d.x && Math.abs(b.x - c.x) <= SAME && Math.sign(b.y - a.y) === Math.sign(d.y - c.y)) return [a, { x: a.x, y: d.y }];
  if (a.y === b.y && c.y === d.y && Math.abs(b.y - c.y) <= SAME && Math.sign(b.x - a.x) === Math.sign(d.x - c.x)) return [a, { x: d.x, y: a.y }];
  return pts;
}

type Window = { x0: number; y0: number; x1: number; y1: number };

function routeIn(req: RouteRequest, opt: RouteOptions, used: Used, win: Window | undefined, drawn?: Drawn, ends: Drawn['ends'] = []): Point[] | undefined {
  const bendCost = opt.bend ?? 40;
  const sharedCost = opt.shared ?? 0.6;
  // An obstacle that overlaps an end (a node dropped onto another) cannot be avoided: ignore it.
  const overlap = (o: Rect, r: Rect) => o.x < r.x + r.width && r.x < o.x + o.width && o.y < r.y + r.height && r.y < o.y + o.height;
  const obstacles = req.obstacles.filter(
    (o) => (req.source.inward || req.source.point || !overlap(o, req.source.rect)) && (req.target.inward || req.target.point || !overlap(o, req.target.rect)) && (!win || (o.x < win.x1 && o.x + o.width > win.x0 && o.y < win.y1 && o.y + o.height > win.y0)),
  );
  // An obstacle closer to an end than the margin: keep half the gap instead, so the end can still leave.
  const gap = (o: Rect, r: Rect) => Math.max(o.x - (r.x + r.width), r.x - (o.x + o.width), o.y - (r.y + r.height), r.y - (o.y + o.height));
  let margin = opt.margin ?? 12;
  for (const o of obstacles) for (const end of [req.source, req.target]) if (!end.inward && !end.point) margin = Math.min(margin, Math.max(1, gap(o, end.rect) / 2));
  if (!req.source.inward && !req.source.point) obstacles.push(req.source.rect);
  if (!req.target.inward && !req.target.point) obstacles.push(req.target.rect);
  const inflated = obstacles.map((o) => ({ x0: o.x - margin, y0: o.y - margin, x1: o.x + o.width + margin, y1: o.y + o.height + margin }));
  const inside = (x: number, y: number) => inflated.some((o) => x > o.x0 + 0.01 && x < o.x1 - 0.01 && y > o.y0 + 0.01 && y < o.y1 - 0.01);

  const S = starts(req.source, req.target.rect, margin, opt.flow).filter((s) => req.source.point || !inside(s.stub.x, s.stub.y));
  const T = starts(req.target, req.source.rect, margin, opt.flow).filter((s) => req.target.point || !inside(s.stub.x, s.stub.y));
  if (!S.length || !T.length) return undefined;

  // Grid lines: obstacle borders at the margin, channel midlines, and the stubs.
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const o of inflated) {
    xs.add(r1(o.x0)).add(r1(o.x1));
    ys.add(r1(o.y0)).add(r1(o.y1));
  }
  for (const s of [...S, ...T]) {
    xs.add(r1(s.stub.x));
    ys.add(r1(s.stub.y));
  }
  const all = [...S, ...T].map((s) => s.stub);
  let minX = Math.min(...[...xs], ...all.map((p) => p.x)) - margin * 3;
  let maxX = Math.max(...[...xs], ...all.map((p) => p.x)) + margin * 3;
  let minY = Math.min(...[...ys], ...all.map((p) => p.y)) - margin * 3;
  let maxY = Math.max(...[...ys], ...all.map((p) => p.y)) + margin * 3;
  if (win) {
    // Stay inside the window: obstacles outside it were left out.
    minX = Math.max(minX, win.x0);
    maxX = Math.min(maxX, win.x1);
    minY = Math.max(minY, win.y0);
    maxY = Math.min(maxY, win.y1);
    for (const v of [...xs]) if (v < minX || v > maxX) xs.delete(v);
    for (const v of [...ys]) if (v < minY || v > maxY) ys.delete(v);
    if (all.some((p) => p.x < minX || p.x > maxX || p.y < minY || p.y > maxY)) return undefined;
  }
  xs.add(r1(minX)).add(r1(maxX));
  ys.add(r1(minY)).add(r1(maxY));
  const withMidlines = (set: Set<number>) => {
    const v = [...set].sort((a, b) => a - b);
    for (let i = 1; i < v.length; i++) if (v[i]! - v[i - 1]! > margin * 2) set.add(r1((v[i]! + v[i - 1]!) / 2));
    return [...set].sort((a, b) => a - b);
  };
  const X = withMidlines(xs);
  const Y = withMidlines(ys);
  const xi = new Map(X.map((v, i) => [v, i]));
  const yi = new Map(Y.map((v, i) => [v, i]));
  const W = X.length;
  const H = Y.length;

  // Steps blocked by an obstacle, marked once per obstacle over its index range.
  // hBlock[j*W+i]: the step (i,j)->(i+1,j); vBlock[j*W+i]: the step (i,j)->(i,j+1).
  const hBlock = new Uint8Array(W * H);
  const vBlock = new Uint8Array(W * H);
  const lower = (a: number[], v: number) => {
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m]! < v) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const E = 0.01;
  for (const o of inflated) {
    // Lines strictly inside the obstacle, and steps whose span overlaps it.
    const i0 = lower(X, o.x0 + E);
    const i1 = lower(X, o.x1 - E); // first index >= x1
    const j0 = lower(Y, o.y0 + E);
    const j1 = lower(Y, o.y1 - E);
    const si0 = Math.max(0, lower(X, o.x0 + E) - 1);
    const sj0 = Math.max(0, lower(Y, o.y0 + E) - 1);
    for (let j = j0; j < j1; j++) for (let i = si0; i < Math.min(W - 1, i1); i++) hBlock[j * W + i] = 1;
    for (let i = i0; i < i1; i++) for (let j = sj0; j < Math.min(H - 1, j1); j++) vBlock[j * W + i] = 1;
  }
  const stepFree = (i: number, j: number, i2: number, j2: number) =>
    j === j2 ? !hBlock[j * W + Math.min(i, i2)] : !vBlock[Math.min(j, j2) * W + i];

  // Lines already drawn along each grid line.
  const overX = drawn && X.map((x) => drawnAlong(drawn, true, x));
  const overY = drawn && Y.map((y) => drawnAlong(drawn, false, y));
  const cross = drawn && crossingsOn(drawn, X, Y);

  // A* over (point, heading). Headings: 0 right, 1 left, 2 down, 3 up.
  const HD = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
  const hOf = (d: Point) => HD.findIndex((h) => h.x === d.x && h.y === d.y);
  const N = W * H * 4;
  const g = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const goal = new Map<number, { want: number; cost: number }[]>(); // point index -> final headings that enter the target, and what that side costs
  for (const t of T) {
    const p = yi.get(r1(t.stub.y))! * W + xi.get(r1(t.stub.x))!;
    goal.set(p, [...(goal.get(p) ?? []), { want: hOf({ x: -t.dir.x, y: -t.dir.y }), cost: drawn ? endCost(drawn, t, 'in') : attachCost(ends, t, 'in') }]);
  }
  const tx = T.map((t) => t.stub);
  // How far each grid point is from the nearest way into the target, worked out when first asked for.
  const left = new Float64Array(W * H).fill(-1);
  const heur = (i: number, j: number) => {
    const at = j * W + i;
    if (left[at]! < 0) left[at] = Math.min(...tx.map((p) => Math.abs(X[i]! - p.x) + Math.abs(Y[j]! - p.y)));
    return left[at]!;
  };
  // What already runs along each grid line.
  const usedX = X.map((x) => used.get(`v${x}`) ?? []);
  const usedY = Y.map((y) => used.get(`h${y}`) ?? []);
  // How many of them a step would run over; more than three count as three.
  const under = (spans: [number, number][], a: number, b: number) => (spans.length ? Math.min(3, spans.filter(([lo, hi]) => Math.min(hi, Math.max(a, b)) > Math.max(lo, Math.min(a, b))).length) : 0);

  const heap = new Heap();
  for (const s of S) {
    const p = yi.get(r1(s.stub.y))! * W + xi.get(r1(s.stub.x))!;
    const st = p * 4 + hOf(s.dir);
    g[st] = drawn ? endCost(drawn, s, 'out') : attachCost(ends, s, 'out');
    heap.push(st, g[st]! + heur(p % W, Math.floor(p / W)));
  }
  let best = -1;
  let bestCost = Infinity;
  while (heap.size) {
    const [st, f] = heap.pop();
    if (f >= bestCost) break;
    const p = st >> 2;
    const h = st & 3;
    const i = p % W;
    const j = (p - i) / W;
    for (const { want, cost } of goal.get(p) ?? []) {
      const c = g[st]! + cost + (cross && want === h ? CROSSING * cross.at[h < 2 ? 0 : 1]![p]! : 0) + (want === h ? 0 : bendCost * (want === (h ^ 1) ? 2 : 1));
      if (c < bestCost) {
        bestCost = c;
        best = st;
      }
    }
    for (let nh = 0; nh < 4; nh++) {
      if (nh === (h ^ 1)) continue; // no U-turns
      const i2 = i + HD[nh]!.x;
      const j2 = j + HD[nh]!.y;
      if (i2 < 0 || j2 < 0 || i2 >= W || j2 >= H || !stepFree(i, j, i2, j2)) continue;
      const len = Math.abs(X[i2]! - X[i]!) + Math.abs(Y[j2]! - Y[j]!);
      let over = 0;
      if (overX && overY) {
        // Only where it would run along a line that is there, and by how much.
        const [from, to] = nh < 2 ? [X[i]!, X[i2]!] : [Y[j]!, Y[j2]!];
        for (const s of nh < 2 ? overY[j]! : overX[i]!) {
          const along = Math.min(s.hi, Math.max(from, to)) - Math.max(s.lo, Math.min(from, to));
          if (along <= 0) continue;
          const already = nh === h && from > s.lo && from < s.hi;
          over += ALONG * along + (already ? 0 : ONTO);
        }
        // A line crossed on the way to the next point, or at this one when it goes straight on.
        if (cross) over += CROSSING * (cross.after[nh < 2 ? 0 : 1]![Math.min(j, j2) * W + Math.min(i, i2)]! + (nh === h ? cross.at[nh < 2 ? 0 : 1]![p]! : 0));
      } else over = len * sharedCost * (nh < 2 ? under(usedY[j]!, X[i]!, X[i2]!) : under(usedX[i]!, Y[j]!, Y[j2]!));
      const c = g[st]! + len + over + (nh === h ? 0 : bendCost);
      const ns = (j2 * W + i2) * 4 + nh;
      if (c < g[ns]!) {
        g[ns] = c;
        prev[ns] = st;
        heap.push(ns, c + heur(i2, j2));
      }
    }
  }
  if (best < 0) return undefined;

  const path: Point[] = [];
  for (let st = best; st >= 0; st = prev[st]!) {
    const p = st >> 2;
    path.push({ x: X[p % W]!, y: Y[Math.floor(p / W)]! });
  }
  path.reverse();
  const first = best0(best, prev);
  const s = S.find((x) => r1(x.stub.x) === path[0]!.x && r1(x.stub.y) === path[0]!.y && hOf(x.dir) === (first & 3))!;
  const lastH = best & 3;
  const t = T.find((x) => r1(x.stub.x) === path[path.length - 1]!.x && r1(x.stub.y) === path[path.length - 1]!.y && hOf({ x: -x.dir.x, y: -x.dir.y }) === lastH)
    ?? T.find((x) => r1(x.stub.x) === path[path.length - 1]!.x && r1(x.stub.y) === path[path.length - 1]!.y)!;
  return simplify([s.at, ...path, t.at]);
}

/** How many drawn lines a path crosses at each grid point, and between it and the next: `[0]` going along x, `[1]` along y. */
function crossingsOn(d: Drawn, X: number[], Y: number[]): { at: [Uint8Array, Uint8Array]; after: [Uint8Array, Uint8Array] } {
  const W = X.length;
  const table = (): [Uint8Array, Uint8Array] => [new Uint8Array(W * Y.length), new Uint8Array(W * Y.length)];
  const at = table();
  const after = table();
  for (const s of d.segs) {
    // An upright line is crossed by going along x, at the y it covers.
    const [own, other] = s.upright ? [X, Y] : [Y, X];
    const way = s.upright ? 0 : 1;
    const on = own.findIndex((v) => Math.abs(v - s.at) <= SAME);
    const k = on >= 0 ? on : own.findLastIndex((v) => v < s.at);
    if (k < 0 || (on < 0 && k === own.length - 1)) continue;
    const into = (on >= 0 ? at : after)[way];
    other.forEach((v, m) => {
      if (v > s.lo && v < s.hi) into[s.upright ? m * W + k : k * W + m]!++;
    });
  }
  return { at, after };
}

function best0(st: number, prev: Int32Array): number {
  while (prev[st]! >= 0) st = prev[st]!;
  return st;
}

/** Drops repeated and collinear points. */
export function simplify(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const q = { x: r1(p.x), y: r1(p.y) };
    const a = out[out.length - 1];
    if (a && a.x === q.x && a.y === q.y) continue;
    const b = out[out.length - 2];
    if (a && b && ((b.x === a.x && a.x === q.x) || (b.y === a.y && a.y === q.y))) out.pop();
    out.push(q);
  }
  return out;
}

/** A sideways step this short in a line shaped by hand is a slip, not a shape. */
const KINK = 4;

/**
 * A hand-shaped route without its kinks: where the line steps aside by a few
 * pixels and goes on the same way, the part not attached to a box is moved in
 * line with the other. The ends stay where they are.
 */
export function unkink(points: Point[], upTo = KINK): Point[] {
  const tidy = (pts: Point[]): Point[] => {
    const out = simplify(pts);
    return out.length < pts.length ? tidy(out) : out;
  };
  let pts = tidy(points);
  for (let i = 1; i + 2 < pts.length; ) {
    const [a, b, c, d] = pts.slice(i - 1, i + 3) as [Point, Point, Point, Point];
    const along = b.x === c.x ? 'x' : 'y'; // the axis the lines before and after the step run on
    const across = along === 'x' ? 'y' : 'x';
    const step = Math.abs(c[across] - b[across]);
    const same = Math.sign(b[along] - a[along]) === Math.sign(d[along] - c[along]);
    const fromEnd = i === 1;
    const toEnd = i + 2 === pts.length - 1;
    if (step > upTo || !same || (fromEnd && toEnd)) {
      i++;
      continue;
    }
    const to = toEnd ? c[across] : b[across];
    pts = tidy(pts.map((p, j) => ((toEnd ? j === i - 1 || j === i : j === i + 1 || j === i + 2) ? { ...p, [across]: to } : p)));
    i = 1;
  }
  return unjog(pts);
}

/** Fallback when no route exists (an end walled in): a Z between the facing borders. */
function straight(req: RouteRequest): Point[] {
  const s = req.source.rect;
  const t = req.target.rect;
  const cs = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
  const ct = { x: t.x + t.width / 2, y: t.y + t.height / 2 };
  if (Math.abs(ct.y - cs.y) >= Math.abs(ct.x - cs.x)) {
    const down = ct.y > cs.y;
    const a = req.source.port ?? { x: cs.x, y: down ? s.y + s.height : s.y };
    const b = req.target.port ?? { x: ct.x, y: down ? t.y : t.y + t.height };
    const mid = (a.y + b.y) / 2;
    return simplify([a, { x: a.x, y: mid }, { x: b.x, y: mid }, b]);
  }
  const right = ct.x > cs.x;
  const a = req.source.port ?? { x: right ? s.x + s.width : s.x, y: cs.y };
  const b = req.target.port ?? { x: right ? t.x : t.x + t.width, y: ct.y };
  const mid = (a.x + b.x) / 2;
  return simplify([a, { x: mid, y: a.y }, { x: mid, y: b.y }, b]);
}

/** Midpoint of the longest segment, where a label goes. */
export function labelAnchor(pts: Point[]): Point {
  let best = { x: pts[0]!.x, y: pts[0]!.y };
  let len = -1;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const l = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (l > len) {
      len = l;
      best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return best;
}

/** Binary min-heap of (state, priority). */
class Heap {
  private s: number[] = [];
  private p: number[] = [];
  get size(): number {
    return this.s.length;
  }
  push(state: number, prio: number): void {
    this.s.push(state);
    this.p.push(prio);
    let i = this.s.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.p[up]! <= this.p[i]!) break;
      this.swap(i, up);
      i = up;
    }
  }
  pop(): [number, number] {
    const top: [number, number] = [this.s[0]!, this.p[0]!];
    const ls = this.s.pop()!;
    const lp = this.p.pop()!;
    if (this.s.length) {
      this.s[0] = ls;
      this.p[0] = lp;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.s.length && this.p[l]! < this.p[m]!) m = l;
        if (r < this.s.length && this.p[r]! < this.p[m]!) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    [this.s[a], this.s[b]] = [this.s[b]!, this.s[a]!];
    [this.p[a], this.p[b]] = [this.p[b]!, this.p[a]!];
  }
}
