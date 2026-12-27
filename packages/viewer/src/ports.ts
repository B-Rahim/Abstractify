/** Which way a port's lines go, for its shape: pointed into its container, or out of it (as Altium draws sheet entries). */
import type { View, ViewPort } from './data';

export type PortFlow = 'in' | 'out';

/** Per node, the ports whose lines all go one way. The others, with lines both ways or without an arrow, or with none, are not in it. */
export function portFlows(view: View): Map<string, Record<string, PortFlow>> {
  const parent = new Map(view.nodes.map((n) => [n.id, n.parent]));
  const inside = (id: string, frame: string) => {
    for (let p = parent.get(id); p; p = parent.get(p)) if (p === frame) return true;
    return false;
  };
  const ways = new Map<string, Map<string, Set<PortFlow | 'none'>>>();
  const add = (node: string, port: string | undefined, way: PortFlow | 'none') => {
    if (!port) return;
    const ports = ways.get(node) ?? new Map<string, Set<PortFlow | 'none'>>();
    ways.set(node, ports.set(port, (ports.get(port) ?? new Set()).add(way)));
  };
  for (const e of view.edges) {
    const oneWay = e.direction === 'forward';
    // On an open container, a line from the port to a part inside goes in.
    add(e.source, e.sourcePort, !oneWay ? 'none' : inside(e.target, e.source) ? 'in' : 'out');
    add(e.target, e.targetPort, !oneWay ? 'none' : inside(e.source, e.target) ? 'out' : 'in');
  }
  const out = new Map<string, Record<string, PortFlow>>();
  for (const [node, ports] of ways) {
    const flows = [...ports].flatMap(([id, w]): [string, PortFlow][] => {
      const [way] = w;
      return w.size === 1 && way && way !== 'none' ? [[id, way]] : [];
    });
    if (flows.length) out.set(node, Object.fromEntries(flows));
  }
  return out;
}

const INWARDS: Record<ViewPort['side'], number> = { top: 0, right: 90, bottom: 180, left: 270 };

/** How far the shape, drawn pointing down, is turned. */
export const portTurn = (side: ViewPort['side'], flow: PortFlow) => (INWARDS[side] + (flow === 'in' ? 0 : 180)) % 360;
