/**
 * Lanes: the columns of a flowchart, one for each person or system that does
 * steps (ADR-0041). They stand side by side, equally high, and share their
 * rows, so the chart reads from top to bottom across them. ELK has no such
 * thing (its partitions run along the flow, not across it), so the steps are
 * placed here and the lines are drawn by our own router.
 */
import { edgeLabelSize, layoutGraph, leafSize } from './elk.js';
import { withRoutes } from './reconcile.js';
import type { View, ViewEdge, ViewNode } from './types.js';
import type { GraphNode, ViewGraph } from './views.js';

const MARGIN = 24;
/** Around the steps of a lane; the top holds its name. */
const PAD = { top: 60, side: 34, bottom: 34 };
/** The least size of a lane: room for a few steps, also while it is empty. */
export const LANE = { width: 200, height: 320 };
const ROW_GAP = 56;
const GAP = 36;
/** Free line on both sides of a label between two steps of one row. */
const LABEL_ROOM = 44;

export const hasLanes = (g: ViewGraph): boolean => g.roots.some((r) => r.lane);

interface Step {
  node: GraphNode;
  lane: number;
  row: number;
  width: number;
  height: number;
  /** An open container among the steps, arranged by itself. */
  inside?: View;
}

export async function layoutLanes(g: ViewGraph, diagram: string): Promise<View> {
  const lanes = g.roots.filter((r) => r.lane);
  // What stands outside the lanes shares their rows, in a column of its own after them.
  const loose = g.roots.filter((r) => !r.lane);
  const steps = new Map<GraphNode, Step>();
  for (const [lane, nodes] of [...lanes.map((l) => l.children), loose].entries()) {
    for (const node of nodes) {
      const inside = node.role === 'frame' || node.ports.size ? await arranged(node, g, diagram) : undefined;
      const box = inside?.nodes[0] ?? leafSize(node);
      steps.set(node, { node, lane, row: 0, width: box.width, height: box.height, ...(inside ? { inside } : {}) });
    }
  }
  const links = linksOf(g, steps);
  const order = assignRows(steps, links);

  // Each lane: its rows, one step in the middle or several beside each other.
  const cells = new Map<string, Step[]>();
  for (const s of order) cells.set(`${s.lane}:${s.row}`, [...(cells.get(`${s.lane}:${s.row}`) ?? []), s]);
  const cellWidth = (c: Step[]) => c.reduce((w, s) => w + s.width + GAP, -GAP);
  const widths = [...lanes, undefined].map((lane, i) => {
    const content = Math.max(0, ...[...cells.values()].filter((c) => c[0]!.lane === i).map(cellWidth));
    return lane ? Math.max(LANE.width, leafSize(lane).width, content + 2 * PAD.side) : content ? content + 2 * PAD.side : 0;
  });
  // A label between two steps of a row needs that much line.
  for (const { from, to, edges } of links) {
    if (from.row !== to.row || from.lane === to.lane) continue;
    const label = Math.max(0, ...edges.map((e) => (e.connection.label ? edgeLabelSize(e.connection).width : 0)));
    const [a, b] = from.lane < to.lane ? [from, to] : [to, from];
    const free = (widths[a.lane]! - a.width) / 2 + (widths[b.lane]! - b.width) / 2 + widths.slice(a.lane + 1, b.lane).reduce((x, y) => x + y, 0);
    const more = label ? Math.max(0, label + LABEL_ROOM - free) : 0;
    widths[a.lane]! += more;
    widths[b.lane]! += more;
  }
  // A loop runs beside the steps it goes around, with its label over the line: both stay inside the lane.
  for (const { from, to, edges, back } of links) {
    if (!back || from.lane !== to.lane) continue;
    const label = Math.max(0, ...edges.map((e) => (e.connection.label ? edgeLabelSize(e.connection).width : 0)));
    widths[from.lane] = Math.max(widths[from.lane]!, Math.max(from.width, to.width) + label + 2 * GAP);
  }
  const rows = Math.max(-1, ...order.map((s) => s.row)) + 1;
  const heights = Array.from({ length: rows }, (_, r) => Math.max(0, ...order.filter((s) => s.row === r).map((s) => s.height)));
  const height = Math.max(LANE.height, PAD.top + heights.reduce((a, h) => a + h + ROW_GAP, -ROW_GAP) + PAD.bottom);

  const nodes: ViewNode[] = [];
  const drawn: ViewEdge[] = [];
  const base = (n: GraphNode): Omit<ViewNode, 'x' | 'y' | 'width' | 'height'> => ({ id: n.id, role: n.role, label: n.label, drillable: n.drillable, ports: [], ...(n.element ? { element: n.element.path } : {}), ...(n.context ? { context: n.context } : {}), ...(n.lane ? { lane: true as const } : {}) });
  let left = MARGIN;
  for (const [i, lane] of [...lanes, undefined].entries()) {
    const width = Math.round(widths[i]!);
    if (lane) nodes.push({ ...base(lane), x: left, y: MARGIN, width, height });
    let top = MARGIN + PAD.top;
    for (let r = 0; r < rows; r++) {
      const cell = cells.get(`${i}:${r}`) ?? [];
      let x = left + (width - cellWidth(cell)) / 2;
      for (const s of cell) {
        const at = { x: Math.round(x), y: Math.round(top + (heights[r]! - s.height) / 2) };
        const parent = lane ? { parent: lane.id } : {};
        if (s.inside) {
          const from = s.inside.nodes[0]!;
          const by = { x: at.x - from.x, y: at.y - from.y };
          for (const n of s.inside.nodes) nodes.push({ ...n, x: n.x + by.x, y: n.y + by.y, ports: n.ports.map((p) => ({ ...p, x: p.x + by.x, y: p.y + by.y })), ...(n === from ? parent : {}) });
          for (const e of s.inside.edges) drawn.push(shiftEdge(e, by.x, by.y));
        } else nodes.push({ ...base(s.node), ...at, width: s.width, height: s.height, ...parent });
        x += s.width + GAP;
      }
      top += heights[r]! + ROW_GAP;
    }
    left += width;
  }

  const kept = new Map(drawn.map((e) => [e.id, e]));
  const edges = g.edges.map((e): ViewEdge => {
    const own = kept.get(e.id);
    if (own) return own;
    return {
      id: e.id,
      connection: e.connection.id,
      source: e.source.id,
      target: e.target.id,
      direction: e.connection.direction,
      points: [],
      ...(e.sourcePort ? { sourcePort: e.sourcePort } : {}),
      ...(e.targetPort ? { targetPort: e.targetPort } : {}),
      ...(e.connection.label ? { label: e.connection.label, labelBox: { x: 0, y: 0, ...edgeLabelSize(e.connection) } } : {}),
    };
  });
  const view: View = { id: g.id, diagram, title: g.title, width: 0, height: 0, nodes, edges };
  return withRoutes(view, { ...view, edges: drawn });
}

/** An open container or a block with ports, laid out alone: its size, and what is in it. */
async function arranged(node: GraphNode, g: ViewGraph, diagram: string): Promise<View> {
  const inside = new Set<GraphNode>();
  const collect = (n: GraphNode) => (inside.add(n), n.children.forEach(collect));
  collect(node);
  const { parent: _, ...root } = node;
  // Its parts point at the frame they are in: the copy without a lane around it takes its place.
  const copy = root as GraphNode;
  copy.children = node.children.map((c) => ({ ...c, parent: copy }));
  const now = new Map<string, GraphNode>();
  const index = (n: GraphNode, parent?: GraphNode): GraphNode => {
    const m: GraphNode = parent ? { ...n, parent } : n;
    now.set(m.id, m);
    m.children = n.children.map((c) => index(c, m));
    return m;
  };
  const top = index({ ...copy });
  const edges = g.edges.filter((e) => inside.has(e.source) && inside.has(e.target)).map((e) => ({ ...e, source: now.get(e.source.id)!, target: now.get(e.target.id)! }));
  return layoutGraph({ id: g.id, title: '', roots: [top], edges, ...(g.flow ? { flow: true } : {}) }, diagram);
}

interface Link {
  from: Step;
  to: Step;
  edges: ViewGraph['edges'];
  /** Goes back up: a loop ("no, again"). It decides no row. */
  back: boolean;
}

/** The connections between steps, each pair once, those that go back marked. */
function linksOf(g: ViewGraph, steps: Map<GraphNode, Step>): Link[] {
  const stepOf = (n: GraphNode): Step | undefined => {
    for (let p: GraphNode | undefined = n; p; p = p.parent) if (steps.has(p)) return steps.get(p);
    return undefined;
  };
  const links: Link[] = [];
  const known = new Map<string, Link>();
  for (const e of g.edges) {
    const from = stepOf(e.source);
    const to = stepOf(e.target);
    if (!from || !to || from === to) continue;
    const id = `${from.node.id}\0${to.node.id}`;
    const had = known.get(id);
    if (had) had.edges.push(e);
    else {
      const link: Link = { from, to, edges: [e], back: false };
      known.set(id, link);
      links.push(link);
    }
  }
  return links;
}

/** Shapes a flow starts at, when a loop leads back to its first step. */
const STARTS = new Set(['oval', 'initial']);

/**
 * Gives each step its row, and returns the steps in reading order. The flow is
 * followed from its start, and a connection to a step it came through is a
 * loop. A step goes under the ones before it, or beside the one before it when
 * that is in another lane and nothing stands between them.
 */
function assignRows(steps: Map<GraphNode, Step>, links: Link[]): Step[] {
  const all = [...steps.values()];
  const out = new Map<Step, Link[]>(all.map((s) => [s, []]));
  const into = new Map<Step, Link[]>(all.map((s) => [s, []]));
  for (const l of links) (out.get(l.from)!.push(l), into.get(l.to)!.push(l));
  const first = all.filter((s) => !into.get(s)!.length);
  const starts = [...first.filter((s) => out.get(s)!.length), ...all.filter((s) => STARTS.has(s.node.element?.shape ?? '')), ...all];
  const seen = new Set<Step>();
  const open = new Set<Step>();
  const done: Step[] = [];
  for (const start of starts) {
    if (seen.has(start)) continue;
    // Depth first, without recursion: a long flow is a deep one. The last way out is followed first, so the first written comes first in the end.
    const stack: { step: Step; next: Link[] }[] = [{ step: start, next: [...out.get(start)!] }];
    seen.add(start);
    open.add(start);
    while (stack.length) {
      const at = stack[stack.length - 1]!;
      const link = at.next.pop();
      if (!link) {
        stack.pop();
        open.delete(at.step);
        done.push(at.step);
      } else if (open.has(link.to)) link.back = true;
      else if (!seen.has(link.to)) {
        seen.add(link.to);
        open.add(link.to);
        stack.push({ step: link.to, next: [...out.get(link.to)!] });
      }
    }
  }
  const order = done.reverse();

  const cells = new Map<string, Step[]>();
  const cell = (lane: number, row: number) => cells.get(`${lane}:${row}`) ?? [];
  /** Sides of steps that already have a straight line to a neighbour in their row. */
  const taken = new Set<string>();
  for (const s of order) {
    const before = into.get(s)!.filter((l) => !l.back).map((l) => l.from);
    let row = Math.max(0, ...before.map((p) => p.row));
    const level = before.filter((p) => p.row === row);
    const side = (p: Step) => `${p.node.id}\0${s.lane > p.lane ? 'right' : 'left'}`;
    const beside = (p: Step) => {
      if (p.lane === s.lane || taken.has(side(p))) return false;
      for (let i = Math.min(p.lane, s.lane) + 1; i < Math.max(p.lane, s.lane); i++) if (cell(i, row).length) return false;
      return true;
    };
    if (level.length && !(cell(s.lane, row).length === 0 && level.every(beside))) row++;
    // Answers of one question stand beside each other; anything else takes a free row.
    const siblings = (o: Step) => into.get(o)!.some((l) => !l.back && before.includes(l.from));
    while (cell(s.lane, row).length && !cell(s.lane, row).every(siblings)) row++;
    for (const p of level) if (p.row === row) taken.add(side(p));
    s.row = row;
    cells.set(`${s.lane}:${row}`, [...cell(s.lane, row), s]);
  }
  return order;
}

export function shiftEdge(e: ViewEdge, dx: number, dy: number): ViewEdge {
  const by = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
  return { ...e, points: e.points.map(by), ...(e.bends ? { bends: e.bends.map(by) } : {}), ...(e.labelBox ? { labelBox: { ...e.labelBox, ...by(e.labelBox) } } : {}) };
}

/**
 * Lanes side by side again, after something in them grew, moved or came: in
 * the order they stand, a new one after the one written before it, all from the
 * highest top to the lowest bottom. What is in a lane moves sideways with it,
 * and so do lines that stay within one lane; `prev`, the view the routes are
 * compared with, gets the same shifts, so only lines between lanes that came
 * apart are drawn again (`force`). `before` is where the lanes stood, when `prev`
 * already has them moved.
 */
export function fitLanes(view: View, prev: View, before: View = prev): { view: View; prev: View; force: Set<string> } {
  const force = new Set<string>();
  const lanes = view.nodes.filter((n) => n.lane);
  if (!lanes.length) return { view, prev, force };
  const was = new Map(before.nodes.filter((n) => n.lane).map((n) => [n.id, n]));
  // One that grew or was resized keeps its place in the row, however far it now reaches.
  const middle = (n: ViewNode) => {
    const o = was.get(n.id);
    return o && o.width !== n.width ? o.x + o.width / 2 : n.x + n.width / 2;
  };
  const known = lanes.filter((l) => was.has(l.id));
  const row = [...known].sort((a, b) => middle(a) - middle(b));
  lanes.forEach((l, i) => {
    if (was.has(l.id)) return;
    const after = i ? row.indexOf(lanes[i - 1]!) : -1;
    row.splice(after + 1, 0, l);
  });
  const base = known.length ? known : lanes;
  // One lane dragged finds its place in the row; all of them dragged together take the row along.
  const moved = known.map((l) => l.x - was.get(l.id)!.x);
  const together = moved.length > 0 && moved.every((d) => d === moved[0]);
  const top = Math.min(...base.map((l) => l.y));
  const bottom = Math.max(...lanes.map((l) => (was.has(l.id) ? l.y : top) + l.height));
  // A lane whose left side was pushed out or pulled stays where it is now, with what is in it, and
  // the lanes left of it make room (only by hand: `before` is given); otherwise the row begins where it did.
  const pulled = before === prev ? undefined : known.find((l) => ((o) => o.x !== l.x && o.width !== l.width)(was.get(l.id)!));
  const start = known.length ? Math.min(...known.map((l) => was.get(l.id)!.x)) : 0;
  let x = pulled
    ? pulled.x - row.slice(0, row.indexOf(pulled)).reduce((sum, l) => sum + l.width, 0)
    : known.length && !together
      ? start
      : Math.min(...base.map((l) => l.x));
  // What stands left of the lanes goes along when they reach further that way.
  const further = pulled ? Math.min(0, x - start) : 0;
  const end = (ns: ViewNode[]) => Math.max(...ns.map((l) => l.x + l.width));
  const oldEnd = known.length ? end([...was.values()]) : undefined;

  const shift = new Map<string, { dx: number; dy: number }>();
  const placed = new Map<string, { x: number; y: number; width: number; height: number }>();
  for (const l of row) {
    shift.set(l.id, { dx: x - l.x, dy: was.has(l.id) ? 0 : top - l.y });
    placed.set(l.id, { x, y: top, width: l.width, height: bottom - top });
    x += l.width;
  }
  // What stands right of the lanes makes room when they get wider.
  const wider = oldEnd === undefined ? 0 : Math.max(0, x - oldEnd);
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const rootOf = (n: ViewNode): ViewNode => (n.parent && byId.get(n.parent) ? rootOf(byId.get(n.parent)!) : n);
  const by = new Map(view.nodes.map((n) => {
    const root = rootOf(n);
    return [n.id, shift.get(root.id) ?? { dx: wider && oldEnd !== undefined && root.x >= oldEnd - 1 ? wider : further && root.x + root.width <= start + 1 ? further : 0, dy: 0 }];
  }));
  const still = { dx: 0, dy: 0 };
  const move = (n: ViewNode): ViewNode => {
    const { dx, dy } = by.get(n.id) ?? still;
    return dx || dy ? { ...n, x: n.x + dx, y: n.y + dy, ports: n.ports.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) } : n;
  };
  const moveEdge = (e: ViewEdge): ViewEdge => {
    const a = by.get(e.source) ?? still;
    const b = by.get(e.target) ?? still;
    if (a.dx !== b.dx || a.dy !== b.dy) return force.add(e.id), e;
    return a.dx || a.dy ? shiftEdge(e, a.dx, a.dy) : e;
  };
  return {
    view: { ...view, nodes: view.nodes.map((n) => (placed.has(n.id) ? { ...n, ...placed.get(n.id)! } : move(n))), edges: view.edges.map(moveEdge) },
    prev: { ...prev, nodes: prev.nodes.map((n) => (n.lane ? n : move(n))), edges: prev.edges.map(moveEdge) },
    force,
  };
}
