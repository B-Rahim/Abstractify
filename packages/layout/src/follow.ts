/**
 * Keeping a hand-made layout when a diagram's text changes by other means than
 * a canvas edit: typed in the text panel, changed on disk, or changed through
 * a module that another file defines. A canvas edit says which ids it changed
 * (core's id deltas); here they are worked out from the diagram before and
 * after. What disappears is remembered for a while, so a line cut and pasted
 * back, or a connection whose end was renamed a moment earlier, comes back as
 * it was drawn (ADR-0021).
 */
import { withDefinitions, type Diagram, type Element } from '@abstractify/core';
import { applyIdDeltas } from './edit.js';
import type { Sidecar, SidecarView } from './index.js';
import type { ViewEdge, ViewNode } from './types.js';

interface LostNode {
  node: ViewNode;
  /** Its place in its frame. */
  dx: number;
  dy: number;
  pinned: boolean;
  sized: boolean;
}
interface LostEdge {
  edge: ViewEdge;
  /** Where its source stood, so its bends can move along. */
  at: { x: number; y: number };
}
/** What the text no longer has, by view. */
export interface Lost {
  nodes: Record<string, Record<string, LostNode>>;
  edges: Record<string, Record<string, LostEdge>>;
  views: Record<string, SidecarView>;
}
export const nothingLost = (): Lost => ({ nodes: {}, edges: {}, views: {} });

/**
 * Which elements and connections got another id between two versions of a
 * diagram. A part that is gone and a new one of the same kind and label in the
 * same place in the tree are one and the same; so are the only one gone and
 * the only one new there, when their kind is the same.
 */
export function inferDeltas(before: Diagram, after: Diagram): { ids: Record<string, string>; connections: Record<string, string> } {
  const was = withDefinitions(before);
  const now = withDefinitions(after);
  const ids: Record<string, string> = {};
  const visit = (olds: Element[], news: Element[], moved: boolean) => {
    const byId = new Map(news.map((e) => [e.id, e]));
    const pairs: [Element, Element][] = [];
    const gone: Element[] = [];
    for (const o of olds) {
      const n = byId.get(o.id);
      if (n) (pairs.push([o, n]), byId.delete(o.id));
      else gone.push(o);
    }
    const fresh = [...byId.values()];
    const unnamed = (e: Element) => e.label === e.id;
    const alone = gone.length === 1 && fresh.length === 1;
    for (const o of gone) {
      const same = fresh.filter((n) => n.kind === o.kind && !!n.definition === !!o.definition);
      const n = same.find((x) => x.label === o.label || (unnamed(x) && unnamed(o))) ?? (alone ? same[0] : undefined);
      if (!n) continue;
      fresh.splice(fresh.indexOf(n), 1);
      pairs.push([o, n]);
      ids[o.path] = n.path;
    }
    for (const [o, n] of pairs) {
      // Under a renamed container its parts are mapped with it; only their own changes are added.
      if (moved && o.id !== n.id) ids[o.path] = n.path;
      visit(o.children, n.children, moved || o.id !== n.id);
    }
  };
  visit(was.elements, now.elements, false);
  const connections: Record<string, string> = {};
  const map = pathMap(ids);
  const had = new Set(was.connections.map((c) => c.id));
  const has = new Set(now.connections.map((c) => c.id));
  const open = now.connections.filter((c) => !had.has(c.id));
  for (const c of was.connections) {
    if (has.has(c.id) || !open.length) continue;
    const ends = open.filter((n) => n.from.path === map(c.from.path) && n.to.path === map(c.to.path) && n.from.port === c.from.port && n.to.port === c.to.port);
    const n = ends.find((x) => x.label === c.label) ?? ends[0];
    if (!n) continue;
    open.splice(open.indexOf(n), 1);
    connections[c.id] = n.id;
  }
  return { ids, connections };
}

/** Maps a path through renames, those of the containers around it included. */
function pathMap(ids: Record<string, string>): (p: string) => string {
  const keys = Object.keys(ids).sort((a, b) => b.length - a.length);
  return (p) => {
    const k = keys.find((x) => p === x || p.startsWith(x + '.'));
    return k === undefined ? p : ids[k]! + p.slice(k.length);
  };
}

/** The layout for `after`, from the one for `before`; `lost` is what earlier versions had. */
export function followText(sidecar: Sidecar, lost: Lost, before: Diagram, after: Diagram): { sidecar: Sidecar; lost: Lost } {
  const { ids, connections } = inferDeltas(before, after);
  const map = pathMap(ids);
  const any = Object.keys(ids).length + Object.keys(connections).length > 0;
  let sc = any ? applyIdDeltas(sidecar, ids, connections) : sidecar;
  const now = withDefinitions(after);
  const elements = new Set<string>();
  const walk = (es: Element[]) => es.forEach((e) => (elements.add(e.path), walk(e.children)));
  walk(now.elements);
  const conns = new Map(now.connections.map((c) => [c.id, c]));

  const kept = nothingLost();
  const mapNode = (n: ViewNode): ViewNode => ({ ...n, id: map(n.id), ...(n.element ? { element: map(n.element) } : {}), ...(n.parent ? { parent: map(n.parent) } : {}) });
  for (const [v, all] of Object.entries(lost.nodes)) for (const n of Object.values(all)) (kept.nodes[map(v)] ??= {})[map(n.node.id)] = { ...n, node: mapNode(n.node) };
  for (const [v, all] of Object.entries(lost.edges)) for (const [id, e] of Object.entries(all)) (kept.edges[map(v)] ??= {})[id] = { ...e, edge: { ...e.edge, source: map(e.edge.source), target: map(e.edge.target) } };
  for (const [v, view] of Object.entries(lost.views)) kept.views[map(v)] = view;

  // What this version no longer has.
  for (const [vid, v] of Object.entries(sc.views)) {
    if (vid && !elements.has(vid)) {
      kept.views[vid] = v;
      continue;
    }
    const at = new Map(v.view.nodes.map((n) => [n.id, n]));
    for (const n of v.view.nodes) {
      if (n.id !== n.element || elements.has(n.id)) continue;
      const p = n.parent ? at.get(n.parent) : undefined;
      (kept.nodes[vid] ??= {})[n.id] = { node: n, dx: n.x - (p?.x ?? 0), dy: n.y - (p?.y ?? 0), pinned: !!v.pinned?.includes(n.id), sized: !!v.sized?.includes(n.id) };
    }
    for (const e of v.view.edges) {
      const s = at.get(e.source);
      if (s && !conns.has(e.connection)) (kept.edges[vid] ??= {})[e.id] = { edge: e, at: { x: s.x, y: s.y } };
    }
  }

  // What came back, put where it was.
  const views = { ...sc.views };
  let changed = false;
  for (const [vid, v] of Object.entries(kept.views)) {
    if (!elements.has(vid)) continue;
    if (!views[vid]) (views[vid] = v), (changed = true);
    delete kept.views[vid];
  }
  for (const [vid, v] of Object.entries(views)) {
    const nodes = [...v.view.nodes];
    const at = new Map(nodes.map((n) => [n.id, n]));
    const pinned = [...(v.pinned ?? [])];
    const sized = [...(v.sized ?? [])];
    const back = Object.values(kept.nodes[vid] ?? {}).filter((l) => elements.has(l.node.id)).sort((a, b) => a.node.id.split('.').length - b.node.id.split('.').length);
    let touched = false;
    for (const l of back) {
      delete kept.nodes[vid]![l.node.id];
      const p = l.node.parent ? at.get(l.node.parent) : undefined;
      if (at.has(l.node.id) || (l.node.parent && !p)) continue;
      const n = { ...l.node, x: (p?.x ?? 0) + l.dx, y: (p?.y ?? 0) + l.dy, ports: l.node.ports.map((q) => ({ ...q, x: q.x - l.node.x + (p?.x ?? 0) + l.dx, y: q.y - l.node.y + (p?.y ?? 0) + l.dy })) };
      nodes.push(n);
      at.set(n.id, n);
      if (l.pinned) pinned.push(n.id);
      if (l.sized) sized.push(n.id);
      touched = true;
    }
    const edges = [...v.view.edges];
    const drawn = new Set(edges.map((e) => e.connection));
    const missing = [...conns.values()].filter((c) => !drawn.has(c.id));
    for (const [id, l] of Object.entries(kept.edges[vid] ?? {})) {
      const c = missing.find((x) => x.id === l.edge.connection) ?? missing.find((x) => x.from.path === l.edge.source && x.to.path === l.edge.target);
      const s = at.get(l.edge.source);
      if (!c || !s || !at.has(l.edge.target)) continue;
      missing.splice(missing.indexOf(c), 1);
      delete kept.edges[vid]![id];
      const [dx, dy] = [s.x - l.at.x, s.y - l.at.y];
      // Without points: drawn again, through its bends and fixed ends.
      edges.push({ ...l.edge, id: c.id, connection: c.id, points: [], ...(l.edge.bends ? { bends: l.edge.bends.map((b) => ({ x: b.x + dx, y: b.y + dy })) } : {}) });
      touched = true;
    }
    if (!touched) continue;
    changed = true;
    views[vid] = { ...v, hash: '', view: { ...v.view, nodes, edges }, ...(pinned.length ? { pinned } : {}), ...(sized.length ? { sized } : {}) };
  }
  if (changed) sc = { ...sc, views };
  return { sidecar: sc, lost: kept };
}

type Rect = { x: number; y: number; width: number; height: number };
const sameRect = (a: Rect | undefined, b: Rect | undefined) => !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * `mine` with what `theirs` changed since `base`: used to take back one's own
 * change while keeping someone else's. Nodes and lines they added, moved or
 * reshaped are theirs; the rest is mine.
 * With `added`, only what they added.
 */
export function mergeLayouts(base: Sidecar | undefined, mine: Sidecar, theirs: Sidecar, added = false): Sidecar {
  const views: Record<string, SidecarView> = { ...mine.views };
  for (const [vid, t] of Object.entries(theirs.views)) {
    const m = mine.views[vid];
    if (!m) {
      views[vid] = t;
      continue;
    }
    const b = base?.views[vid];
    const index = (v: SidecarView | undefined) => new Map(v?.view.nodes.map((n) => [n.id, n]) ?? []);
    const [bn, mn] = [index(b), index(m)];
    const took = new Set(t.view.nodes.filter((n) => (mn.has(n.id) ? !added && !sameRect(n, mn.get(n.id)) && !sameRect(n, bn.get(n.id)) : !bn.has(n.id))).map((n) => n.id));
    const shape = (e: ViewEdge | undefined) => JSON.stringify([e?.sourceAnchor, e?.targetAnchor, e?.bends]);
    const [be, me] = [b, m].map((v) => new Map(v?.view.edges.map((e) => [e.id, e]) ?? [])) as [Map<string, ViewEdge>, Map<string, ViewEdge>];
    const lines = new Map(t.view.edges.filter((e) => (me.has(e.id) ? !added && shape(e) !== shape(be.get(e.id)) : !be.has(e.id))).map((e) => [e.id, e]));
    const arrows = !added && JSON.stringify(t.view.arrows) !== JSON.stringify(b?.view.arrows) ? t.view.arrows : m.view.arrows;
    if (!took.size && !lines.size && arrows === m.view.arrows) continue;
    const tn = index(t);
    const nodes = [...m.view.nodes.map((n) => (took.has(n.id) ? tn.get(n.id)! : n)), ...t.view.nodes.filter((n) => took.has(n.id) && !mn.has(n.id))];
    const edges = [...m.view.edges.map((e) => lines.get(e.id) ?? e), ...[...lines.values()].filter((e) => !me.has(e.id))].map((e) => (lines.has(e.id) || took.has(e.source) || took.has(e.target) ? { ...e, points: [] } : e));
    const pick = (mineIds: string[] | undefined, theirIds: string[] | undefined) => [...(mineIds ?? []).filter((id) => !took.has(id)), ...(theirIds ?? []).filter((id) => took.has(id))];
    const { arrows: _, ...view } = m.view;
    views[vid] = { ...m, hash: '', view: { ...view, nodes, edges, ...(arrows ? { arrows } : {}) }, pinned: pick(m.pinned, t.pinned), sized: pick(m.sized, t.sized) };
  }
  // The presentation's setup is one thing: theirs if only they changed it.
  const same = JSON.stringify(mine.present) === JSON.stringify(base?.present);
  const present = !added && same ? theirs.present : mine.present;
  const { present: _, ...rest } = mine;
  return { ...rest, views, ...(present ? { present } : {}) };
}
