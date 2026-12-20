/**
 * Snapping while shapes are dragged (draw.io, Figma): smart guides to other
 * shapes' edges and centres, then the grid. Pure: the canvas passes the moving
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
}

/** The grid the canvas draws and snaps to. */
export const GRID = 22;

const lines = (start: number, size: number) => [start, start + size / 2, start + size];

/**
 * Per axis: the closest line-up of the box's start, middle or end with another
 * box's start, middle or end, if within `reach`; otherwise, with a grid, the
 * box's start on the nearest grid line. Guides show every box lined up after
 * the snap, spanning the moving box and those boxes.
 */
export function snapBox(box: Box, others: readonly Box[], reach: number, grid?: number): Snap {
  const axis = (a: 'x' | 'y') => {
    const pos = a === 'x' ? 'x' : 'y';
    const len = a === 'x' ? 'width' : 'height';
    const mine = lines(box[pos], box[len]);
    let best: number | undefined;
    for (const o of others) {
      for (const theirs of lines(o[pos], o[len])) {
        for (const m of mine) {
          const d = theirs - m;
          if (Math.abs(d) <= reach && (best === undefined || Math.abs(d) < Math.abs(best))) best = d;
        }
      }
    }
    if (best !== undefined) return { d: best, guided: true };
    if (grid) return { d: Math.round(box[pos] / grid) * grid - box[pos], guided: false };
    return { d: 0, guided: false };
  };
  const x = axis('x');
  const y = axis('y');
  const moved = { ...box, x: box.x + x.d, y: box.y + y.d };
  const guides: Guide[] = [];
  const draw = (a: 'x' | 'y') => {
    const pos = a === 'x' ? 'x' : 'y';
    const len = a === 'x' ? 'width' : 'height';
    const cross = a === 'x' ? 'y' : 'x';
    const crossLen = a === 'x' ? 'height' : 'width';
    for (const m of lines(moved[pos], moved[len])) {
      const hits = others.filter((o) => lines(o[pos], o[len]).some((t) => Math.abs(t - m) < 0.5));
      if (!hits.length) continue;
      const all = [moved, ...hits];
      guides.push({ axis: a, at: m, from: Math.min(...all.map((b) => b[cross])), to: Math.max(...all.map((b) => b[cross] + b[crossLen])) });
    }
  };
  if (x.guided) draw('x');
  if (y.guided) draw('y');
  return { dx: x.d, dy: y.d, guides };
}
