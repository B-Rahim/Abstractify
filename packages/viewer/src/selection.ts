/**
 * Where the resize handles of a selected shape go (draw.io): the corners and the
 * middles of the sides of its box, a little outside it, at one size on screen. Sizes are screen pixels.
 */
export const HANDLES = ['top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
export type HandleAt = (typeof HANDLES)[number];

/** A side shorter than this has no room for its handles: they move outside the box. */
const CRAMPED = 30;
/** A box smaller than this both ways keeps only the four side handles. */
const TINY = 14;
/** The selection stands this far off the shape, so its green shows on a green shape too. */
export const GAP = 4;
/** How far outside a cramped box its handles sit. */
const OUTSET = 10;
/** A side handle this near a port would cover it, and a module connects only through its ports. */
const PORT_ROOM = 16;

/**
 * @param w,h the box on screen
 * @param ports the centres of the shape's ports, on screen, from the box's corner
 */
export function handlesOf(w: number, h: number, ports: readonly { x: number; y: number }[] = []): { at: HandleAt; x: number; y: number }[] {
  const out = Math.min(w, h) < CRAMPED ? OUTSET : GAP;
  const tiny = Math.max(w, h) < TINY;
  return HANDLES.filter((at) => !tiny || !at.includes('-'))
    .map((at) => ({
      at,
      x: at.includes('left') ? -out : at.includes('right') ? w + out : w / 2,
      y: at.includes('top') ? -out : at.includes('bottom') ? h + out : h / 2,
    }))
    .filter((p) => p.at.includes('-') || !ports.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < PORT_ROOM));
}

/** Whether the handles sit outside the box: what stands beside the shape makes room for them. */
export const cramped = (w: number, h: number): boolean => Math.min(w, h) < CRAMPED;
