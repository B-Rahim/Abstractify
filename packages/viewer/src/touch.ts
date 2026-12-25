/**
 * Lines end on a shape's box; where the outline lies inside its box (the
 * slanted sides of a diamond, the curve of an oval) a line that does not end
 * at a corner of the shape would stop short of it. It is drawn on to the
 * outline, straight ahead (draw.io's perimeter points). Drawing only: what is
 * stored, and dragged, stays on the box.
 */
type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

/** How far in the outline is at a place along a side, `t` from -1 to 1 around its middle, as a fraction of half the box. */
const INSET: Record<string, (t: number) => number> = {
  diamond: (t) => Math.abs(t),
  oval: (t) => 1 - Math.sqrt(Math.max(0, 1 - t * t)),
};
INSET.circle = INSET.oval!;

/** The point on the outline a line reaches at `end`, coming from `from`. */
export function touching(end: Point, from: Point, shape: string, box: Box): Point {
  const inset = INSET[shape];
  if (!inset || !box.width || !box.height) return end;
  const down = end.x === from.x;
  if (down === (end.y === from.y)) return end; // a slanted line, or none
  const [along, across, size, wide] = down ? (['y', 'x', 'height', 'width'] as const) : (['x', 'y', 'width', 'height'] as const);
  const near = Math.abs(end[along] - box[along]) <= 2;
  const far = Math.abs(end[along] - box[along] - box[size]) <= 2;
  if (!near && !far) return end;
  const t = ((end[across] - box[across]) / box[wide]) * 2 - 1;
  if (Math.abs(t) >= 1) return end;
  const by = inset(t) * (box[size] / 2);
  return { ...end, [along]: near ? box[along] + by : box[along] + box[size] - by };
}

/** A line with both ends on the outlines of its shapes. */
export function touchShapes(points: Point[], source: { shape: string; box: Box } | undefined, target: { shape: string; box: Box } | undefined): Point[] {
  if (points.length < 2) return points;
  const out = [...points];
  const last = out.length - 1;
  if (source) out[0] = touching(points[0]!, points[1]!, source.shape, source.box);
  if (target) out[last] = touching(points[last]!, points[last - 1]!, target.shape, target.box);
  return out;
}
