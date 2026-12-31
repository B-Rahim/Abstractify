import { findElement, withDefinitions, type Diagram } from '@abstractify/core';
import { isSequence, layoutSequence } from './sequence.js';
import { layoutGraph, leafSize, roundNodes } from './elk.js';
import type { ShowSetup, View } from './types.js';
import { structureHash } from './hash.js';
import { measureView } from './measure-view.js';
import { reconcile, withoutKinks } from './reconcile.js';
import { applyFolds, hiddenIds, pruneFolds, rememberFolds, type Fold, type KeptRoute } from './fold.js';
import { fitArrows } from './arrows.js';
import { keepOrder } from './order.js';
import { followPortWays } from './port-ways.js';
import { clearTitles, labelsOnLines, simplerLines } from './simpler.js';
import { buildViewGraph, crowded, viewIds, type ViewGraph } from './views.js';

export * from './types.js';
export { buildViewGraph, viewIds } from './views.js';
export { followText, mergeLayouts, nothingLost, type Lost } from './follow.js';
import { connectionPoints } from './points.js';
export { connectionPoints };
export { routeEdges, type Point, type Rect, type RouteRequest } from './route.js';

/**
 * The layout sidecar, stored next to each diagram as `<name>.layout.json`
 * (ADR-0001). It keeps every view's geometry, keyed by a hash of the view's
 * structure: while the structure is unchanged the stored view is used as is.
 * When it changed, the view is reconciled (ADR-0021): what was there keeps its
 * place, new things are placed around it. `pinned` lists the nodes a human
 * placed; those never move relative to their frame.
 */
export interface Sidecar {
  version: 2;
  views: Record<string, SidecarView>;
  /** The page's presentation, once the author changed it (ADR-0053). */
  present?: ShowSetup;
}

export interface SidecarView {
  hash: string;
  view: View;
  pinned?: string[];
  /** Nodes whose size a human set (resized): reconcile keeps it instead of measuring. */
  sized?: string[];
  /** Containers that were opened or closed in place, and what that moved (ADR-0032). */
  folds?: Record<string, Fold>;
  /** Lines as they were before a container was opened or closed, to draw them so again. */
  routes?: KeptRoute[];
  /** Laid out as a flowchart (ADR-0041). */
  flow?: true;
  /** Its lines were made simpler (ADR-0046): done once for a view an older version stored, so no edit changes a line it does not touch. 2: its labels are on their lines too (ADR-0047). 3: and no line runs through a frame's name that has a way past it (ADR-0050). 4: and the names of outside parts fit in their boxes. */
  simpler?: true | 2 | 3 | 4;
  /** One line between two boxes, or every line (ADR-0048). Decided when the page is first laid out; after that only by the user. */
  lines?: 'grouped' | 'all';
  /** The page as it was drawn the other way, for when the user goes back to it. */
  other?: SidecarView;
}

/** Nothing on it was placed, sized or shaped by hand. */
const untouched = (v: SidecarView) =>
  !v.pinned?.length && !v.sized?.length && !v.folds && !v.view.arrows?.length && !v.view.order?.length && !v.view.edges.some((e) => e.bends || e.sourceAnchor || e.targetAnchor);

/** What older versions stored; read, and upgraded on the next write. */
interface SidecarV1 {
  version: 1;
  views: Record<string, { hash: string; view: View }>;
}

export function emptySidecar(): Sidecar {
  return { version: 2, views: {} };
}

/** Reads any sidecar version; anything unknown is treated as empty. Kinks that older versions left in shaped routes go (ADR-0024). */
export function upgradeSidecar(s: Sidecar | SidecarV1 | undefined | null): Sidecar {
  if (s?.version === 2 && s.views) {
    let changed = false;
    const views = Object.entries(s.views).map(([k, v]): [string, SidecarView] => {
      const edges = v.view?.edges?.map(withoutKinks);
      if (!edges || edges.every((e, i) => e === v.view.edges[i])) return [k, v];
      changed = true;
      return [k, { ...v, view: { ...v.view, edges } }];
    });
    return changed ? { ...s, views: Object.fromEntries(views) } : s;
  }
  if (s?.version === 1 && s.views) return { version: 2, views: Object.fromEntries(Object.entries(s.views).map(([k, v]) => [k, { hash: v.hash, view: v.view }])) };
  return emptySidecar();
}

export interface DiagramLayout {
  views: View[];
  sidecar: Sidecar;
  /** Views whose structure changed and that were reconciled or laid out afresh. */
  relaidOut: string[];
  /** Per view: pinned nodes that overlap and could not be separated. */
  conflicts: Record<string, [string, string][]>;
}

/**
 * `redraw`: the text was changed outside the editor (an agent, git). A changed
 * view on which nothing was placed by hand is then laid out afresh: its places
 * were ours, made for the old text (ADR-0049). Otherwise every place is kept.
 * `only`: just this view.
 */
export async function layoutDiagram(written: Diagram, previous?: Sidecar | SidecarV1, { redraw = false, only }: { redraw?: boolean; only?: string } = {}): Promise<DiagramLayout> {
  // The modules defined in the file are laid out with it, each in its own view.
  const diagram = withDefinitions(written);
  const prev = upgradeSidecar(previous);
  const sidecar = emptySidecar();
  if (prev.present) sidecar.present = prev.present;
  const views: View[] = [];
  const relaidOut: string[] = [];
  const conflicts: Record<string, [string, string][]> = {};
  for (const id of only === undefined ? viewIds(diagram) : [only]) {
    // A sequence is laid out by time, from its text, every time (ADR-0027): nothing in it is placed by hand.
    if (id && isSequence(findElement(diagram.elements, id))) {
      const view = layoutSequence(diagram, id);
      views.push(view);
      sidecar.views[id] = { hash: 'sequence', view };
      continue;
    }
    let graph = buildViewGraph(diagram, id);
    let stored = prev.views[id];
    let other = stored?.other;
    // Which way the user chose to have its lines drawn; without a choice it is decided again with the new drawing.
    let chosen = stored?.lines;
    if (redraw && stored && untouched(stored) && stored.hash !== structureHash(stored.lines === 'grouped' ? buildViewGraph(diagram, id, true) : graph)) {
      if (!other) chosen = undefined;
      stored = undefined;
    }
    // A crowded page gets one line between two boxes, once: a page drawn by hand, or that grows later, stays as it is (ADR-0048).
    const lines = graph.flow ? 'all' : (chosen ?? ((!stored || untouched(stored)) && crowded(diagram, id, graph) ? 'grouped' : 'all'));
    if (lines === 'grouped') {
      graph = buildViewGraph(diagram, id, true);
      if (stored && !stored.lines) (other = { ...stored, lines: 'all' }), (stored = undefined);
    }
    const hash = structureHash(graph);
    // A page that became a flowchart is arranged as one, unless something on it was placed by hand.
    let old = stored && graph.flow && !stored.flow && !stored.pinned?.length ? undefined : stored;
    if (old && old.hash !== hash) old = followPortWays(old, graph);
    let view: View;
    let pinned = old?.pinned ?? [];
    let sized = old?.sized ?? [];
    let folds = old?.folds;
    let routes = old?.routes;
    const wider = old && old.hash === hash && old.simpler !== 4 ? withWiderStubs(old, graph, diagram.file) : undefined;
    if (old && old.hash === hash) {
      view = wider ?? old.view;
    } else {
      let elk: Promise<View> | undefined;
      const arranged = () => (elk ??= layoutGraph(graph, diagram.file));
      // Containers opened or closed in place: their neighbours make room, or go back, first (ADR-0032).
      const folded = old && (await applyFolds(old, graph, arranged));
      const from = folded?.entry ?? old;
      // Sizes without ELK when possible; ELK when something needs arranging.
      const fresh = (from && measureView(graph, diagram.file, from.view)) || (await arranged());
      if (old && from) {
        const r = reconcile(from.view, new Set(pinned), graph, fresh, new Set(sized), folded?.force);
        // Lines were drawn again around what opened: past the names of frames too (ADR-0050).
        view = folded ? clearTitles(r.view, roundNodes(graph)) : r.view;
        if (folded) ({ folds, routes } = rememberFolds(old, folded, view, r.pushed));
        if (r.conflicts.length) conflicts[id] = r.conflicts;
      } else {
        view = fresh;
      }
      folds = pruneFolds(folds, view);
      // What a closed container hides keeps its pins for when it opens again.
      const ids = new Set([...view.nodes.map((n) => n.id), ...hiddenIds(folds)]);
      pinned = pinned.filter((p) => ids.has(p));
      sized = sized.filter((p) => ids.has(p));
      relaidOut.push(id);
    }
    if (old && !old.simpler) view = simplerLines(view, roundNodes(graph));
    else if (old && old.simpler !== 3 && old.simpler !== 4) view = clearTitles(old.simpler === 2 ? view : labelsOnLines(view), roundNodes(graph));
    // Loose arrows are drawings, not structure: they carry over, their attached ends following the nodes.
    if (old?.view.arrows?.length && view !== old.view) view = { ...view, arrows: old.view.arrows };
    // So is the draw order, for the nodes still there.
    if (view !== old?.view) view = keepOrder(view, old?.view.order);
    view = fitArrows(view);
    // A layout copied from another file (a duplicated page, a template's) names that one.
    if (view.diagram !== diagram.file) view = { ...view, diagram: diagram.file };
    view = withShapes(view, graph);
    views.push(view);
    sidecar.views[id] = { hash, view, ...(pinned.length ? { pinned } : {}), ...(sized.length ? { sized } : {}), ...(folds ? { folds } : {}), ...(routes?.length ? { routes } : {}), ...(graph.flow ? { flow: true as const } : {}), simpler: 4, lines, ...(other ? { other } : {}) };
  }
  return { views, sidecar, relaidOut, conflicts };
}

/** `view` with each node's shape, where it has other connection points than a rectangle: the router keeps to them. */
function withShapes(view: View, graph: ViewGraph): View {
  const shapes = new Map<string, string>();
  const rect = JSON.stringify(connectionPoints('rectangle'));
  const collect = (n: ViewGraph['roots'][number]) => {
    if (n.role === 'element' && n.element && JSON.stringify(connectionPoints(n.element.shape)) !== rect) shapes.set(n.id, n.element.shape);
    n.children.forEach(collect);
  };
  graph.roots.forEach(collect);
  if (view.nodes.every((n) => n.shape === shapes.get(n.id))) return view;
  return { ...view, nodes: view.nodes.map(({ shape: _, ...n }) => ({ ...n, ...(shapes.has(n.id) ? { shape: shapes.get(n.id)! } : {}) })) };
}

/** A stored view whose outside parts are too narrow for their names, with them wide enough; the rest makes room only where it has to. */
function withWiderStubs(old: SidecarView, graph: ViewGraph, file: string): View | undefined {
  const width = new Map(graph.roots.filter((n) => n.role === 'stub').map((n) => [n.id, leafSize(n).width]));
  if (!old.view.nodes.some((n) => (width.get(n.id) ?? 0) > n.width)) return undefined;
  const fresh = measureView(graph, file, old.view);
  // Only they change: any other box keeps the size it is stored with, as measuring it again could move it.
  return fresh && reconcile(old.view, new Set(old.pinned), graph, fresh, new Set(old.view.nodes.filter((n) => n.role !== 'stub').map((n) => n.id))).view;
}

/**
 * Lays one view out afresh and forgets its pins ("Arrange page").
 * The next `layoutDiagram` reuses the result.
 */
export async function relayoutView(written: Diagram, sidecar: Sidecar, viewId: string): Promise<Sidecar> {
  const old = sidecar.views[viewId];
  const graph = buildViewGraph(withDefinitions(written), viewId, old?.lines === 'grouped');
  // A size, the draw order and loose arrows are choices, not positions: they stay.
  const byId = new Map(old?.view.nodes.map((n) => [n.id, n]) ?? []);
  const sized = new Set<string>();
  const keepSize = (n: ViewGraph['roots'][number]) => {
    const was = byId.get(n.id);
    if (was && was.role === n.role && n.role === 'element' && old?.sized?.includes(n.id)) {
      n.size = { width: was.width, height: was.height };
      sized.add(n.id);
    }
    n.children.forEach(keepSize);
  };
  graph.roots.forEach(keepSize);
  let view = keepOrder(await layoutGraph(graph, written.file), old?.view.order);
  if (old?.view.arrows?.length) view = { ...view, arrows: old.view.arrows };
  view = fitArrows(view);
  return { ...sidecar, views: { ...sidecar.views, [viewId]: { hash: structureHash(graph), view, ...(sized.size ? { sized: [...sized] } : {}), ...(graph.flow ? { flow: true as const } : {}), simpler: 4, ...(old?.lines ? { lines: old.lines } : {}), ...(old?.other ? { other: old.other } : {}) } } };
}

/**
 * Draws a page with one line between two boxes, or with every line
 * (ADR-0048). Only the lines change: every box stays where it is. A line shaped
 * by hand the other way comes back if its boxes have not moved since.
 */
export async function setLines(written: Diagram, sidecar: Sidecar, viewId: string, lines: 'grouped' | 'all'): Promise<Sidecar> {
  const entry = sidecar.views[viewId];
  if (!entry || (entry.lines ?? 'all') === lines) return sidecar;
  const { other, routes: _, ...now } = entry;
  const graph = buildViewGraph(withDefinitions(written), viewId, lines === 'grouped');
  const measured = measureView(graph, written.file, now.view) ?? (await layoutGraph(graph, written.file));
  const here = new Map(now.view.nodes.map((n) => [n.id, n]));
  // A box never shrinks in the switch; one that now names the ports lines enter by may grow.
  const fresh: View = {
    ...measured,
    nodes: measured.nodes.map((n) => {
      const was = here.get(n.id);
      return was ? { ...n, width: Math.max(n.width, was.width), height: Math.max(n.height, was.height) } : n;
    }),
  };
  // A line that stands for one connection both ways is the same line: it stays as it is.
  // The others are taken from the other drawing, where it still fits.
  const single = now.view.edges.filter((e) => !e.connections && graph.edges.some((g) => g.id === e.id && !g.connections));
  const stayed = (id: string) => {
    const a = here.get(id);
    const b = other?.view.nodes.find((n) => n.id === id);
    return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  };
  const had = (other?.view.edges ?? []).filter((e) => !single.some((s) => s.id === e.id) && stayed(e.source) && stayed(e.target));
  // Outside parts are other boxes each way (ADR-0048): those not here now go where they were.
  const before: View = { ...now.view, nodes: [...now.view.nodes, ...(other?.view.nodes.filter((n) => !here.has(n.id)) ?? [])], edges: [...single, ...had] };
  let view = keepOrder(reconcile(before, new Set(here.keys()), graph, fresh, new Set(now.sized)).view, now.view.order);
  if (now.view.arrows?.length) view = { ...view, arrows: now.view.arrows };
  const next: SidecarView = { ...now, hash: structureHash(graph), view: fitArrows(view), simpler: 4, lines, other: { ...now, lines: lines === 'all' ? 'grouped' : 'all' } };
  return { ...sidecar, views: { ...sidecar.views, [viewId]: next } };
}

export { crowded } from './views.js';
export { lockEnds, moveNodes, resizeNode, setAnchor, setBends, applyIdDeltas, type NodeMove } from './edit.js';
export { drawingOf, pasteDrawing, type Drawing } from './paste.js';
export { anchorPoint, anchorable } from './reconcile.js';
export { addArrow, fitArrows, moveArrow, removeArrows, setArrowEnd, setArrowLook } from './arrows.js';
export { paintOrder, reorderNodes, type OrderChange } from './order.js';
export { arrangeMoves, TIDY_GAP, type Arrange } from './arrange.js';

export { isSequence, layoutSequence } from './sequence.js';
export type { SequenceDecor } from './types.js';
export { buildBundle, viewKey, type ViewerBundle, type ElementInfo, type ConnectionInfo } from './bundle.js';
export { addExpansions, expansionOf, toggleExpanded, type Expansion, type Expansions } from './expand.js';
