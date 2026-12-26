import type { Drawing, NodeMove, View } from '@abstractify/layout';
import type { Placement } from './model';

/**
 * What Copy keeps beside the DSL text it puts on the clipboard: where the
 * copied elements sat, so a paste can keep their arrangement. Pasted text that
 * is not this copy (typed, or from elsewhere) is placed without it.
 */
export interface Clip {
  text: string;
  file: string;
  view: string;
  /** Top-left corner of each copied element in its view, by its top-level id in the text. */
  boxes: Record<string, { x: number; y: number; width: number; height: number }>;
  /** How it was drawn, and each copied element's id in the text (ADR-0051). */
  drawing?: Drawing;
  roots: Record<string, string>;
}

/** The clip of a copy made in `view`: `roots` maps each copied path to its id in the text. */
export function clipOf(text: string, file: string, view: View, roots: Record<string, string>, drawing?: Drawing): Clip {
  const boxes: Clip['boxes'] = {};
  for (const [path, id] of Object.entries(roots)) {
    const n = view.nodes.find((x) => x.element === path && x.role !== 'stub');
    if (n) boxes[id] = { x: n.x, y: n.y, width: n.width, height: n.height };
  }
  return { text, file, view: view.id, boxes, roots, ...(drawing ? { drawing } : {}) };
}

/** Where pasted elements go: at a point (the pointer), or beside the originals (offset), or left to the layout. */
export type PasteAt = { at: { x: number; y: number } } | { offset: number };

/** The size of a new shape, as the layout gives it (to centre a typed one on the pointer). */
const NEW = { width: 140, height: 50 };

/**
 * Moves that put pasted elements in place. `pasted` maps each top-level id of
 * the text to its new path. With a point, the copied group is centred on it,
 * keeping its arrangement; elements the clip does not know are stacked there.
 * With an offset, elements the clip knows land beside where they were copied
 * (in the same view only); the others are placed by the layout.
 */
export function pasteMoves(clip: Clip | undefined, text: string, file: string, view: string, pasted: Record<string, string>, where: PasteAt): NodeMove[] {
  const boxes = clip && clip.text === text ? clip.boxes : {};
  const known = Object.keys(pasted).filter((id) => boxes[id]);
  const moves: NodeMove[] = [];
  if ('offset' in where) {
    if (!clip || clip.file !== file || clip.view !== view) return [];
    for (const id of known) moves.push({ id: pasted[id]!, x: Math.round(boxes[id]!.x + where.offset), y: Math.round(boxes[id]!.y + where.offset) });
    return moves;
  }
  const { at } = where;
  if (known.length) {
    const left = Math.min(...known.map((id) => boxes[id]!.x));
    const top = Math.min(...known.map((id) => boxes[id]!.y));
    const right = Math.max(...known.map((id) => boxes[id]!.x + boxes[id]!.width));
    const bottom = Math.max(...known.map((id) => boxes[id]!.y + boxes[id]!.height));
    const dx = at.x - (left + right) / 2;
    const dy = at.y - (top + bottom) / 2;
    for (const id of known) moves.push({ id: pasted[id]!, x: Math.round(boxes[id]!.x + dx), y: Math.round(boxes[id]!.y + dy) });
  }
  let row = 0;
  for (const id of Object.keys(pasted)) {
    if (boxes[id]) continue;
    moves.push({ id: pasted[id]!, x: Math.round(at.x - NEW.width / 2), y: Math.round(at.y - NEW.height / 2 + row++ * (NEW.height + 20)) });
  }
  return moves;
}

/**
 * Where a paste goes: a copy made here is drawn as it was (`paste`), and only
 * what its drawing does not hold is moved into place. A copy that finds its
 * own place on the page still brings its insides.
 */
export function pastePlacement(clip: Clip | undefined, text: string, file: string, view: string, pasted: Record<string, string>, where: PasteAt): Placement {
  const moves = pasteMoves(clip, text, file, view, pasted, where);
  if (!clip?.drawing || clip.text !== text) return { view, moves };
  const to = Object.fromEntries(Object.entries(clip.roots).flatMap(([path, id]) => (pasted[id] ? [[path, pasted[id]!]] : [])));
  const drawn = Object.entries(pasted).filter(([id]) => clip.boxes[id]);
  // They all go the same way, keeping their arrangement.
  const first = moves.find((m) => m.id === drawn[0]?.[1]);
  const from = drawn[0] && clip.boxes[drawn[0][0]]!;
  return { view, moves: moves.filter((m) => !drawn.some(([, path]) => path === m.id)), paste: { drawing: clip.drawing, to, ...(first && from ? { by: { dx: first.x - from.x, dy: first.y - from.y } } : {}) } };
}
