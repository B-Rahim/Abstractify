/**
 * Lines the way a person would draw them (ADR-0046). ELK leads every line
 * through the place it kept for the line's label, so a line often steps aside
 * and back, or turns more than it has to. Once the boxes are placed, each line
 * is looked at again: between the same two sides, is there a path with fewer
 * corners that touches no box and no label, crosses no more lines and runs
 * along none? Then the line takes it, and its label goes with it.
 */
import { textWidth } from './measure.js';
import type { Point, Rect } from './route.js';
import { portsPastNames } from './top-ports.js';
import type { View, ViewEdge, ViewNode } from './types.js';

/** A sideways step shorter than this reads as a flaw. */
const STEP = 20;
/** Closest a line comes to a box, and to a frame's border it runs along. */
const CLEAR = 7;
/** Closest two lines run side by side. */
const APART = 9;
/** Shortest first and last stretch, so an arrowhead has room. */
const END = 14;
/** How far past its ends a line may turn, and how finely places to turn are tried. */
const REACH = 60;
const GRID = 4;
/** A corner costs as much as this many pixels of length times ten. */
const COST = { corner: 40, step: 30, crossing: 40, length: 0.1, moved: 0.05 };
const ROUNDS = 3;

type Box = [x0: number, y0: number, x1: number, y1: number];
const boxOf = (a: Point, b: Point): Box => [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
const boxesOf = (pts: Point[]): Box[] => pts.slice(1).map((b, i) => boxOf(pts[i]!, b));
const near = ([x0, y0, x1, y1]: Box, r: Rect, by: number) => x1 > r.x - by && x0 < r.x + r.width + by && y1 > r.y - by && y0 < r.y + r.height + by;
const span = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const lengthOf = (pts: Point[]) => pts.slice(1).reduce((s, p, i) => s + span(pts[i]!, p), 0);
const upright = (a: Point, b: Point) => a.x === b.x;
const orthogonal = (pts: Point[]) => pts.every((p, i) => !i || p.x === pts[i - 1]!.x || p.y === pts[i - 1]!.y);
const way = (a: Point, b: Point) => (upright(a, b) ? Math.sign(b.y - a.y) : Math.sign(b.x - a.x));

function stepsIn(pts: Point[]): number {
  let n = 0;
  for (let i = 1; i < pts.length - 2; i++) if (span(pts[i]!, pts[i + 1]!) < STEP) n++;
  return n;
}

/** Without repeated points, and those in the middle of a straight stretch. Coordinates stay exactly as they are. */
function tidy(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const z = out[out.length - 1];
    if (z && z.x === p.x && z.y === p.y) continue;
    const y = out[out.length - 2];
    if (z && y && ((y.x === z.x && z.x === p.x) || (y.y === z.y && z.y === p.y))) out.pop();
    out.push(p);
  }
  return out;
}

/** How often a path crosses the lines, and how far it runs along them. */
function against(path: Box[], lines: Box[]): { crossings: number; along: number } {
  let crossings = 0;
  let along = 0;
  for (const [ax0, ay0, ax1, ay1] of path) {
    const up = ax0 === ax1;
    for (const [bx0, by0, bx1, by1] of lines) {
      if (up !== (bx0 === bx1)) {
        if (up ? bx0 < ax0 && ax0 < bx1 && ay0 < by0 && by0 < ay1 : ax0 < bx0 && bx0 < ax1 && by0 < ay0 && ay0 < by1) crossings++;
      } else if (up ? Math.abs(ax0 - bx0) < APART : Math.abs(ay0 - by0) < APART) along += Math.max(0, up ? Math.min(ay1, by1) - Math.max(ay0, by0) : Math.min(ax1, bx1) - Math.max(ax0, bx0));
    }
  }
  return { crossings, along };
}

/** What a stretch at one x (or y) can meet, whatever its length. Each is gathered when first asked for: most paths are left before the last. */
interface Beside {
  titles(): Rect[];
  obstacles(): Rect[];
  labels(): Rect[];
  /** The other lines that cross it, or run beside it closer than `APART`. */
  lines(): Box[];
  /** Those of them that don't meet this line at a port. */
  strangers(): Box[];
  /** It would run along the border of a frame around it. */
  onBorder(): boolean;
}

/** Works something out the first time it is asked for. */
function once<T extends object | boolean>(make: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= make());
}

/**
 * Looks up what is beside a stretch. A line is tried along thousands of paths,
 * at only a few hundred different places: what is there is gathered once per
 * place, so a path is not compared with the whole page.
 */
function lookBeside(all: { titles: Rect[]; obstacles: Rect[]; labels: Rect[]; lines: Box[]; strangers: Box[]; frames: Rect[] }): (stretch: Box) => Beside {
  const known = { upright: new Map<number, Beside>(), level: new Map<number, Beside>() };
  return ([x0, y0, x1]) => {
    const up = x0 === x1;
    const at = up ? x0 : y0;
    const places = up ? known.upright : known.level;
    const had = places.get(at);
    if (had) return had;
    const rects = (rs: Rect[], by: number) => rs.filter((r) => (up ? at > r.x - by && at < r.x + r.width + by : at > r.y - by && at < r.y + r.height + by));
    const meeting = (ls: Box[]) => ls.filter(([ax, ay, bx, by]) => (up !== (ax === bx) ? (up ? ax < at && at < bx : ay < at && at < by) : Math.abs(at - (up ? ax : ay)) < APART));
    const found: Beside = {
      titles: once(() => rects(all.titles, 0)),
      obstacles: once(() => rects(all.obstacles, CLEAR)),
      labels: once(() => rects(all.labels, 2)),
      lines: once(() => meeting(all.lines)),
      strangers: once(() => meeting(all.strangers)),
      onBorder: once(() => all.frames.some((f) => (up ? Math.min(Math.abs(at - f.x), Math.abs(at - f.x - f.width)) : Math.min(Math.abs(at - f.y), Math.abs(at - f.y - f.height))) < CLEAR)),
    };
    places.set(at, found);
    return found;
  };
}

/** `against`, each stretch with only the lines beside it. */
function againstBeside(path: Box[], beside: Beside[], which: 'lines' | 'strangers'): { crossings: number; along: number } {
  const sum = { crossings: 0, along: 0 };
  path.forEach((s, k) => {
    const one = against([s], beside[k]![which]());
    sum.crossings += one.crossings;
    sum.along += one.along;
  });
  return sum;
}

/** Other paths between a line's ends that leave and arrive the same way. An end that may slide goes along its side with the stretch it is on. */
function* paths(p: Point[], slides: { source: boolean; target: boolean }): Generator<Point[]> {
  const a = p[0]!;
  const b = p[p.length - 1]!;
  const out = upright(a, p[1]!);
  const into = upright(p[p.length - 2]!, b);
  if (out !== into) yield out ? [a, { x: a.x, y: b.y }, b] : [a, { x: b.x, y: a.y }, b];
  else {
    const turn = (at: number) => (out ? [a, { x: a.x, y: at }, { x: b.x, y: at }, b] : [a, { x: at, y: a.y }, { x: at, y: b.y }, b]);
    const [from, to] = out ? [a.y, b.y] : [a.x, b.x];
    // Where the line turns now comes first: it moves no more than it has to.
    for (const q of p) yield turn(out ? q.y : q.x);
    for (let at = Math.min(from, to) - REACH; at <= Math.max(from, to) + REACH; at += GRID) yield turn(at);
  }
  // Its own path, with a stretch moved in line with the one before or after it.
  for (let i = 1; i + 2 < p.length; i++) {
    const [b0, c0] = [p[i]!, p[i + 1]!];
    const axis = b0.y === c0.y ? 'x' : 'y';
    if (i + 2 < p.length - 1 || slides.target) yield p.map((r, k) => (k === i + 1 || k === i + 2 ? { ...r, [axis]: b0[axis] } : r));
    if (i > 1 || slides.source) yield p.map((r, k) => (k === i - 1 || k === i ? { ...r, [axis]: c0[axis] } : r));
  }
}

/** Between places tried for a label, and between a label and its line's ends. */
const LABEL = { every: 8, end: 12 };

/**
 * A place on the path for a label, as near as possible to where it was, with
 * the line seen on both sides of it where a stretch is long enough. None when
 * it would cover something.
 */
function labelOn(path: Point[], was: Rect, labels: Rect[], shapes: Rect[], lines: Box[]): Rect | undefined {
  let best: Rect | undefined;
  let least = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1]!, path[i]!];
    const length = span(a, b);
    const half = (upright(a, b) ? was.height : was.width) / 2;
    // On a stretch shorter than the label the line would disappear under it.
    const short = length < 2 * (half + LABEL.end);
    const from = short ? length / 2 : half + LABEL.end;
    for (let at = from; at <= length - from + 0.01; at += LABEL.every) {
      const x = Math.round(a.x + Math.sign(b.x - a.x) * at - was.width / 2);
      const y = Math.round(a.y + Math.sign(b.y - a.y) * at - was.height / 2);
      const far = Math.abs(x - was.x) + Math.abs(y - was.y) + (short ? 400 : 0);
      if (far >= least) continue;
      const box: Box = [x, y, x + was.width, y + was.height];
      if (labels.some((o) => near(box, o, 3)) || shapes.some((o) => near(box, o, 3)) || lines.some(([x0, y0, x1, y1]) => x1 > box[0] && x0 < box[2] && y1 > box[1] && y0 < box[3])) continue;
      least = far;
      best = { x, y, width: was.width, height: was.height };
    }
  }
  return best;
}

/** Whether the line runs through the middle of its label, give or take a pixel. */
function isOn(l: Rect, path: Point[]): boolean {
  const c = { x: l.x + l.width / 2, y: l.y + l.height / 2 };
  return boxesOf(path).some(([x0, y0, x1, y1]) => c.x >= x0 - 1.5 && c.x <= x1 + 1.5 && c.y >= y0 - 1.5 && c.y <= y1 + 1.5);
}

/**
 * The view with every label on its line (ADR-0047): one beside it moves to the
 * nearest place on it where it covers nothing, and stays when there is none.
 */
export function labelsOnLines(view: View): View {
  if (view.sequence || view.nodes.some((n) => n.lane)) return view;
  const shapes = view.nodes.filter((n) => n.role !== 'frame');
  const segs = view.edges.map((e) => boxesOf(e.points));
  const edges = [...view.edges];
  let changed = false;
  edges.forEach((e, i) => {
    if (!e.labelBox || e.source === e.target || !orthogonal(e.points) || isOn(e.labelBox, e.points)) return;
    const labelBox = labelOn(
      e.points,
      e.labelBox,
      edges.flatMap((o, k) => (k !== i && o.labelBox ? [o.labelBox] : [])),
      shapes,
      segs.flatMap((s, k) => (k === i ? [] : s)),
    );
    if (!labelBox) return;
    edges[i] = { ...e, labelBox };
    changed = true;
  });
  return changed ? { ...view, edges } : view;
}

/** Where a frame's name is drawn, with its button to open the level (not on the level itself). A name too long for one line takes two. */
export function titleOf(n: ViewNode, open = n.drillable): Rect {
  const text = textWidth(n.label) * 1.05 + (open ? 30 : 0) + 8;
  const room = n.width - 16;
  return { x: n.x + 8, y: n.y + 5, width: Math.min(text, room), height: text > room || n.label.includes('\n') ? 38 : 22 };
}

const hits = (path: Box[], r: Rect) => path.some((s) => near(s, r, 0));

/** How far past a name a line may go, and how finely places are tried. */
const PAST = { far: 480, every: 6, clear: 4 };

/** A path mirrored over the diagonal: a stretch across becomes one down, so one way of looking does for both. */
const turned = (pts: Point[]) => pts.map((p) => ({ x: p.y, y: p.x }));

/** Ways past a name for a path whose stretch from point `k` runs down (or up) through it: beside the name, all along or only for a part. */
function* beside(p: Point[], k: number, title: Rect): Generator<Point[]> {
  const [a, b] = [p[k]!, p[k + 1]!];
  const down = Math.sign(b.y - a.y);
  const [enter, leave] = down > 0 ? [title.y - PAST.clear, title.y + title.height + PAST.clear] : [title.y + title.height + PAST.clear, title.y - PAST.clear];
  /** Places to turn, from the name outwards. */
  const places = (from: number, to: number, step: number) => {
    const out: number[] = [];
    for (let at = from; (to - at) * step >= 0 && out.length < 12; at += step) out.push(at);
    return out;
  };
  const before = places(enter, a.y, -8 * down);
  const after = places(leave, b.y, 8 * down);
  const [head, tail] = [p.slice(0, k), p.slice(k + 2)];
  const right = title.x + title.width + PAST.clear;
  const left = title.x - PAST.clear;
  for (let by = 0; by <= PAST.far; by += PAST.every)
    for (const x of [right + by, left - by]) {
      const [a1, b1] = [{ x, y: a.y }, { x, y: b.y }];
      yield [...head, a1, b1, ...tail];
      for (const y of after) yield [...head, a1, { x, y }, { x: b.x, y }, b, ...tail];
      for (const y of before) yield [...head, a, { x: a.x, y }, { x, y }, b1, ...tail];
      for (const y of before) for (const z of after) yield [...head, a, { x: a.x, y }, { x, y }, { x, y: z }, { x: b.x, y: z }, b, ...tail];
    }
}

/**
 * The view with simpler lines, none through a frame's name where there is a way past it. Boxes, lines shaped by hand and lines from a box
 * to itself stay as they are. An end slides less than `STEP` along its side,
 * never one on a port, a fixed point, or a shape in `round`, whose outline only
 * meets its box mid-side.
 */
export function simplerLines(view: View, round: ReadonlySet<string> = new Set()): View {
  return clearTitles(redraw(portsBesideNames(view), round, 'corners'), round);
}

/**
 * The view with its lines led past the frames' names (ADR-0050), and the ports
 * over a name moved beside it. A line that finds no way past, without touching
 * something else, stays.
 */
export function clearTitles(view: View, round: ReadonlySet<string> = new Set()): View {
  return redraw(portsBesideNames(view), round, 'titles');
}

const portsBesideNames = (view: View) => portsPastNames(view, (n) => titleOf(n, n.drillable && n.id !== view.id));

function redraw(view: View, round: ReadonlySet<string>, what: 'corners' | 'titles'): View {
  if (view.sequence || view.nodes.some((n) => n.lane)) return view;
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const around = (id: string): ViewNode[] => {
    const out: ViewNode[] = [];
    for (let n = byId.get(byId.get(id)?.parent ?? ''); n; n = byId.get(n.parent ?? '')) out.push(n);
    return out;
  };
  const titles = view.nodes.filter((n) => n.role === 'frame' && n.label).map((n) => titleOf(n, n.drillable && n.id !== view.id));
  if (what === 'titles' && !titles.length) return view;
  const shapes: Rect[] = [...view.nodes.filter((n) => n.role !== 'frame'), ...titles];
  const edges = [...view.edges];
  const segs = edges.map((e) => boxesOf(e.points));

  const simplify = (i: number): ViewEdge | undefined => {
    const e = edges[i]!;
    const p = e.points;
    if (p.length < (what === 'corners' ? 4 : 2) || e.bends?.length || e.source === e.target || !orthogonal(p)) return undefined;
    const through = titles.filter((t) => hits(segs[i]!, t));
    if (what === 'titles' && !through.length) return undefined;
    const outer = around(e.source);
    const outside = new Set([...outer, ...around(e.target)]);
    const ends = [byId.get(e.source), byId.get(e.target)].filter((n): n is ViewNode => !!n && !outside.has(n));
    const obstacles = view.nodes.filter((n) => !outside.has(n) && !ends.includes(n));
    // It stays in the frame both its ends are in, clear of its title; on the page, inside what the page covers.
    const home = outer.find((n) => around(e.target).includes(n));
    const [x0, y0, x1, y1] = home
      ? [home.x + CLEAR, home.y + 30, home.x + home.width - CLEAR, home.y + home.height - CLEAR]
      : [view.x ?? 0, view.y ?? 0, (view.x ?? 0) + view.width, (view.y ?? 0) + view.height];
    const lines = segs.flatMap((s, k) => (k === i ? [] : s));
    const labels = edges.flatMap((o, k) => (k !== i && o.labelBox ? [o.labelBox] : []));
    const last = p.length - 1;
    // An end on a port or a fixed point stays there, whatever the line is led past; so does one on a round outline.
    const fixed = {
      source: !!e.sourcePort || !!e.sourceAnchor || round.has(e.source),
      target: !!e.targetPort || !!e.targetAnchor || round.has(e.target),
    };
    // Where an end may slide to: on its side, clear of the corners and of other lines' ends there.
    const slides = {
      source: !fixed.source && !outside.has(byId.get(e.source)!),
      target: !fixed.target && !outside.has(byId.get(e.target)!),
    };
    const slid = (to: Point, from: Point, end: 'source' | 'target') => {
      const by = span(to, from);
      if (!by) return true;
      if (fixed[end]) return false;
      const id = e[end];
      const n = byId.get(id)!;
      const along = to.x === from.x ? to.y - n.y : to.x - n.x;
      const side = to.x === from.x ? n.height : n.width;
      return (what === 'titles' || by < STEP) && along >= CLEAR && along <= side - CLEAR && !edges.some((o, k) => k !== i && [o.points[0], o.points[o.points.length - 1]].some((r) => r && span(r, to) < APART));
    };
    const steps = stepsIn(p);
    // ELK's own first or last stretch may be shorter: then no shorter than that.
    const endings = [span(p[0]!, p[1]!), span(p[last - 1]!, p[last]!)].map((n) => (what === 'titles' ? Math.min(END, n) : END));
    const now = against(segs[i]!, lines);
    // Lines that meet this one at a port run beside it from there. Leaving them must not pay for a stretch over an unrelated line.
    const meets = (o: ViewEdge) => [o.points[0], o.points[o.points.length - 1]].some((r) => r && (span(r, p[0]!) === 0 || span(r, p[last]!) === 0));
    const strangers = segs.flatMap((s, k) => (k === i || meets(edges[k]!) ? [] : s));
    const overOthers = against(segs[i]!, strangers).along;
    const cost = (q: Point[], crossings: number) => (q.length - 2) * COST.corner + stepsIn(q) * COST.step + crossings * COST.crossing + lengthOf(q) * COST.length;
    const besideOf = lookBeside({ titles, obstacles, labels, lines, strangers, frames: [...outside] });
    // Past a name the line may take more corners, or cross one line more; past all it runs through is best, past some is better than none.
    let left = through.length;
    let least = what === 'titles' ? Infinity : cost(p, now.crossings) - 1;
    let best: ViewEdge | undefined;
    const candidates = what === 'titles' ? pastTitles(p, through) : paths(p, slides);
    for (const candidate of candidates) {
      const q = tidy(candidate);
      if (what === 'corners' && (q.length > p.length || (q.length === p.length && stepsIn(q) >= steps))) continue;
      const turn = q[1]!;
      const moved = q.length > 2 ? Math.min(...p.slice(1, -1).map((r) => Math.min(Math.abs(r.x - turn.x), Math.abs(r.y - turn.y)))) * COST.moved : 0;
      // What it costs without crossing anything: cheap to know, and often enough to leave it.
      if (cost(q, 0) + moved >= least && left <= (best ? 1 : 0)) continue;
      const z = q.length - 1;
      if (way(q[0]!, q[1]!) !== way(p[0]!, p[1]!) || upright(q[0]!, q[1]!) !== upright(p[0]!, p[1]!)) continue;
      if (way(q[z - 1]!, q[z]!) !== way(p[last - 1]!, p[last]!) || upright(q[z - 1]!, q[z]!) !== upright(p[last - 1]!, p[last]!)) continue;
      if (!slid(q[0]!, p[0]!, 'source') || !slid(q[z]!, p[last]!, 'target')) continue;
      if (span(q[0]!, q[1]!) < endings[0]! || span(q[z - 1]!, q[z]!) < endings[1]!) continue;
      if (q.slice(1, -1).some((r) => r.x < x0 || r.x > x1 || r.y < y0 || r.y > y1)) continue;
      const path = boxesOf(q);
      const beside = path.map(besideOf);
      const still = new Set(path.flatMap((s, k) => beside[k]!.titles().filter((t) => near(s, t, 0)))).size;
      if (what === 'titles' ? still >= through.length || still > left : still > through.length) continue;
      if (beside.some((b) => b.onBorder())) continue;
      if (path.some((s, k) => beside[k]!.obstacles().some((o) => near(s, o, CLEAR)) || beside[k]!.labels().some((o) => near(s, o, 2)) || (k > 0 && k < path.length - 1 && ends.some((o) => near(s, o, CLEAR))))) continue;
      const then = againstBeside(path, beside, 'lines');
      if (then.crossings > now.crossings + (what === 'titles' ? 1 : 0) || then.along > now.along + 1 || againstBeside(path, beside, 'strangers').along > overOthers + 1) continue;
      const total = cost(q, then.crossings) + moved;
      if (total >= least && still === left) continue;
      const labelBox = e.labelBox && labelOn(q, e.labelBox, labels, shapes, lines);
      if (e.labelBox && !labelBox) continue;
      least = total;
      left = still;
      best = { ...e, points: q, ...(labelBox ? { labelBox } : {}) };
    }
    return best;
  };

  let changed = false;
  // A line that gave way may let another through: a few rounds, until nothing changes.
  for (let round = 0; round < ROUNDS; round++) {
    let more = false;
    for (let i = 0; i < edges.length; i++) {
      const e = simplify(i);
      if (!e) continue;
      edges[i] = e;
      segs[i] = boxesOf(e.points);
      more = changed = true;
    }
    if (!more) break;
  }
  if (what === 'titles') return changed ? { ...view, edges } : view;
  return labelsOnLines(changed ? { ...view, edges } : view);
}

function* pastTitles(p: Point[], titles: Rect[]): Generator<Point[]> {
  for (const t of titles)
    for (let k = 0; k + 1 < p.length; k++) {
      if (!hits(boxesOf([p[k]!, p[k + 1]!]), t)) continue;
      if (upright(p[k]!, p[k + 1]!)) yield* beside(p, k, t);
      else for (const q of beside(turned(p), k, { x: t.y, y: t.x, width: t.height, height: t.width })) yield turned(q);
    }
}
