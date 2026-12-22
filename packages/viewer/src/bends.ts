/**
 * Shaping a route by hand (draw.io, ADR-0024): a segment of an orthogonal
 * route slides sideways, its two corners going with it. Pure geometry; the
 * canvas draws the result while dragging and stores it on release.
 */

export interface Pt {
  x: number;
  y: number;
}

/** A segment's handle: its index (points[k] to points[k+1]), its middle, and whether it runs vertically. */
export interface SegmentHandle {
  k: number;
  at: Pt;
  vertical: boolean;
}

/** Shorter segments get no handle: there is no room to grab one. */
const MIN_LENGTH = 16;

/** Handles at the middle of each segment long enough to grab. */
export function segmentHandles(points: readonly Pt[]): SegmentHandle[] {
  const out: SegmentHandle[] = [];
  for (let k = 0; k < points.length - 1; k++) {
    const a = points[k]!;
    const b = points[k + 1]!;
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < MIN_LENGTH) continue;
    out.push({ k, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, vertical: a.x === b.x });
  }
  return out;
}

/**
 * The route with segment k moved sideways by `by` (along x for a vertical
 * segment, along y for a horizontal one). An inner segment takes its corners
 * along. A segment that touches an end keeps that end where it is: a short jog
 * (`stub` long, or half the segment) is put in next to it, as draw.io does.
 */
export function slideSegment(points: readonly Pt[], k: number, by: number, stub = 20): Pt[] {
  const a = points[k];
  const b = points[k + 1];
  if (!a || !b || !by) return points.map((p) => ({ ...p }));
  const vertical = a.x === b.x;
  const shift = (p: Pt): Pt => (vertical ? { x: p.x + by, y: p.y } : { x: p.x, y: p.y + by });
  const len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const s = Math.min(stub, len / 2);
  // A point `s` from p along the segment, towards q.
  const toward = (p: Pt, q: Pt): Pt => (vertical ? { x: p.x, y: p.y + Math.sign(q.y - p.y) * s } : { x: p.x + Math.sign(q.x - p.x) * s, y: p.y });
  const first = k === 0;
  const last = k + 1 === points.length - 1;
  const before = points.slice(0, k).map((p) => ({ ...p }));
  const after = points.slice(k + 2).map((p) => ({ ...p }));
  const mid: Pt[] = [];
  if (first) {
    const j = toward(a, b);
    mid.push({ ...a }, j, shift(j));
  } else mid.push(shift(a));
  if (last) {
    const j = toward(b, a);
    mid.push(shift(j), j, { ...b });
  } else mid.push(shift(b));
  return tidy([...before, ...mid, ...after]);
}

/**
 * Where segment k goes when dragged to `to`: in line with another part of the
 * route, or with an end, if one is within `reach`, so the route can be made
 * straight again. Undefined when none is.
 */
export function snapSegment(points: readonly Pt[], k: number, to: number, reach: number): number | undefined {
  const axis = points[k]!.x === points[k + 1]!.x ? 'x' : 'y';
  let best: number | undefined;
  points.forEach((p, i) => {
    // Its own corners go with it, but an end of the route stays.
    if ((i === k || i === k + 1) && i !== 0 && i !== points.length - 1) return;
    const d = Math.abs(p[axis] - to);
    if (d <= reach && (best === undefined || d < Math.abs(best - to))) best = p[axis];
  });
  return best;
}

/** Drops repeated and collinear points, as the router does. */
function tidy(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const q = { x: Math.round(p.x), y: Math.round(p.y) };
    const a = out[out.length - 1];
    if (a && a.x === q.x && a.y === q.y) continue;
    const b = out[out.length - 2];
    if (a && b && ((b.x === a.x && a.x === q.x) || (b.y === a.y && a.y === q.y))) out.pop();
    out.push(q);
  }
  return out;
}
