import { key, type ShowSetup, type View, type ViewerBundle, type ViewNode } from './data';

/** One stop of a presentation: a whole level, a shape in it, or a sequence's message. */
export interface Step {
  view: string;
  node?: string;
  edge?: string;
}

export const stepKey = (s: Step): string => `${s.view}|${s.node ?? ''}|${s.edge ?? ''}`;

/** A step with what is inside it: a level opened from it, or a frame's contents. */
interface Branch {
  step: Step;
  /** A level shown whole: it stays first among its level's steps. */
  whole?: true;
  inside: Branch[];
}

/**
 * The steps of a page in their automatic order (ADR-0031). A level is shown
 * whole, then shape by shape; a shape with contents holds the steps inside it.
 */
function stepTree(bundle: ViewerBundle, file: string): Branch[] {
  const viewOf = (id: string): View | undefined => bundle.views[key(file, id)];
  /** Modules already gone into: their other instances hold the same parts. */
  const shown = new Set<string>();

  const level = (view: View): Branch[] => {
    // By id: the page of a file of modules lists a module twice.
    const own = [...new Map(view.nodes.map((n) => [n.id, n])).values()].filter((n) => n.role !== 'stub' && n.id !== view.id);
    if (!own.length) return [];
    const whole: Branch = { step: { view: view.id }, whole: true, inside: [] };
    if (view.sequence) return [whole, ...messages(view, own)];
    // A drill-in view draws its container as a frame around everything.
    return [whole, ...group(view, own, view.nodes.some((n) => n.id === view.id) ? view.id : undefined)];
  };

  const group = (view: View, own: ViewNode[], parent: string | undefined): Branch[] =>
    flowOrder(view, own.filter((x) => x.parent === parent)).map((n) => {
      const branch: Branch = { step: { view: view.id, node: n.id }, inside: [] };
      // An open frame's contents are on this level already.
      if (n.role === 'frame') return { ...branch, inside: group(view, own, n.id) };
      const inside = n.drillable ? viewOf(n.id) : undefined;
      if (!inside) return branch;
      const module = bundle.elements[key(file, n.element ?? n.id)]?.instanceOf;
      if (module && shown.has(module)) return branch;
      if (module) shown.add(module);
      return { ...branch, inside: level(inside) };
    });

  /** A sequence is told in time: its messages and notes, top to bottom. */
  const messages = (view: View, own: ViewNode[]): Branch[] => {
    const heads = new Set(view.nodes.filter((n) => n.lifeline).map((n) => n.id));
    const stops = [
      ...view.edges.filter((e) => heads.has(e.source) && heads.has(e.target)).map((e) => ({ y: e.points[0]?.y ?? 0, step: { view: view.id, edge: e.id } as Step })),
      ...own.filter((n) => !n.lifeline).map((n) => ({ y: n.y, step: { view: view.id, node: n.id } as Step })),
    ];
    return stops.sort((a, b) => a.y - b.y).map((s) => ({ step: s.step, inside: [] }));
  };

  const top = viewOf('');
  if (!top) return [];
  // A page that is one closed block (a sequence page) starts inside it, as the editor opens it.
  const only = new Set(top.nodes.map((n) => n.id)).size === 1 && top.nodes[0]!.role === 'block' ? viewOf(top.nodes[0]!.id) : undefined;
  return level(only?.nodes.length ? only : top);
}

/**
 * The steps of one group in the chosen order. A step the order does not name (a
 * shape added since) comes after the one it follows automatically.
 */
function inOrder(group: Branch[], at: ReadonlyMap<string, number>): Branch[] {
  const whole = group.filter((b) => b.whole);
  const rest = group.filter((b) => !b.whole);
  const rank = (b: Branch) => at.get(stepKey(b.step));
  const out = rest.filter((b) => rank(b) !== undefined).sort((a, b) => rank(a)! - rank(b)!);
  rest.forEach((b, i) => {
    if (rank(b) === undefined) out.splice(i ? out.indexOf(rest[i - 1]!) + 1 : 0, 0, b);
  });
  return [...whole, ...out];
}

/** A row of the list of steps: every step of the page, as it is set up. */
export interface StepRow {
  key: string;
  step: Step;
  /** How many steps it is inside of. */
  depth: number;
  /** The key of the step it is inside of: it moves among that one's steps. */
  parent: string;
  /** A level shown whole. */
  whole?: true;
  /** Left out by its own tick, and by that of a step around it. */
  skipped: boolean;
  hidden: boolean;
  /** Shown with the step before, and whether it can be: both on one level, side by side. */
  joined: boolean;
  canJoin: boolean;
  /** Which stop of the show it is, from 1; absent when it is left out. */
  stop?: number;
}

export function stepRows(bundle: ViewerBundle, file: string): StepRow[] {
  const setup: ShowSetup = bundle.present?.[file] ?? {};
  const at = new Map((setup.order ?? []).map((k, i) => [k, i]));
  const skip = new Set(setup.skip);
  const joins = new Set(setup.with);
  const rows: StepRow[] = [];
  let before: StepRow | undefined;
  let stop = 0;
  const add = (group: Branch[], depth: number, parent: string, hidden: boolean) => {
    for (const b of inOrder(group, at)) {
      const k = stepKey(b.step);
      const out = skip.has(k);
      const row: StepRow = { key: k, step: b.step, depth, parent, ...(b.whole ? { whole: true as const } : {}), skipped: out, hidden: out || hidden, joined: false, canJoin: false };
      if (!row.hidden) {
        row.canJoin = !b.whole && !!before && !before.whole && before.parent === parent && before.step.view === b.step.view;
        row.joined = row.canJoin && joins.has(k);
        row.stop = row.joined ? stop : ++stop;
        before = row;
      }
      rows.push(row);
      add(b.inside, depth + 1, k, row.hidden);
    }
  };
  add(stepTree(bundle, file), 0, '', false);
  return rows;
}

/** The stops of a page's presentation, each one step or several shown together. */
export function presentationStops(bundle: ViewerBundle, file: string): Step[][] {
  const stops: Step[][] = [];
  for (const row of stepRows(bundle, file)) if (row.stop !== undefined) (stops[row.stop - 1] ??= []).push(row.step);
  return stops;
}

/** Every step shown, in order. */
export const presentationSteps = (bundle: ViewerBundle, file: string): Step[] => presentationStops(bundle, file).flat();

/** The setup with the step `from` moved before or after `to`, a step of the same group; undefined if it cannot. */
export function moveStep(bundle: ViewerBundle, file: string, from: string, to: string, after: boolean): ShowSetup | undefined {
  const rows = stepRows(bundle, file);
  const a = rows.find((r) => r.key === from);
  const b = rows.find((r) => r.key === to);
  if (!a || !b || a === b || a.whole || b.whole || a.parent !== b.parent) return undefined;
  const keys = rows.map((r) => r.key).filter((k) => k !== from);
  keys.splice(keys.indexOf(to) + (after ? 1 : 0), 0, from);
  return { ...bundle.present?.[file], order: keys };
}

/**
 * Where a step being dragged would land with the pointer over row `over`, in its
 * lower half when `below`. It goes before or after a whole step of its own group,
 * one with its inner rows: over any other row, the nearest such place. `line` is
 * the row edge that shows it. Undefined where that would move nothing.
 */
export function dropPlace(rows: readonly StepRow[], from: string, over: number, below: boolean): { to: string; after: boolean; line: { key: string; after: boolean } } | undefined {
  const a = rows.find((r) => r.key === from);
  if (!a || a.whole) return undefined;
  const blocks = rows.flatMap((r, start) => {
    if (r.parent !== a.parent || r.whole) return [];
    let end = start;
    while (end + 1 < rows.length && rows[end + 1]!.depth > r.depth) end++;
    return [{ key: r.key, start, end }];
  });
  const at = over + (below ? 0.75 : 0.25);
  // The first block whose middle the pointer has not passed: before it. Past them all: after the last.
  const next = blocks.findIndex((b) => at < (b.start + b.end + 1) / 2);
  const gap = next < 0 ? blocks.length : next;
  const own = blocks.findIndex((b) => b.key === from);
  if (gap === own || gap === own + 1) return undefined;
  const after = gap === blocks.length;
  const b = blocks[after ? gap - 1 : gap]!;
  return { to: b.key, after, line: { key: rows[after ? b.end : b.start]!.key, after } };
}

/** The setup with a step's tick (`skip`) or its joining (`with`) set. */
export function setStep(setup: ShowSetup | undefined, list: 'skip' | 'with', k: string, on: boolean): ShowSetup {
  const rest = (setup?.[list] ?? []).filter((x) => x !== k);
  return { ...setup, [list]: on ? [...rest, k] : rest };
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
