/**
 * Expanding a closed container in place in the exported viewer (ADR-0011).
 * The page does what the editor does (ADR-0032): neighbours move aside, lines
 * are drawn again, and closing brings everything back. Only arranging an inside
 * for the first time takes ELK, which is larger than the whole viewer: the
 * export does that ahead, for every closed container a reader can reach.
 */
import { walkElements, withDefinitions, type Diagram, type Element, type Project } from '@abstractify/core';
import type { ViewerBundle } from './bundle.js';
import { fontSizeOf, noteFontSize } from './measure.js';
import { layoutDiagram, type Sidecar, type SidecarView } from './index.js';
import type { Fold } from './fold.js';
import type { View } from './types.js';

/** Goes into the page: the diagrams' structure, and per view (`file#id`) its stored layout without the drawing itself. */
export interface Expansions {
  diagrams: Record<string, Diagram>;
  views: Record<string, Omit<SidecarView, 'view'>>;
}

/** One view as the reader has it now. */
export interface Expansion {
  entry: SidecarView;
  /** The containers the reader expanded. */
  open: ReadonlySet<string>;
}

/** A sequence is drawn by time, in its own view only (ADR-0027). */
const canOpen = (el: Element) => el.children.length > 0 && el.kind !== 'sequence';

/** A diagram with its modules among its elements, once: laying it out would add them again. */
function whole(written: Diagram): Diagram {
  const { definitions: _, definitionConnections: __, ...d } = withDefinitions(written);
  return d;
}

/** The diagram with these containers open. */
function opened(d: Diagram, open: ReadonlySet<string>): Diagram {
  const copy = (el: Element): Element => {
    const out = { ...el, collapsed: el.collapsed && !open.has(el.path), children: el.children.map(copy) };
    noteFontSize(out, fontSizeOf(el));
    return out;
  };
  return { ...d, elements: d.elements.map(copy) };
}

async function layOne(d: Diagram, view: string, entry: SidecarView, open: ReadonlySet<string>): Promise<SidecarView> {
  const { sidecar } = await layoutDiagram(opened(d, open), { version: 2, views: { [view]: entry } }, { only: view });
  return sidecar.views[view]!;
}

/** Arranges the inside of every closed container, level by level, and adds them to the bundle. */
export async function addExpansions(project: Project, bundle: ViewerBundle, sidecars: Record<string, Sidecar>): Promise<void> {
  const out: Expansions = { diagrams: {}, views: {} };
  for (const written of project.diagrams) {
    const d = whole(written);
    const elements = new Map([...walkElements(d.elements)].map((el) => [el.path, el]));
    for (const [id, entry] of Object.entries(sidecars[d.file]?.views ?? {})) {
      const insides: Record<string, Fold> = {};
      const open = new Set<string>();
      let now = entry;
      for (;;) {
        const closed = now.view.nodes.filter((n) => n.role === 'block' && n.element && canOpen(elements.get(n.element)!)).map((n) => n.id);
        if (!closed.length) break;
        for (const c of closed) open.add(c);
        now = await layOne(d, id, now, open);
        for (const c of closed) insides[c] = { shifts: {}, grew: {}, open: insideOf(now.view, c) };
      }
      if (!Object.keys(insides).length) continue;
      const { view: _, other: __, routes: ___, ...rest } = entry;
      // What the author's own opening and closing left behind comes first.
      const folds = { ...insides };
      for (const [c, f] of Object.entries(entry.folds ?? {})) folds[c] = { ...f, ...(f.open ?? insides[c]?.open ? { open: f.open ?? insides[c]!.open! } : {}) };
      out.views[`${d.file}#${id}`] = { ...rest, folds };
      out.diagrams[d.file] ??= slim(d);
    }
  }
  if (Object.keys(out.views).length) bundle.expansions = out;
}

/** An open container as `Fold.open` keeps it: everything relative to its corner. */
function insideOf(v: View, id: string): NonNullable<Fold['open']> {
  const n = v.nodes.find((x) => x.id === id)!;
  const rel = <P extends { x: number; y: number }>(p: P): P => ({ ...p, x: p.x - n.x, y: p.y - n.y });
  const within = new Set([id]);
  const nodes = v.nodes.filter((k) => k.parent && within.has(k.parent) && within.add(k.id)).map((k) => ({ ...rel(k), ports: k.ports.map(rel) }));
  const edges = v.edges
    .filter((e) => within.has(e.source) && within.has(e.target))
    .map((e) => ({ ...e, points: e.points.map(rel), ...(e.bends ? { bends: e.bends.map(rel) } : {}), ...(e.labelBox ? { labelBox: rel(e.labelBox) } : {}) }));
  return { width: n.width, height: n.height, ports: n.ports.map(rel), nodes, edges };
}

/** Without what a layout does not look at: the bundle has it already. */
function slim(d: Diagram): Diagram {
  const drop = ['span', 'description', 'link', 'tooltip'];
  return JSON.parse(JSON.stringify(d, (k, v: unknown) => (drop.includes(k) ? undefined : k === 'metadata' ? {} : v))) as Diagram;
}

/** The view as exported, ready to expand; undefined when nothing in it can. */
export function expansionOf(bundle: ViewerBundle, file: string, view: string): Expansion | undefined {
  const stored = bundle.expansions?.views[`${file}#${view}`];
  const drawn = bundle.views[`${file}#${view}`];
  if (!stored || !drawn) return undefined;
  // Boxes keep the size they are drawn with: an older drawing is not measured again just because a reader looks inside.
  const sized = [...new Set([...(stored.sized ?? []), ...drawn.nodes.filter((n) => n.role !== 'frame').map((n) => n.id)])];
  return { entry: { ...stored, sized, view: drawn }, open: new Set() };
}

/** Expands a closed container, or closes one the reader expanded, with what is expanded inside it. */
export async function toggleExpanded(bundle: ViewerBundle, file: string, now: Expansion, id: string): Promise<Expansion> {
  const d = bundle.expansions!.diagrams[file]!;
  for (const el of walkElements(d.elements)) noteFontSize(el, bundle.elements[`${file}#${el.path}`]?.style['font-size']);
  for (const c of d.connections) noteFontSize(c, bundle.connections[`${file}#${c.id}`]?.style['font-size']);
  const open = new Set(now.open);
  let entry = now.entry;
  if (open.has(id)) {
    // From the inside out: each takes back what its own opening moved, and everything is where it was.
    for (const c of [...open].filter((o) => o === id || o.startsWith(`${id}.`)).sort((a, b) => b.length - a.length)) {
      open.delete(c);
      entry = await layOne(d, entry.view.id, entry, open);
    }
  } else {
    open.add(id);
    entry = await layOne(d, entry.view.id, entry, open);
  }
  // Nothing expanded is left to see: the drawing as exported, line for line.
  if (!entry.view.nodes.some((n) => n.role === 'frame' && open.has(n.id))) return { entry: { ...entry, view: bundle.views[`${file}#${entry.view.id}`]! }, open };
  const grouped = now.entry.lines === 'grouped';
  return { entry: grouped ? { ...entry, view: { ...entry.view, grouped } } : entry, open };
}
