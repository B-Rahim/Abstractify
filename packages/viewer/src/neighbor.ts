import type { ViewNode } from './data';

export type Direction = 'left' | 'right' | 'up' | 'down';

export const ARROW_KEYS: Readonly<Record<string, Direction>> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/**
 * The shape Alt+Arrow goes to (DrillFlow): the nearest one whose middle lies that
 * way from the middle of `from`, one in line with it before one off to the side.
 * A container of `from` and what it holds are not "that way". With nothing
 * selected: the first shape in reading order.
 */
export function nextShape(nodes: readonly ViewNode[], from: string | undefined, dir: Direction): string | undefined {
  const shapes = nodes.filter((n) => !n.lane && n.role !== 'stub');
  const start = nodes.find((n) => n.id === from);
  if (!start) return [...shapes].filter((n) => n.role !== 'frame').sort((a, b) => a.y - b.y || a.x - b.x)[0]?.id;
  const middle = (n: ViewNode) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 });
  const holds = (a: ViewNode, b: ViewNode) => b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;
  const at = middle(start);
  let best: { id: string; score: number } | undefined;
  for (const n of shapes) {
    if (n.id === start.id || holds(n, start) || holds(start, n)) continue;
    const m = middle(n);
    const [along, across] = dir === 'left' || dir === 'right' ? [m.x - at.x, m.y - at.y] : [m.y - at.y, m.x - at.x];
    const ahead = dir === 'left' || dir === 'up' ? -along : along;
    if (ahead < 1) continue;
    const score = ahead + 2 * Math.abs(across);
    if (!best || score < best.score) best = { id: n.id, score };
  }
  return best?.id;
}
