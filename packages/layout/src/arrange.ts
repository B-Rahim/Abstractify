/**
 * Align, distribute and Tidy up (draw.io's Arrange menu, Figma's Tidy up):
 * where the selected nodes go. Pure geometry on the view's absolute boxes;
 * the moves go through moveNodes like a drag, so they are one undo step.
 */
import type { NodeMove } from './edit.js';
import type { ViewEdge, ViewNode } from './types.js';

export type Arrange = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'distribute-h' | 'distribute-v' | 'tidy';

type Box = Pick<ViewNode, 'id' | 'x' | 'y' | 'width' | 'height'>;

/** The gap Tidy up uses when the selection has none to go by. */
export const TIDY_GAP = 40;

/**
 * Moves for the selected nodes. A node inside another selected node goes with
 * it and is left out. Align needs two nodes, distribute three, Tidy up two;
 * with fewer, or when nothing would move, there are no moves. Tidy up looks at
 * `edges` too: blocks not connected to the others go below them, not between.
 */
export function arrangeMoves(nodes: readonly ViewNode[], ids: readonly string[], how: Arrange, edges: readonly Pick<ViewEdge, 'source' | 'target'>[] = []): NodeMove[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const chosen = new Set(ids);
  const inside = (n: ViewNode) => {
    for (let p = n.parent; p; p = byId.get(p)?.parent) if (chosen.has(p)) return true;
    return false;
  };
  const boxes = ids.flatMap((id) => {
    const n = byId.get(id);
    return n && !inside(n) ? [n] : [];
  });
  // The selected node an edge's end is, or is in.
  const top = new Set(boxes.map((b) => b.id));
  const holder = (id: string) => {
    for (let p: string | undefined = id; p; p = byId.get(p)?.parent) if (top.has(p)) return p;
    return undefined;
  };
  const linked = new Set<string>();
  if (how === 'tidy')
    for (const e of edges) {
      const [s, t] = [holder(e.source), holder(e.target)];
      if (s && t && s !== t) (linked.add(s), linked.add(t));
    }
  const loose = boxes.filter((b) => !linked.has(b.id));
  const placed = linked.size && loose.length ? tidyApart(boxes.filter((b) => linked.has(b.id)), loose) : place(boxes, how);
  return placed.filter((p) => {
    const n = byId.get(p.id)!;
    return p.x !== n.x || p.y !== n.y;
  });
}

function place(boxes: Box[], how: Arrange): NodeMove[] {
  if (boxes.length < (how.startsWith('distribute') ? 3 : 2)) return [];
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  const at = (b: Box, x: number, y: number) => ({ id: b.id, x: Math.round(x), y: Math.round(y) });
  switch (how) {
    case 'left':
      return boxes.map((b) => at(b, left, b.y));
    case 'center':
      return boxes.map((b) => at(b, (left + right) / 2 - b.width / 2, b.y));
    case 'right':
      return boxes.map((b) => at(b, right - b.width, b.y));
    case 'top':
      return boxes.map((b) => at(b, b.x, top));
    case 'middle':
      return boxes.map((b) => at(b, b.x, (top + bottom) / 2 - b.height / 2));
    case 'bottom':
      return boxes.map((b) => at(b, b.x, bottom - b.height));
    case 'distribute-h':
    case 'distribute-v': {
      // Equal space between neighbours; the first and the last stay.
      const h = how === 'distribute-h';
      const pos = (b: Box) => (h ? b.x : b.y);
      const len = (b: Box) => (h ? b.width : b.height);
      const sorted = [...boxes].sort((a, b) => pos(a) + len(a) / 2 - (pos(b) + len(b) / 2));
      const first = sorted[0]!;
      const last = sorted[sorted.length - 1]!;
      const free = pos(last) + len(last) - pos(first) - sorted.reduce((s, b) => s + len(b), 0);
      const gap = free / (sorted.length - 1);
      let cursor = pos(first);
      return sorted.map((b) => {
        const p = cursor;
        cursor += len(b) + gap;
        return h ? at(b, p, b.y) : at(b, b.x, p);
      });
    }
    case 'tidy':
      return tidy(boxes);
  }
}

/** The connected ones tidied as they are, the loose ones in rows of their own under them. */
function tidyApart(linked: Box[], loose: Box[]): NodeMove[] {
  const flow = tidy(linked);
  const size = new Map(linked.map((b) => [b.id, b]));
  const x0 = Math.min(...linked.map((b) => b.x), ...loose.map((b) => b.x));
  const y0 = Math.min(...linked.map((b) => b.y), ...loose.map((b) => b.y));
  const by = { x: x0 - Math.min(...linked.map((b) => b.x)), y: y0 - Math.min(...linked.map((b) => b.y)) };
  const main = flow.map((m) => ({ ...m, x: Math.round(m.x + by.x), y: Math.round(m.y + by.y) }));
  const bottom = Math.max(...main.map((m) => m.y + size.get(m.id)!.height));
  const rest = tidy(loose);
  const at = { x: Math.min(...loose.map((b) => b.x)), y: Math.min(...loose.map((b) => b.y)) };
  return [...main, ...rest.map((m) => ({ ...m, x: Math.round(m.x - at.x + x0), y: Math.round(m.y - at.y + bottom + TIDY_GAP) }))];
}

/**
 * Figma's Tidy up: the selection into rows by where it already is, each row
 * ordered left to right, as a grid of even gaps (the median gap it already
 * has, or TIDY_GAP). Each node is centred in its cell; one row or one column
 * is lined up on its middle.
 */
function tidy(boxes: Box[]): NodeMove[] {
  // Rows: a node joins the row its vertical middle falls in.
  const rows: Box[][] = [];
  for (const b of [...boxes].sort((a, c) => a.y + a.height / 2 - (c.y + c.height / 2))) {
    const row = rows[rows.length - 1];
    const mid = b.y + b.height / 2;
    if (row && mid <= Math.max(...row.map((r) => r.y + r.height))) row.push(b);
    else rows.push([b]);
  }
  for (const row of rows) row.sort((a, c) => a.x - c.x);
  const grid = rows;
  const cols = Math.max(...grid.map((r) => r.length));
  const gaps: number[] = [];
  for (const row of grid) for (let i = 1; i < row.length; i++) gaps.push(row[i]!.x - (row[i - 1]!.x + row[i - 1]!.width));
  for (let i = 1; i < grid.length; i++) {
    const above = Math.max(...grid[i - 1]!.map((b) => b.y + b.height));
    gaps.push(Math.min(...grid[i]!.map((b) => b.y)) - above);
  }
  const positive = gaps.filter((g) => g > 0).sort((a, b) => a - b);
  const gap = positive.length ? Math.round(positive[Math.floor(positive.length / 2)]!) : TIDY_GAP;
  const colWidth = Array.from({ length: cols }, (_, c) => Math.max(...grid.map((r) => r[c]?.width ?? 0)));
  const rowHeight = grid.map((r) => Math.max(...r.map((b) => b.height)));
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const moves: NodeMove[] = [];
  let y = y0;
  grid.forEach((row, r) => {
    let x = x0;
    row.forEach((b, c) => {
      moves.push({ id: b.id, x: Math.round(x + (colWidth[c]! - b.width) / 2), y: Math.round(y + (rowHeight[r]! - b.height) / 2) });
      x += colWidth[c]! + gap;
    });
    y += rowHeight[r]! + gap;
  });
  return moves;
}
