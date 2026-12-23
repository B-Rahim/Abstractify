/**
 * Snapping while shapes are dragged (draw.io, Figma): to where a connection
 * becomes straight, then smart guides to other shapes' edges and centres, then
 * the grid. Pure: the canvas passes the moving
 * box as it would be, the boxes it may line up with, and the zoom-scaled reach.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A guide line to draw, in view coordinates: x = at (vertical) or y = at (horizontal), from..to on the other axis. */
export interface Guide {
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}

export interface Snap {
  /** Add these to the moving box (and to every shape dragged with it). */
  dx: number;
  dy: number;
  guides: Guide[];
  /** Even spacings taken: their gaps. */
  gaps: Gap[];
}

/** The grid the canvas draws and snaps to. */
export const GRID = 22;

const lines = (start: number, size: number) => [start, start + size / 2, start + size];

/** A spacing hint: an even gap between two boxes, drawn from..to along the axis, at a point across it. */
export interface Gap {
  axis: 'x' | 'y';
  from: number;
  to: number;
  at: number;
}

type Axis = { pos: 'x' | 'y'; len: 'width' | 'height'; cross: 'x' | 'y'; crossLen: 'width' | 'height' };
const AXES: Record<'x' | 'y', Axis> = {
  x: { pos: 'x', len: 'width', cross: 'y', crossLen: 'height' },
  y: { pos: 'y', len: 'height', cross: 'x', crossLen: 'width' },
};
const end = (b: Box, k: Axis) => b[k.pos] + b[k.len];
const overlaps = (a: Box, b: Box, k: Axis) => a[k.cross] < b[k.cross] + b[k.crossLen] && b[k.cross] < a[k.cross] + a[k.crossLen];

/**
 * Where the box would sit at an even spacing along one axis, among the boxes
 * level with it (draw.io and Figma's spacing hints): halfway between its
 * neighbours, or the gap its neighbour already has to the next one. Each with
 * the gaps to show.
 */
function spacings(box: Box, others: readonly Box[], k: Axis): { at: number; gaps: (b: Box) => [Box, Box][] }[] {
  const row = others.filter((o) => overlaps(o, box, k));
  const before = (b: Box) => row.filter((o) => end(o, k) <= b[k.pos] + 1 && o !== b).sort((p, q) => end(q, k) - end(p, k))[0];
  const after = (b: Box) => row.filter((o) => o[k.pos] >= end(b, k) - 1 && o !== b).sort((p, q) => p[k.pos] - q[k.pos])[0];
  const l = before(box);
  const r = after(box);
  const out: { at: number; gaps: (b: Box) => [Box, Box][] }[] = [];
  if (l && r) out.push({ at: (end(l, k) + r[k.pos] - box[k.len]) / 2, gaps: (b) => [[l, b], [b, r]] });
  const l2 = l && before(l);
  if (l && l2) out.push({ at: end(l, k) + (l[k.pos] - end(l2, k)), gaps: (b) => [[l2, l], [l, b]] });
  const r2 = r && after(r);
  if (r && r2) out.push({ at: r[k.pos] - (r2[k.pos] - end(r, k)) - box[k.len], gaps: (b) => [[b, r], [r, r2]] });
  return out;
}

interface Point {
  x: number;
  y: number;
}

/** A connection of the moving box that is one straight line once its two ends agree on `axis`. */
export interface Link {
  axis: 'x' | 'y';
  /** Its end on the moving box. */
  mine: Point;
  /** Its end on a box that stays. */
  theirs: Point;
  /** The way it leaves the moving box, on the other axis: it can only be straight while the other end lies that way. */
  dir: number;
}

/**
 * The connections between the nodes that move and those that stay which can
 * become straight: their ends are on facing sides. A move keeps the ends where
 * they are on their nodes, so this holds for the whole drag. A route shaped by
 * hand stays as it is, so the end can also be in line with any part of it that
 * runs the same way.
 */
export function linksOf(edges: readonly { source: string; target: string; points: Point[]; bends?: Point[] }[], moving: ReadonlySet<string>): Link[] {
  return edges.flatMap((e): Link[] => {
    if (moving.has(e.source) === moving.has(e.target) || e.points.length < 2) return [];
    const pts = moving.has(e.source) ? e.points : [...e.points].reverse();
    const [mine, next] = [pts[0]!, pts[1]!];
    const axis = mine.x === next.x ? 'x' : 'y';
    const { cross } = AXES[axis];
    const dir = Math.sign(next[cross] - mine[cross]);
    if (!dir) return [];
    const out: Link[] = [];
    // Level for now with a part placed by hand: it can be again.
    const mark = e.bends?.find((p) => p[axis] === mine[axis] && (p[cross] - mine[cross]) * dir > 0 && (next[cross] - p[cross]) * dir > 0);
    if (mark) out.push({ axis, mine, theirs: mark, dir });
    // The parts that run on the way the end leaves; for a routed line, only its last: the rest is drawn anew.
    for (let i = e.bends?.length ? 2 : pts.length - 2; i < pts.length - 1; i++) {
      const [from, to] = [pts[i]!, pts[i + 1]!];
      if (from[axis] === to[axis] && Math.sign(to[cross] - from[cross]) === dir) out.push({ axis, mine, theirs: i === pts.length - 2 ? to : from, dir });
    }
    return out;
  });
}

/**
 * Per axis: where the nearest of `links` becomes straight, if within `reach`;
 * otherwise the closest line-up of the box's start, middle or end with another
 * box's start, middle or end, or of an even spacing with the boxes level with
 * it, if within `reach`; otherwise, with a grid, the box's start on the nearest
 * grid line. Guides show every box lined up after the snap, spanning the moving
 * box and those boxes; gaps show an even spacing it took.
 */
export function snapBox(box: Box, others: readonly Box[], reach: number, grid?: number, links: readonly Link[] = []): Snap {
  const axis = (a: 'x' | 'y') => {
    const k = AXES[a];
    let link: Link | undefined;
    for (const l of links) {
      if (l.axis !== a || (l.theirs[k.cross] - l.mine[k.cross]) * l.dir <= 0) continue;
      const d = Math.abs(l.theirs[a] - l.mine[a]);
      if (d <= reach && (!link || d < Math.abs(link.theirs[a] - link.mine[a]))) link = l;
    }
    if (link) return { d: link.theirs[a] - link.mine[a], guided: true, spaced: undefined, link };
    const mine = lines(box[k.pos], box[k.len]);
    let best: number | undefined;
    for (const o of others) {
      for (const theirs of lines(o[k.pos], o[k.len])) {
        for (const m of mine) {
          const d = theirs - m;
          if (Math.abs(d) <= reach && (best === undefined || Math.abs(d) < Math.abs(best))) best = d;
        }
      }
    }
    let spaced: ReturnType<typeof spacings>[number] | undefined;
    for (const sp of spacings(box, others, k)) {
      const d = sp.at - box[k.pos];
      if (Math.abs(d) <= reach && (best === undefined || Math.abs(d) < Math.abs(best))) (best = d), (spaced = sp);
    }
    if (best !== undefined) return { d: best, guided: !spaced, spaced };
    if (grid) return { d: Math.round(box[k.pos] / grid) * grid - box[k.pos], guided: false, spaced };
    return { d: 0, guided: false, spaced };
  };
  const x = axis('x');
  const y = axis('y');
  const moved = { ...box, x: box.x + x.d, y: box.y + y.d };
  const guides: Guide[] = [];
  const gaps: Gap[] = [];
  const draw = (a: 'x' | 'y') => {
    const k = AXES[a];
    for (const m of lines(moved[k.pos], moved[k.len])) {
      const hits = others.filter((o) => lines(o[k.pos], o[k.len]).some((t) => Math.abs(t - m) < 0.5));
      if (!hits.length) continue;
      const all = [moved, ...hits];
      guides.push({ axis: a, at: m, from: Math.min(...all.map((b) => b[k.cross])), to: Math.max(...all.map((b) => b[k.cross] + b[k.crossLen])) });
    }
  };
  const space = (a: 'x' | 'y', sp: ReturnType<typeof spacings>[number]) => {
    const k = AXES[a];
    for (const [p, q] of sp.gaps(moved)) {
      // Across the axis: the middle of the part the two boxes share.
      const lo = Math.max(p[k.cross], q[k.cross]);
      const hi = Math.min(p[k.cross] + p[k.crossLen], q[k.cross] + q[k.crossLen]);
      gaps.push({ axis: a, from: end(p, k), to: q[k.pos], at: (lo + hi) / 2 });
    }
  };
  for (const [a, { link }] of [['x', x], ['y', y]] as const) {
    if (!link) continue;
    const { cross } = AXES[a];
    const from = link.mine[cross] + (a === 'x' ? y.d : x.d);
    guides.push({ axis: a, at: link.theirs[a], from: Math.min(from, link.theirs[cross]), to: Math.max(from, link.theirs[cross]) });
  }
  if (x.guided) draw('x');
  else if (x.spaced && x.d === x.spaced.at - box.x) space('x', x.spaced);
  if (y.guided) draw('y');
  else if (y.spaced && y.d === y.spaced.at - box.y) space('y', y.spaced);
  return { dx: x.d, dy: y.d, guides, gaps };
}

/**
 * Snapping while a box is resized: per axis, the edge that moves (not the one
 * held) goes to another box's start, middle or end within `reach`, otherwise,
 * with a grid, to the nearest grid line. A snap that would make the box
 * smaller than `min` is not taken. Returns the box to use and its guides.
 */
export function snapResize(box: Box, start: Box, others: readonly Box[], reach: number, grid: number | undefined, min: { width: number; height: number }): { box: Box; guides: Guide[] } {
  const out = { ...box };
  const guides: Guide[] = [];
  for (const a of ['x', 'y'] as const) {
    const k = AXES[a];
    const startMoved = Math.abs(box[k.pos] - start[k.pos]) > 0.01;
    const endMoved = Math.abs(end(box, k) - end(start, k)) > 0.01;
    if (startMoved === endMoved) continue;
    const edge = startMoved ? box[k.pos] : end(box, k);
    let best: number | undefined;
    for (const o of others) {
      for (const t of lines(o[k.pos], o[k.len])) if (Math.abs(t - edge) <= reach && (best === undefined || Math.abs(t - edge) < Math.abs(best - edge))) best = t;
    }
    const guided = best !== undefined;
    if (best === undefined && grid) best = Math.round(edge / grid) * grid;
    if (best === undefined) continue;
    const next = startMoved ? { pos: best, len: end(box, k) - best } : { pos: box[k.pos], len: best - box[k.pos] };
    if (next.len < min[k.len]) continue;
    out[k.pos] = next.pos;
    out[k.len] = next.len;
    if (!guided) continue;
    const hits = others.filter((o) => lines(o[k.pos], o[k.len]).some((t) => Math.abs(t - best!) < 0.5));
    const all = [out, ...hits];
    guides.push({ axis: a, at: best, from: Math.min(...all.map((b) => b[k.cross])), to: Math.max(...all.map((b) => b[k.cross] + b[k.crossLen])) });
  }
  return { box: out, guides };
}
