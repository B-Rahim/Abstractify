import { CORE_SHAPES, findElement, SHAPE_CATEGORIES, type Diagram, type Project } from '@abstractify/core';
import type { PageKind } from './page-kinds';

/**
 * Pure helpers for canvas editing: which frame a drop lands in, fresh ids,
 * and the kinds the library and the quick picker offer.
 */

/** Ids follow the DSL's identifier rule; a label becomes `snake_case`. */
export function slug(label: string): string {
  const s = label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!s) return 'item';
  return /^[a-z_]/.test(s) ? s : `n_${s}`;
}

/** `base`, or `base2`, `base3`… whichever is not taken. */
export function uniqueId(taken: ReadonlySet<string>, base: string): string {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
}

/** Ids already used directly inside `parent` (`''` for the top level). */
export function childIds(diagram: Diagram, parent: string): Set<string> {
  const p = parent ? findElement(diagram.elements, parent) : undefined;
  const level = parent ? (p?.children ?? []) : diagram.elements;
  // A module's ports share its parts' names.
  return new Set([...level.map((e) => e.id), ...(p?.definition ? p.ports.map((x) => x.id) : [])]);
}

/** A free module name for a label: `Mobile app` → `MobileApp`, numbered when taken. */
export function moduleName(label: string, taken: ReadonlySet<string>): string {
  const words = label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  let base = words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join('') || 'Module';
  if (!/^[A-Za-z_]/.test(base)) base = `M${base}`;
  return uniqueId(taken, base);
}

/** Parent path of an element path. */
export const parentOf = (path: string) => (path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '');

export { dropParent } from '@abstractify/viewer/data';

export interface KindChoice {
  /** What goes in the DSL: `service`, `rectangle`, or a module name. */
  name: string;
  label: string;
  /** Library name, `module`, or `shape` for the core shapes. */
  group: string;
  shape: string;
  /** The picture it comes with (a person is the `user` icon). */
  icon?: string;
  /** The stereotype it starts with (UML's "Data class" is a class that says «data»). */
  stereotype?: string;
}

/**
 * What a dragged tile carries: `kind::name::icon::stereotype`, each part after
 * the kind left out when the tile has none. The name is what the palette calls
 * it (UML's "Use case" is an oval), the icon an Icon element's picture.
 */
export const dragOf = (c: Pick<KindChoice, 'name' | 'label' | 'stereotype'>): string =>
  c.stereotype ? [c.name, c.label, '', c.stereotype].join('::') : c.label === CORE_SHAPES[c.name] ? c.name : `${c.name}::${c.label}`;

/** The rows a new shape starts with: a table has its primary key, which nearly every table needs. */
export const firstRows = (kind: string): { key: 'fields'; value: string[] }[] => (kind === 'entity' ? [{ key: 'fields', value: ['id: int PK'] }] : []);

/** Reads it back: the kind, its name if it brings one, and the attributes the new element starts with. */
export function readDrag(dragged: string): { kind: string; name?: string; attributes: { key: string; value: string }[] } {
  const [kind, name, icon, stereotype] = dragged.split('::') as [string, string?, string?, string?];
  return { kind, ...(name ? { name } : {}), attributes: Object.entries({ icon, stereotype }).flatMap(([key, value]) => (value ? [{ key, value }] : [])) };
}

/** Everything that can be created: library kinds first, then modules, then plain shapes. */
export function kindChoices(project: Project): KindChoice[] {
  const lib: KindChoice[] = [];
  const shapes: KindChoice[] = [];
  // A library kind is listed under `lib.kind` and, unless two libraries share
  // the name, under `kind` too: offer it once, by its shortest name.
  const names = new Map<object, string>();
  for (const [name, k] of Object.entries(project.kinds)) {
    const had = names.get(k);
    if (!had || name.length < had.length) names.set(k, name);
  }
  for (const [k, name] of names) {
    const info = k as Project['kinds'][string];
    if (info.library) lib.push({ name, label: info.label, group: info.library, shape: info.shape });
    else shapes.push({ name, label: info.label, group: 'shape', shape: info.shape, ...(info.icon ? { icon: info.icon } : {}) });
  }
  const modules = project.modules.map((m) => ({ name: m, label: m, group: 'module', shape: 'rectangle' }));
  const byLabel = (a: KindChoice, b: KindChoice) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label);
  return [...lib.sort(byLabel), ...modules.sort(byLabel), ...shapes.sort(byLabel)];
}

/**
 * The shapes of the palettes. With a palette name (`Basic`, `Advanced`, `UML`,
 * `Sequence`: core SHAPE_CATEGORIES), its shapes in order, each under the
 * name it has there (UML's "Use case" is an oval). With `all`, every core
 * shape once, under its own name. Domain kinds and modules repeat these looks
 * with other colours and meanings; they are reached through the quick picker.
 */
export function shapeChoices(choices: KindChoice[], palette: string = 'all', tiles = false): KindChoice[] {
  const byName = new Map(choices.filter((c) => c.group === 'shape').map((c) => [c.name, c]));
  if (palette === 'all') {
    const order = Object.keys(CORE_SHAPES);
    return [...byName.values()].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  }
  const cat = SHAPE_CATEGORIES.find((c) => c.name === palette);
  return (cat?.items ?? []).flatMap((it) => {
    if (tiles && it.tile === false) return [];
    const c = byName.get(it.kind);
    return c ? [{ ...c, ...(it.label ? { label: it.label } : {}), ...(it.stereotype ? { stereotype: it.stereotype } : {}) }] : []; // a copy each: the same shape may be in several palettes
  });
}

/** Every palette with the shapes it shows as tiles (see shapeChoices), in order. */
export function palettes(choices: KindChoice[]): { name: string; items: KindChoice[] }[] {
  return SHAPE_CATEGORIES.map((c) => ({ name: c.name, items: shapeChoices(choices, c.name, true) })).filter((p) => p.items.length);
}

/**
 * The palettes the left panel shows: the same ones everywhere, UML first on a
 * class page, Entities on an entity page and Flowchart on a flowchart. In a sequence any of their shapes is a participant.
 */
export function pagePalettes(choices: KindChoice[], page: PageKind): { name: string; items: KindChoice[] }[] {
  const all = palettes(choices);
  const first = ownPalette(page);
  return [...all.filter((p) => p.name === first), ...all.filter((p) => p.name !== first)];
}

/** The section a page is about, the only one open when the page is first shown. A sequence is drawn with the Basic shapes. */
export const ownPalette = (page: PageKind): string => (page === 'class' ? 'UML' : page === 'entity' ? 'Entities' : page === 'flowchart' ? 'Flowchart' : 'Basic');

/**
 * What the next line out of a decision says, from what the lines it has say:
 * "yes" first, then "no". Nothing once the answers are others (three ways out,
 * other words, or a label taken away).
 */
export function nextAnswer(given: readonly (string | undefined)[]): string | undefined {
  if (!given.length) return 'yes';
  if (given.length > 1) return undefined;
  const had = given[0]?.trim() ?? '';
  const other = /^yes$/i.test(had) ? 'no' : /^no$/i.test(had) ? 'yes' : undefined;
  return other && (had === had.toLowerCase() ? other : had === had.toUpperCase() ? other.toUpperCase() : other[0]!.toUpperCase() + other.slice(1));
}

/**
 * The Kind list of the properties panel: the palettes' shapes, each kind once
 * under its own name, in the first palette that has it. A domain kind or
 * module is offered only when it is the element's own kind ("Current"), so
 * changing it away stays possible but the list holds no look twice. The
 * sequence's own kinds (loop, alt, lifeline…) are offered only to one of them.
 */
export function kindGroups(choices: KindChoice[], current: { name: string; label: string }): { label: string; kinds: { name: string; label: string }[] }[] {
  const seen = new Set<string>();
  const own = new Map(choices.map((c) => [c.name, c.label]));
  const groups = SHAPE_CATEGORIES.map((cat) => ({
    label: cat.name,
    kinds: cat.items.filter((it) => own.has(it.kind) && !seen.has(it.kind) && seen.add(it.kind)).map((it) => ({ name: it.kind, label: own.get(it.kind)! })),
  })).filter((g) => g.kinds.length && (g.label !== 'Sequence' || g.kinds.some((k) => k.name === current.name)));
  return [...(seen.has(current.name) ? [] : [{ label: 'Current', kinds: [current] }]), ...groups];
}

/** Picker search: every word must appear in the label, name or group. */
export function matchKinds(choices: KindChoice[], query: string): KindChoice[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return choices;
  return choices.filter((c) => {
    const hay = `${c.label} ${c.name} ${c.group}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  parent?: string | undefined;
}

/**
 * Where an arrow key goes in the shape picker: `rows` full-width choices on
 * top, then `tiles` in a grid of `cols`. Nothing for any other key; at an edge
 * it stays where it is.
 */
export function pickerStep(at: number, key: string, rows: number, tiles: number, cols: number): number | undefined {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[key];
  if (step === undefined) return undefined;
  const last = rows + tiles - 1;
  // Among the rows, and from the last one into the grid.
  if (at < rows) return Math.min(Math.max(at + Math.sign(step), 0), last);
  const to = at + step;
  if (to < rows) return rows ? rows - 1 : at;
  return to > last ? at : to;
}

/** Space between a shape and the one a quick-add arrow puts beside it (draw.io leaves about this much). */
export const QUICK_GAP = 60;

/** Between two rows of a flowchart, and two steps in one row, as its layout leaves them (`lanes.ts`). */
export const FLOW_GAP = { row: 56, beside: 60 };

type Spot = { x: number; y: number };
type Size = { width: number; height: number };
const FLOW_MARGIN = 10;
const hits = (at: Spot, size: Size, others: readonly Box[]) =>
  others.filter((n) => at.x < n.x + n.width + FLOW_MARGIN && at.x + size.width + FLOW_MARGIN > n.x && at.y < n.y + n.height + FLOW_MARGIN && at.y + size.height + FLOW_MARGIN > n.y);

/**
 * The same on a flowchart: the next free row under the step, or beside it.
 * Under a decision that has a step there already, the other answer goes beside
 * that one, in its row.
 */
export function flowSpot(nodes: readonly Box[], source: Box, side: 'top' | 'right' | 'bottom' | 'left', size: Size, decision = false): Spot {
  const siblings = nodes.filter((n) => n.id !== source.id && n.parent === source.parent);
  const beside = side === 'left' || side === 'right';
  const at: Spot = {
    x: side === 'right' ? source.x + source.width + FLOW_GAP.beside : side === 'left' ? source.x - FLOW_GAP.beside - size.width : source.x + (source.width - size.width) / 2,
    y: side === 'bottom' ? source.y + source.height + FLOW_GAP.row : side === 'top' ? source.y - FLOW_GAP.row - size.height : source.y + (source.height - size.height) / 2,
  };
  for (let i = 0; i < 50; i++) {
    const there = hits(at, size, siblings);
    if (!there.length) break;
    if (side === 'left') at.x = Math.min(...there.map((n) => n.x)) - FLOW_GAP.beside - size.width;
    else if (beside || (decision && side === 'bottom')) {
      if (!beside) at.y = there[0]!.y + (there[0]!.height - size.height) / 2;
      at.x = Math.max(...there.map((n) => n.x + n.width)) + FLOW_GAP.beside;
    } else if (side === 'top') at.y = Math.min(...there.map((n) => n.y)) - FLOW_GAP.row - size.height;
    else at.y = Math.max(...there.map((n) => n.y + n.height)) + FLOW_GAP.row;
  }
  return { x: Math.round(at.x), y: Math.round(at.y) };
}

/**
 * Where a step let go at `y` in another lane goes: the middle of that lane,
 * level with the step it comes from when let go about there, and under what is
 * in the way.
 */
export function laneSpot(nodes: readonly Box[], lane: Box, source: Box, y: number, size: Size): Spot {
  const level = source.y + source.height / 2;
  const middle = Math.abs(y - level) < FLOW_GAP.row / 2 + size.height / 2 ? level : y;
  const at = { x: lane.x + (lane.width - size.width) / 2, y: middle - size.height / 2 };
  const inside = nodes.filter((n) => n.parent === lane.id);
  for (let i = 0; i < 50; i++) {
    const there = hits(at, size, inside);
    if (!there.length) break;
    at.y = Math.max(...there.map((n) => n.y + n.height)) + FLOW_GAP.row;
  }
  return { x: Math.round(at.x), y: Math.round(at.y) };
}

/**
 * Where a quick-add arrow puts a new part of the source's size: beside the
 * source on that side, lined up with it, and further along that side while the
 * spot overlaps a sibling (draw.io). Top-left corner, in view coordinates.
 */
export function quickSpot(nodes: readonly Box[], source: Box, side: 'top' | 'right' | 'bottom' | 'left', size: { width: number; height: number } = source): { x: number; y: number } {
  const step = { right: [1, 0], left: [-1, 0], bottom: [0, 1], top: [0, -1] }[side] as [number, number];
  let x = side === 'right' ? source.x + source.width + QUICK_GAP : side === 'left' ? source.x - QUICK_GAP - size.width : source.x + (source.width - size.width) / 2;
  let y = side === 'bottom' ? source.y + source.height + QUICK_GAP : side === 'top' ? source.y - QUICK_GAP - size.height : source.y + (source.height - size.height) / 2;
  const siblings = nodes.filter((n) => n.id !== source.id && n.parent === source.parent);
  const margin = 10;
  const hits = () => siblings.some((n) => x < n.x + n.width + margin && x + size.width + margin > n.x && y < n.y + n.height + margin && y + size.height + margin > n.y);
  for (let i = 0; i < 20 && hits(); i++) {
    x += step[0] * (size.width + QUICK_GAP);
    y += step[1] * (size.height + QUICK_GAP);
  }
  return { x: Math.round(x), y: Math.round(y) };
}
