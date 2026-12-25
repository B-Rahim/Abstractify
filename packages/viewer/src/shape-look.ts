/**
 * The colours a shape has until one is picked (ADR-0042): the same for every
 * shape of a kind, so a colour says what something is. Greyed, to sit in the
 * quiet greys around them; none is the green of what is chosen.
 */
export type ShapeTone = 'step' | 'choice' | 'store' | 'queue' | 'actor' | 'paper';

const TONES: Record<ShapeTone, readonly string[]> = {
  step: ['rectangle', 'rounded', 'circle', 'hexagon', 'parallelogram', 'package', 'component', 'box3d', 'step', 'manual-input', 'display', 'delay', 'loop-limit'],
  choice: ['diamond'],
  store: ['cylinder', 'stored-data', 'tape'],
  queue: ['queue'],
  // Who takes part, what is outside, and where a flow starts and ends.
  actor: ['person', 'actor', 'cloud', 'oval'],
  paper: ['document'],
};
const TONE_OF = new Map(Object.entries(TONES).flatMap(([tone, shapes]) => shapes.map((s) => [s, tone as ShapeTone])));

/** The fill and line of a shape by itself; none for symbols, notes and classes, and none as soon as a fill or line is picked. */
export function shapeColors(shape: string, style: Record<string, unknown>): { fill: string; stroke: string } | undefined {
  const tone = style.fill === undefined && style.stroke === undefined ? TONE_OF.get(shape) : undefined;
  return tone && { fill: `var(--tone-${tone})`, stroke: `var(--tone-${tone}-line)` };
}

/** A closed container's own colour (given to it, not picked), as calm as the shapes, in both themes. */
export function blockColors(color: string): { fill: string; stroke: string } {
  return {
    fill: `light-dark(color-mix(in srgb, ${color} 8%, #fbfbfb), color-mix(in srgb, ${color} 14%, #303030))`,
    stroke: `light-dark(color-mix(in srgb, ${color} 60%, #777777), color-mix(in srgb, ${color} 45%, #b0b0b0))`,
  };
}
