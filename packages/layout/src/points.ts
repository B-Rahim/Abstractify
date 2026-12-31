import type { Anchor } from './types.js';

/**
 * draw.io's fixed connection points, only where the drawn outline lies on its
 * box (an anchor is a point of the box's border, so a point elsewhere would
 * float off the shape): three per straight side, the side middles where a
 * round or pointed outline touches its box, none on a slanted or wavy side.
 */
export function connectionPoints(shape: string): Anchor[] {
  const three = [0.25, 0.5, 0.75];
  const per: Partial<Record<Anchor['side'], number[]>> =
    ['circle', 'oval', 'diamond', 'hexagon', 'or', 'sum', 'sort', 'cross', 'initial', 'final', 'destroy', 'actor'].includes(shape) ? { top: [0.5], right: [0.5], bottom: [0.5], left: [0.5] }
    : shape === 'parallelogram' ? { top: three, bottom: three }
    : shape === 'manual-input' ? { right: three, bottom: three, left: [0.5, 0.75] }
    : shape === 'loop-limit' ? { top: [0.5], right: [0.5, 0.75], bottom: three, left: [0.5, 0.75] }
    : shape === 'off-page' ? { top: three, right: [0.25, 0.5], bottom: [0.5], left: [0.25, 0.5] }
    : shape === 'delay' ? { top: [0.25, 0.5], right: [0.5], bottom: [0.25, 0.5], left: three }
    : shape === 'display' || shape === 'tape' ? { top: [0.5], bottom: [0.5], left: [0.5], ...(shape === 'display' ? { right: [0.5] } : {}) }
    : ['arrow-left', 'arrow-right', 'double-arrow'].includes(shape) ? { left: [0.5], right: [0.5] }
    : ['arrow-up', 'arrow-down', 'double-arrow-v'].includes(shape) ? { top: [0.5], bottom: [0.5] }
    : shape === 'collate' ? { top: three, bottom: three }
    : shape === 'corner' ? { top: three, left: three }
    : shape === 'tee' ? { top: three, bottom: [0.5] }
    : shape === 'switch' ? {}
    : shape === 'document' ? { top: three, left: three, right: three }
    : shape === 'cloud' ? {}
    : { top: three, right: three, bottom: three, left: three };
  return (['top', 'right', 'bottom', 'left'] as const).flatMap((side) => (per[side] ?? []).map((at) => ({ side, at })));
}
