/**
 * Ports beside a frame's name (ADR-0050). A line goes straight in from its
 * port, so a port on the top side right over the name would lead its line
 * through it. Such a port moves along the side, past the name, and the lines
 * on it are drawn again from there: a line never leaves its port to get past.
 */
import { textWidth } from './measure.js';
import { withRoutes } from './reconcile.js';
import type { Rect } from './route.js';
import type { View, ViewEdge, ViewNode, ViewPort } from './types.js';

/** From the name to the middle of a port. */
const PAST = 14;
/** From the middle of a port to the frame's corner. */
const CORNER = 16;
/** Between the middles of two ports: their names side by side or, where that does not fit, only the ports. */
const APART = { names: 8, ports: 18 };

const middle = (p: ViewPort) => p.x + p.width / 2;
const on = (e: ViewEdge, n: ViewNode, p: ViewPort) => (e.source === n.id && e.sourcePort === p.id) || (e.target === n.id && e.targetPort === p.id);

/** The view with no port over its frame's name; the same view when there is none, or no room beside the name. */
export function portsPastNames(view: View, titleOf: (n: ViewNode) => Rect): View {
  if (view.sequence || view.nodes.some((n) => n.lane)) return view;
  let out = view;
  for (const n of view.nodes) {
    if (n.role !== 'frame' || !n.label || !n.ports.length) continue;
    const places = placesOf(n, titleOf(n));
    if (places) out = moved(out, n, places);
  }
  return out;
}

interface Place {
  port: ViewPort;
  /** Nearest place, and how far it could go on from there. */
  at: number;
  to: number;
}

/** Where the ports on the top side go, in the order they are in: only as far as they must. */
function placesOf(n: ViewNode, name: Rect): Place[] | undefined {
  const top = n.ports.filter((p) => p.side === 'top').sort((a, b) => a.x - b.x);
  const from = name.x + name.width + PAST;
  if (!top.some((p) => middle(p) > name.x - PAST && middle(p) < from)) return undefined;
  const end = n.x + n.width - CORNER;
  const names = (a: ViewPort, b: ViewPort) => Math.max(APART.ports, (textWidth(a.label, true) + textWidth(b.label, true)) / 2 + APART.names);
  for (const apart of [names, () => APART.ports]) {
    const at: number[] = [];
    top.forEach((p, i) => at.push(Math.ceil(Math.max(middle(p), from, i ? at[i - 1]! + apart(top[i - 1]!, p) : from))));
    // Too far for the last ones: they stay at the corner, and those before them make room.
    const to: number[] = [];
    for (let i = top.length - 1; i >= 0; i--) to[i] = Math.floor(i === top.length - 1 ? end : to[i + 1]! - apart(top[i]!, top[i + 1]!));
    if (to[0]! < from) continue;
    return top.map((port, i) => ({ port, at: Math.min(at[i]!, to[i]!), to: i === top.length - 1 ? to[i]! : Math.min(to[i]!, Math.max(at[i]!, Math.floor(at[i + 1]! - apart(port, top[i + 1]!)))) }));
  }
  return undefined;
}

function moved(view: View, frame: ViewNode, places: Place[]): View {
  let out = view;
  // From the right, so that none passes another on its way.
  for (const { port, at, to } of [...places].reverse()) {
    if (at === middle(port)) continue;
    const lines = view.edges.filter((e) => on(e, frame, port));
    const force = new Set(lines.map((e) => e.id));
    const others = new Set(view.edges.filter((e) => !force.has(e.id)).map((e) => e.id));
    // A little further on a line may run straight: over the middle of its other end, or where it already goes down.
    const straight = lines.flatMap((e) => {
      const far = view.nodes.find((n) => n.id === (e.source === frame.id ? e.target : e.source))!;
      return [far.x + far.width / 2, ...e.points.map((p) => p.x)].map(Math.round);
    });
    let best: { view: View; corners: number; by: number } | undefined;
    for (const x of new Set([at, ...straight.filter((s) => s > at && s <= to)])) {
      const put = { ...out, nodes: out.nodes.map((n) => (n.id === frame.id ? { ...n, ports: n.ports.map((p) => (p.id === port.id ? { ...p, x: x - p.width / 2 } : p)) } : n)) };
      const drawn = withRoutes(put, put, force, others);
      const corners = drawn.edges.reduce((s, e) => s + (force.has(e.id) ? e.points.length - 2 : 0), 0);
      if (!best || corners < best.corners || (corners === best.corners && x - at < best.by)) best = { view: drawn, corners, by: x - at };
    }
    out = best!.view;
  }
  return out;
}
