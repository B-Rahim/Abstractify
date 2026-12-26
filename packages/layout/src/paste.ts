/**
 * Copies keep their drawing (ADR-0051): where the boxes are, their sizes, what
 * is inside them and the shape of the lines between them. The copy goes into
 * the stored layout under its new names before the page is laid out, so to the
 * layout it is something that was there already, and nothing is arranged again.
 */
import { parentPath, withDefinitions, type Connection, type Diagram, type Endpoint } from '@abstractify/core';
import { applyIdDeltas, finish } from './edit.js';
import { structureHash } from './hash.js';
import type { Sidecar, SidecarView } from './index.js';
import { measureView } from './measure-view.js';
import { keepOrder } from './order.js';
import type { ViewEdge, ViewNode } from './types.js';
import { buildViewGraph } from './views.js';

/** How copied elements were drawn: in the view they were copied from, and in their own views. */
export interface Drawing {
  /** The paths of the copied elements. */
  roots: string[];
  entry: SidecarView;
  inside: Record<string, SidecarView>;
  /** The connections between and in them, in the order of the text. */
  connections: Connection[];
  /** Every top-level element of the page, to tell what was not copied. */
  tops: string[];
}

const under = (path: string, root: string) => path === root || path.startsWith(root + '.');

/** The drawing of the elements at `roots` in `viewId`; none in a sequence, which is laid out by time. */
export function drawingOf(sidecar: Sidecar, written: Diagram, viewId: string, roots: string[]): Drawing | undefined {
  const entry = sidecar.views[viewId];
  if (!entry || entry.view.sequence) return undefined;
  const diagram = withDefinitions(written);
  const copied = (path: string) => roots.some((r) => under(path, r));
  return {
    roots,
    entry,
    inside: Object.fromEntries(Object.entries(sidecar.views).filter(([id]) => id && copied(id))),
    connections: diagram.connections.filter((c) => copied(c.from.path) && copied(c.to.path)),
    tops: diagram.elements.map((e) => e.path),
  };
}

/** The ids of the copied connections in the pasted text; `null` for those that are not in it. */
function connectionIds(drawing: Drawing, diagram: Diagram, to: Record<string, string>): Record<string, string | null> {
  const renamed = (path: string) => {
    const r = drawing.roots.find((x) => under(path, x));
    return r === undefined || !to[r] ? undefined : to[r] + path.slice(r.length);
  };
  const end = (e: Endpoint, path: string | undefined) => JSON.stringify([path, e.port]);
  const waiting = new Map<string, Connection[]>();
  for (const c of diagram.connections) {
    const key = end(c.from, c.from.path) + end(c.to, c.to.path);
    waiting.set(key, [...(waiting.get(key) ?? []), c]);
  }
  const ids: Record<string, string | null> = {};
  for (const c of drawing.connections) {
    const same = waiting.get(end(c.from, renamed(c.from.path)) + end(c.to, renamed(c.to.path))) ?? [];
    const at = Math.max(0, same.findIndex((x) => x.label === c.label));
    ids[c.id] = same.splice(at, 1)[0]?.id ?? null;
  }
  // Lines to what was not copied are drawn in the same view, and are not in the copy.
  for (const e of [drawing.entry, ...Object.values(drawing.inside)].flatMap((v) => v.view.edges)) for (const id of [e.connection, ...(e.connections ?? [])]) ids[id] ??= null;
  return ids;
}

/**
 * The layout with a copy's drawing in it. `written` is the page with the copy
 * pasted; `to` gives each copied element's new path. The copy is drawn in
 * `viewId`, moved by `by`; without `by` only the insides of the copied
 * elements are carried over, and the layout finds the place.
 */
export function pasteDrawing(sidecar: Sidecar, written: Diagram, viewId: string, drawing: Drawing, to: Record<string, string>, by?: { dx: number; dy: number }): Sidecar {
  const diagram = withDefinitions(written);
  const deltas = { ...Object.fromEntries(drawing.tops.map((t) => [t, null])), ...to };
  const copied = (id: string) => drawing.roots.some((r) => under(id, r));
  const { other: _o, routes: _r, ...entry } = drawing.entry;
  const { arrows: _a, order: _d, ...view } = entry.view;
  // The copied elements leave the frame they were in.
  const nodes = view.nodes.map((n) => {
    if (n.parent === undefined || copied(n.parent)) return n;
    const { parent: _p, ...free } = n;
    return free;
  });
  const { '': copy, ...inside } = applyIdDeltas({ version: 2, views: { ...drawing.inside, '': { ...entry, view: { ...view, nodes } } } }, deltas, connectionIds(drawing, diagram, to)).views;
  const views = { ...sidecar.views };
  // Lines to outside parts are missing in these: laid out again, they keep the rest.
  for (const [id, v] of Object.entries(inside)) views[id] ??= { ...v, hash: '' };
  const stored = views[viewId];
  if (!by || !copy || !stored || stored.view.sequence) return { ...sidecar, views };

  const roots = Object.values(to);
  const parent = parentPath(roots[0] ?? '');
  const frame = stored.view.nodes.find((n) => n.id === parent)?.id;
  // Pasted into a closed box: nothing of it shows here.
  if (parent !== viewId && !frame) return { ...sidecar, views };
  let { dx, dy } = by;
  // Lanes stand in a row: copies that would land among the others go after the last one, not in between.
  const row = stored.view.nodes.filter((n) => n.lane);
  const own = copy.view.nodes.filter((n) => n.lane);
  if (own.some((n) => row.some((o) => n.x + dx < o.x + o.width && o.x < n.x + dx + n.width))) {
    dx = Math.max(...row.map((o) => o.x + o.width)) - Math.min(...own.map((n) => n.x));
    dy = row[0]!.y - own[0]!.y;
  }
  const shift = <P extends { x: number; y: number }>(p: P): P => ({ ...p, x: p.x + dx, y: p.y + dy });
  const added: ViewNode[] = copy.view.nodes.map((n) => ({ ...shift(n), ports: n.ports.map(shift), ...(n.parent === undefined && frame ? { parent: frame } : {}) }));
  const lines: ViewEdge[] = copy.view.edges.map((e) => ({ ...e, points: e.points.map(shift), ...(e.bends ? { bends: e.bends.map(shift) } : {}), ...(e.labelBox ? { labelBox: shift(e.labelBox) } : {}) }));
  const folds = { ...stored.folds, ...copy.folds };
  const merged: SidecarView = {
    ...stored,
    view: { ...stored.view, nodes: [...stored.view.nodes, ...added], edges: [...stored.view.edges, ...lines] },
    pinned: [...new Set([...(stored.pinned ?? []), ...(copy.pinned ?? []), ...roots])],
    ...(stored.sized || copy.sized ? { sized: [...(stored.sized ?? []), ...(copy.sized ?? [])] } : {}),
    ...(Object.keys(folds).length ? { folds } : {}),
  };
  const next: Sidecar = { ...sidecar, views: { ...views, [viewId]: merged } };

  // When the drawing has all there is to show, it is used as it is: the frame around the copy grows, and nothing else changes.
  const graph = buildViewGraph(diagram, viewId, stored.lines === 'grouped');
  const shown = measureView(graph, written.file, merged.view);
  const at = new Map(merged.view.nodes.map((n) => [n.id, n]));
  const drawn = new Map(merged.view.edges.map((e) => [e.id, e]));
  if (!shown || !shown.nodes.every((n) => at.has(n.id)) || !shown.edges.every((e) => drawn.has(e.id))) return next;
  const all = new Map(shown.nodes.map((n) => [n.id, { ...n, ...at.get(n.id)!, ports: n.ports }]));
  const edges = shown.edges.map((e) => drawn.get(e.id)!);
  const whole = { ...merged, view: { ...merged.view, nodes: [...all.values()], edges } };
  const done = finish(next, viewId, whole, all, edges, new Set(), { pinned: roots }, false, new Set(drawn.keys()));
  const result = done.views[viewId]!;
  done.views[viewId] = { ...result, hash: structureHash(graph), view: keepOrder(result.view, stored.view.order) };
  return done;
}
