import { FRAGMENT_KINDS, findElement, type Diagram, type EditOp } from '@abstractify/core';
import type { View } from '@abstractify/layout';
import { parentOf } from './edits';

/*
 * Editing the columns of a sequence (ADR-0027): participants stand beside each
 * other in the order written, some of them in groups (a `container` around
 * them). These turn a place on the canvas into edits of the text.
 */

/** A place among the columns: in this body (the sequence, or a group of it), before one of its members, or last. */
export interface ColumnSpot {
  parent: string;
  before?: string;
}

const middle = (n: { x: number; width: number }) => n.x + n.width / 2;
const lanesOf = (view: View) => view.nodes.filter((n) => n.lifeline).sort((a, b) => a.x - b.x);
const inside = (path: string, body: string) => path.startsWith(`${body}.`);

/** The place for a column at `x`: in the innermost group there, before the next column of it. `moving` is not counted. */
export function columnAt(view: View, seq: string, x: number, moving?: string): ColumnSpot {
  // Outer groups come first, so the last one that holds the place is the innermost.
  const parent = view.sequence?.groups.filter((g) => x >= g.x && x <= g.x + g.width).at(-1)?.element ?? seq;
  const next = lanesOf(view).find((n) => n.id !== moving && inside(n.id, parent) && middle(n) > x);
  if (!next) return { parent };
  // The next column may stand in a group: the place is then before that group.
  return { parent, before: `${parent}.${next.id.slice(parent.length + 1).split('.')[0]!}` };
}

/** A participant dragged to the column at `x`: also into a group, or out of one (which goes when that empties it). */
export function moveColumn(diagram: Diagram, view: View, seq: string, path: string, x: number): { ops: EditOp[]; path: string } {
  const spot = columnAt(view, seq, x, path);
  const from = parentOf(path);
  const place = (p: string): EditOp => ({ op: 'moveParticipant', path: p, ...(spot.before ? { before: spot.before } : {}) });
  if (spot.parent === from || !inside(path, seq)) return { ops: [place(path)], path };
  const moved = `${spot.parent}.${path.split('.').pop()!}`;
  const empties = from !== seq && findElement(diagram.elements, from)?.children.length === 1 && spot.before !== from && !diagram.connections.some((c) => c.owner === from);
  return { ops: [{ op: 'move', path, parent: spot.parent }, place(moved), ...(empties ? [{ op: 'deleteElement' as const, path: from }] : [])], path: moved };
}

/** Where a new group around these participants is written: in the body they share, else in the sequence. Undefined when one of them is not the sequence's own. */
export function groupParent(seq: string, paths: string[]): string | undefined {
  if (!paths.length || !paths.every((p) => inside(p, seq))) return undefined;
  const parents = new Set(paths.map(parentOf));
  return parents.size === 1 ? [...parents][0]! : seq;
}

/** A new group `id` in `parent` around participants, where the first of them stands. */
export function groupOps(view: View, parent: string, id: string, label: string, paths: string[]): EditOp[] {
  const ordered = lanesOf(view).filter((n) => paths.includes(n.id)).map((n) => n.id);
  const group = `${parent}.${id}`;
  const before = `${parent}.${ordered[0]!.slice(parent.length + 1).split('.')[0]!}`;
  return [
    { op: 'addElement', parent, id, kind: 'container', label },
    { op: 'moveParticipant', path: group, before },
    ...ordered.map((path): EditOp => ({ op: 'move', path, parent: group })),
  ];
}

/** Takes a group's box away and leaves its participants where they are. Undefined when messages or notes are written in it: they would go with it. */
export function ungroupOps(diagram: Diagram, group: string): EditOp[] | undefined {
  const el = findElement(diagram.elements, group);
  if (!el || diagram.connections.some((c) => c.owner === group) || el.children.some((c) => c.kind === 'note' || FRAGMENT_KINDS.has(c.kind))) return undefined;
  const parent = parentOf(group);
  return [
    ...el.children.flatMap((c): EditOp[] => [
      { op: 'move', path: c.path, parent },
      { op: 'moveParticipant', path: `${parent}.${c.id}`, before: group },
    ]),
    { op: 'deleteElement', path: group },
  ];
}

/** The participants a note is linked to, left to right. */
export function noteLinks(diagram: Diagram, view: View, note: string): string[] {
  const on = new Set(diagram.connections.flatMap((c) => (c.from.path === note ? [c.to.path] : c.to.path === note ? [c.from.path] : [])));
  return lanesOf(view).filter((n) => on.has(n.id)).map((n) => n.id);
}
