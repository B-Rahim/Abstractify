/**
 * Loose arrows: drawn on the canvas, stored in the layout sidecar only
 * (canvas feedback item 6). Their attached ends follow the nodes they are on.
 */
import type { Sidecar } from './index.js';
import { anchorPoint } from './reconcile.js';
import type { Arrow, ArrowEnd, ArrowLook, View, ViewNode } from './types.js';

type P = { x: number; y: number };
const center = (n: { x: number; y: number; width: number; height: number }): P => ({ x: Math.round(n.x + n.width / 2), y: Math.round(n.y + n.height / 2) });
/** Where an end on a node is fixed, if it is: at its port, or its anchor. */
function fixedAt(n: ViewNode, e: ArrowEnd): P | undefined {
  const port = e.port !== undefined ? n.ports.find((p) => p.id === e.port) : undefined;
  if (port) return center(port);
  return e.anchor ? anchorPoint(n, e.anchor) : undefined;
}

/** Where a floating end leaves its node: the border, on the line from the node's centre towards `toward`. */
function borderToward(n: ViewNode, toward: P): P {
  const c = center(n);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return { x: Math.round(c.x), y: n.y };
  const t = Math.min(dx ? n.width / 2 / Math.abs(dx) : Infinity, dy ? n.height / 2 / Math.abs(dy) : Infinity);
  return { x: Math.round(c.x + dx * t), y: Math.round(c.y + dy * t) };
}

/**
 * Puts every attached arrow end where its node is now. An end whose node is no
 * longer in the view stays where it was, loose.
 */
export function fitArrows(view: View): View {
  if (!view.arrows?.length) return view;
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  let changed = false;
  const arrows = view.arrows.map((a) => {
    // Where each end aims from: an anchored or loose end is a point; a floating one, its node's centre.
    const aim = (e: ArrowEnd): P => {
      const n = e.node ? byId.get(e.node) : undefined;
      if (!n) return e;
      return fixedAt(n, e) ?? center(n);
    };
    const fit = (e: ArrowEnd, other: ArrowEnd): ArrowEnd => {
      if (e.node === undefined) return e;
      const n = byId.get(e.node);
      if (!n) return { x: e.x, y: e.y };
      const p = fixedAt(n, e) ?? borderToward(n, aim(other));
      return p.x === e.x && p.y === e.y ? e : { ...e, ...p };
    };
    const source = fit(a.source, a.target);
    const target = fit(a.target, a.source);
    if (source === a.source && target === a.target) return a;
    changed = true;
    return { ...a, source, target };
  });
  return changed ? { ...view, arrows } : view;
}

function withArrows(sidecar: Sidecar, viewId: string, f: (arrows: Arrow[]) => Arrow[]): Sidecar {
  const entry = sidecar.views[viewId];
  if (!entry) throw new Error(`no layout for view \`${viewId}\``);
  const arrows = f(entry.view.arrows ?? []);
  const { arrows: _, ...rest } = entry.view;
  const view = fitArrows(arrows.length ? { ...rest, arrows } : rest);
  return { ...sidecar, views: { ...sidecar.views, [viewId]: { ...entry, view } } };
}

/** Adds a loose arrow; returns the sidecar and the new arrow's id. */
export function addArrow(sidecar: Sidecar, viewId: string, source: ArrowEnd, target: ArrowEnd, relation?: string): { sidecar: Sidecar; id: string } {
  const taken = new Set((sidecar.views[viewId]?.view.arrows ?? []).map((a) => a.id));
  let n = taken.size + 1;
  while (taken.has(`arrow-${n}`)) n++;
  const id = `arrow-${n}`;
  return { sidecar: withArrows(sidecar, viewId, (as) => [...as, { id, source, target, ...(relation ? { relation } : {}) }]), id };
}

/** Moves one end of an arrow: to a point, or onto a node. */
export function setArrowEnd(sidecar: Sidecar, viewId: string, id: string, end: 'source' | 'target', to: ArrowEnd): Sidecar {
  return withArrows(sidecar, viewId, (as) => as.map((a) => (a.id === id ? { ...a, [end]: to } : a)));
}

/** Moves a whole arrow by (dx, dy); its ends come loose from their nodes (as in draw.io). */
export function moveArrow(sidecar: Sidecar, viewId: string, id: string, dx: number, dy: number): Sidecar {
  const by = (e: ArrowEnd): ArrowEnd => ({ x: Math.round(e.x + dx), y: Math.round(e.y + dy) });
  return withArrows(sidecar, viewId, (as) => as.map((a) => (a.id === id ? { ...a, source: by(a.source), target: by(a.target) } : a)));
}

/** Changes how an arrow looks: its label, arrowheads or line style. */
export function setArrowLook(sidecar: Sidecar, viewId: string, id: string, look: ArrowLook): Sidecar {
  return withArrows(sidecar, viewId, (as) =>
    as.map((a) => {
      if (a.id !== id) return a;
      const out: Arrow = { ...a };
      if ('label' in look) {
        if (look.label) out.label = look.label;
        else delete out.label;
      }
      if ('direction' in look) {
        // Plain heads again: what it would mean between two tables goes with its own heads.
        delete out.relation;
        if (look.direction && look.direction !== 'forward') out.direction = look.direction;
        else delete out.direction;
      }
      if (look.style) {
        const style: Record<string, string | number | boolean> = { ...(a.style ?? {}) };
        for (const [k, v] of Object.entries(look.style)) {
          if (v === undefined) delete style[k];
          else style[k] = v;
        }
        if (Object.keys(style).length) out.style = style;
        else delete out.style;
      }
      return out;
    }),
  );
}

export function removeArrows(sidecar: Sidecar, viewId: string, ids: readonly string[]): Sidecar {
  return withArrows(sidecar, viewId, (as) => as.filter((a) => !ids.includes(a.id)));
}
