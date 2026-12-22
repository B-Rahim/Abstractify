import { key, type View, type ViewerBundle, type ViewNode } from './data';

/** One stop of a presentation: a whole level, a shape in it, or a sequence's message. */
export interface Step {
  view: string;
  node?: string;
  edge?: string;
}

export const stepKey = (s: Step): string => `${s.view}|${s.node ?? ''}|${s.edge ?? ''}`;

/**
 * The stops of a page's presentation (ADR-0031). A level is shown whole, then
 * shape by shape; a shape with contents is followed by the stops inside it.
 */
export function presentationSteps(bundle: ViewerBundle, file: string): Step[] {
  const steps: Step[] = [];
  const viewOf = (id: string): View | undefined => bundle.views[key(file, id)];
  /** Modules already gone into: their other instances hold the same parts. */
  const shown = new Set<string>();

  const level = (view: View) => {
    // By id: the page of a file of modules lists a module twice.
    const own = [...new Map(view.nodes.map((n) => [n.id, n])).values()].filter((n) => n.role !== 'stub' && n.id !== view.id);
    if (!own.length) return;
    steps.push({ view: view.id });
    if (view.sequence) return messages(view, own);
    // A drill-in view draws its container as a frame around everything.
    group(view, own, view.nodes.some((n) => n.id === view.id) ? view.id : undefined);
  };

  const group = (view: View, own: ViewNode[], parent: string | undefined) => {
    for (const n of flowOrder(view, own.filter((x) => x.parent === parent))) {
      steps.push({ view: view.id, node: n.id });
      // An open frame's contents are on this level already.
      if (n.role === 'frame') {
        group(view, own, n.id);
        continue;
      }
      const inside = n.drillable ? viewOf(n.id) : undefined;
      if (!inside) continue;
      const module = bundle.elements[key(file, n.element ?? n.id)]?.instanceOf;
      if (module && shown.has(module)) continue;
      if (module) shown.add(module);
      level(inside);
    }
  };

  /** A sequence is told in time: its messages and notes, top to bottom. */
  const messages = (view: View, own: ViewNode[]) => {
    const heads = new Set(view.nodes.filter((n) => n.lifeline).map((n) => n.id));
    const stops = [
      ...view.edges.filter((e) => heads.has(e.source) && heads.has(e.target)).map((e) => ({ y: e.points[0]?.y ?? 0, step: { view: view.id, edge: e.id } as Step })),
      ...own.filter((n) => !n.lifeline).map((n) => ({ y: n.y, step: { view: view.id, node: n.id } as Step })),
    ];
    steps.push(...stops.sort((a, b) => a.y - b.y).map((s) => s.step));
  };

  const top = viewOf('');
  if (!top) return steps;
  // A page that is one closed block (a sequence page) starts inside it, as the editor opens it.
  const only = new Set(top.nodes.map((n) => n.id)).size === 1 && top.nodes[0]!.role === 'block' ? viewOf(top.nodes[0]!.id) : undefined;
  level(only?.nodes.length ? only : top);
  return steps;
}

/** Top to bottom, and left to right within a row. */
function readingOrder(nodes: ViewNode[]): ViewNode[] {
  const middle = (n: ViewNode) => n.y + n.height / 2;
  const rows: ViewNode[][] = [];
  for (const n of [...nodes].sort((a, b) => middle(a) - middle(b))) {
    const first = rows.at(-1)?.[0];
    if (first && middle(n) <= first.y + first.height) rows.at(-1)!.push(n);
    else rows.push([n]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x || a.y - b.y));
}

/**
 * Shapes of one group in the order their arrows tell: a shape after everything
 * that leads to it, a chain in one piece, a loop entered where it is reached.
 * Where arrows don't decide, the reading order does.
 */
function flowOrder(view: View, nodes: ViewNode[]): ViewNode[] {
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const members = new Set(nodes.map((n) => n.id));
  /** The group's shape an edge's end is in: the shape itself, or a frame around it. */
  const memberOf = (id: string): string | undefined => {
    for (let n = byId.get(id); n; n = n.parent ? byId.get(n.parent) : undefined) if (members.has(n.id)) return n.id;
    return undefined;
  };
  const reading = readingOrder(nodes);
  const next = new Map(reading.map((n) => [n.id, new Set<string>()]));
  const incoming = new Set<string>();
  for (const e of view.edges) {
    const a = memberOf(e.source);
    const b = memberOf(e.target);
    if (e.direction !== 'forward' || !a || !b || a === b) continue;
    next.get(a)!.add(b);
    incoming.add(b);
  }

  // Leave out the arrows that lead back (loops), walking from where the flow starts.
  const waits = new Map(reading.map((n) => [n.id, 0]));
  const onward = new Map(reading.map((n) => [n.id, [] as string[]]));
  const state = new Map<string, 'open' | 'done'>();
  const walk = (id: string) => {
    state.set(id, 'open');
    for (const { id: to } of reading) {
      if (!next.get(id)!.has(to) || state.get(to) === 'open') continue;
      onward.get(id)!.push(to);
      waits.set(to, waits.get(to)! + 1);
      if (!state.has(to)) walk(to);
    }
    state.set(id, 'done');
  };
  for (const n of [...reading.filter((x) => !incoming.has(x.id)), ...reading]) if (!state.has(n.id)) walk(n.id);

  const told: string[] = [];
  const done = new Set<string>();
  const ready = (id: string) => !done.has(id) && waits.get(id) === 0;
  while (told.length < reading.length) {
    // Go on from the last shape told that leads somewhere, else start the next chain.
    let id: string | undefined;
    for (let i = told.length - 1; i >= 0 && !id; i--) id = onward.get(told[i]!)!.find(ready);
    id ??= reading.find((n) => ready(n.id))!.id;
    told.push(id);
    done.add(id);
    for (const to of onward.get(id)!) waits.set(to, waits.get(to)! - 1);
  }
  return told.map((id) => byId.get(id)!);
}
