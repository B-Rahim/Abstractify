/**
 * The line of a connection from a node to itself: a small loop over one of
 * its corners, as Mermaid and D2 draw it. Not the router's work (route.ts):
 * the shortest way from a node to itself has no length. An end the user fixed
 * to a point stays there, and the loop goes around the node to the other one.
 */
import type { Point, Rect, Side } from './route.js';

/** How far a loop stands off its node: inside a frame's padding (22). */
const OUT = 16;
/** How far from the corner a loop starts, on a node whose outline is its box. */
const INSET = 20;

export type LoopEnd = Point & { side: Side };

const NORMAL: Record<Side, Point> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };
/** Tried in this order: the first corner with room gets the loop. */
const CORNERS: [Side, Side][] = [['right', 'top'], ['right', 'bottom'], ['left', 'top'], ['left', 'bottom']];
const sideways = (s: Side) => s === 'left' || s === 'right';

export interface LoopRequest {
  node: Rect;
  source?: LoopEnd | undefined;
  target?: LoopEnd | undefined;
  /** The outline only touches its box in the middle of the sides (a circle, a diamond…): loops start there. */
  round: boolean;
  /** What a loop should keep off: other nodes, and the loops already drawn. */
  taken: Rect[];
}

export function selfLoop(r: LoopRequest): Point[] {
  const { node: n, source, target } = r;
  if (source && target) return around(n, source, target);
  const near = (side: Side, corner: Side): LoopEnd => {
    const len = sideways(side) ? n.height : n.width;
    const inset = r.round ? len / 2 : Math.min(INSET, len / 3);
    const along = Math.round(corner === 'right' || corner === 'bottom' ? len - inset : inset);
    if (sideways(side)) return { side, x: side === 'left' ? n.x : n.x + n.width, y: n.y + along };
    return { side, x: n.x + along, y: side === 'top' ? n.y : n.y + n.height };
  };
  const fixed = source ?? target;
  const options = CORNERS.filter((c) => !fixed || c.includes(fixed.side)).map(([a, b]) => {
    if (!fixed) return around(n, near(a, b), near(b, a));
    const other = fixed.side === a ? near(b, a) : near(a, b);
    return source ? around(n, source, other) : around(n, other, target!);
  });
  return options.find((pts) => !r.taken.some((t) => touches(boundsOf(pts), t))) ?? options[0]!;
}

/** From one point of the border to another, outside the node, the short way round. */
function around(n: Rect, a: LoopEnd, b: LoopEnd): Point[] {
  const out = (p: LoopEnd): Point => ({ x: p.x + NORMAL[p.side].x * OUT, y: p.y + NORMAL[p.side].y * OUT });
  const [a1, b1] = [out(a), out(b)];
  const ends = (mid: Point[]) => [{ x: a.x, y: a.y }, a1, ...mid, b1, { x: b.x, y: b.y }];
  if (a.side === b.side) {
    // Out and back on one side. Both ends on one point would leave no loop to see: they part a little.
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) >= 1) return ends([]);
    const d = sideways(a.side) ? { x: 0, y: 8 } : { x: 8, y: 0 };
    const at = (p: Point, k: number) => ({ x: p.x + d.x * k, y: p.y + d.y * k });
    return [at(a, -1), at(a1, -1), at(a1, 1), at(a, 1)];
  }
  if (sideways(a.side) !== sideways(b.side)) return ends([sideways(a.side) ? { x: a1.x, y: b1.y } : { x: b1.x, y: a1.y }]);
  // Opposite sides: past the nearer of the two sides between them.
  if (sideways(a.side)) {
    const y = a.y + b.y - 2 * n.y <= n.height ? n.y - OUT : n.y + n.height + OUT;
    return ends([{ x: a1.x, y }, { x: b1.x, y }]);
  }
  const x = a.x + b.x - 2 * n.x < n.width ? n.x - OUT : n.x + n.width + OUT;
  return ends([{ x, y: a1.y }, { x, y: b1.y }]);
}

/** A loop's label stands beside its longest outer line, away from the node, so it hides neither. */
export function loopLabel(node: Rect, pts: Point[], size: { width: number; height: number }): Rect {
  let best = 1;
  const len = (i: number) => Math.abs(pts[i]!.x - pts[i - 1]!.x) + Math.abs(pts[i]!.y - pts[i - 1]!.y);
  const flat = (i: number) => pts[i]!.y === pts[i - 1]!.y && (pts[i]!.y < node.y || pts[i]!.y > node.y + node.height);
  // A line above or below the node first: a label reads along it.
  for (let i = 2; i < pts.length; i++) if (Number(flat(i)) > Number(flat(best)) || (flat(i) === flat(best) && len(i) > len(best))) best = i;
  const [a, b] = [pts[best - 1]!, pts[best]!];
  const { width, height } = size;
  if (flat(best)) {
    const x = Math.max(a.x, b.x) > node.x + node.width ? Math.max(a.x, b.x) - width : Math.min(a.x, b.x) < node.x ? Math.min(a.x, b.x) : (a.x + b.x - width) / 2;
    return { x: Math.round(x), y: Math.round(a.y < node.y ? a.y - height - 1 : a.y + 1), width, height };
  }
  const y = Math.round((a.y + b.y - height) / 2);
  return { x: Math.round(a.x > node.x ? a.x + 4 : a.x - width - 4), y, width, height };
}

export function boundsOf(pts: Point[]): Rect {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

const touches = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
