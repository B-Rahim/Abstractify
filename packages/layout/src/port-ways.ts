/**
 * A part hidden in a closed container has one port on its border (ADR-0006),
 * or two when lines both reach it and leave it: a line out would otherwise
 * leave through the place where others come in, and read as one of them.
 */
import type { SidecarView } from './index.js';
import type { ViewEdge } from './types.js';
import type { GraphEdge, GraphNode, ViewGraph } from './views.js';

const isBase = (id: string) => id.startsWith('in:');
const wayOut = (id: string) => `out:${id.slice('in:'.length)}`;

/** Gives the lines out of a hidden part a port of their own where lines come in too. A line both ways, or without an arrow, stays on the first. */
export function splitPortWays(edges: readonly GraphEdge[]): void {
  const into = new Set<string>();
  const key = (n: GraphNode, port: string) => JSON.stringify([n.id, port]);
  for (const e of edges) if (e.connection.direction === 'forward' && e.targetPort) into.add(key(e.target, e.targetPort));
  for (const e of edges) {
    const from = e.sourcePort && e.source.ports.get(e.sourcePort);
    // A hidden part's declared port is one pin, whatever goes through it.
    if (!from || from.explicit || e.connection.from.port || e.connection.direction !== 'forward' || !into.has(key(e.source, from.id))) continue;
    const id = wayOut(from.id);
    if (!e.source.ports.has(id)) e.source.ports.set(id, { ...from, id });
    e.sourcePort = id;
  }
}

/**
 * The stored view with its ports named as the graph names them now. The first
 * line the other way gives a part a second port, and the last one gone takes
 * it away: the lines that were there keep the place they had.
 */
export function followPortWays(entry: SidecarView, g: ViewGraph): SidecarView {
  const { nodes, edges } = entry.view;
  const names = new Map<string, Map<string, string>>();
  const visit = (n: GraphNode) => {
    n.children.forEach(visit);
    const was = nodes.find((v) => v.id === n.id);
    for (const { id } of was?.ports ?? []) {
      const base = isBase(id) ? id : id.startsWith('out:') ? `in:${id.slice('out:'.length)}` : undefined;
      if (!base) continue;
      const out = wayOut(base);
      const had = was!.ports.some((p) => p.id === (id === base ? out : base));
      const other = id === base ? out : base;
      const uses = (e: { source: string; sourcePort?: string }) => e.source === n.id && e.sourcePort === id;
      const reaches = (e: { target: string; targetPort?: string }) => e.target === n.id && e.targetPort === id;
      const rename = id === base
        ? // Only lines out were on it, and now others come in.
          !had && n.ports.has(base) && n.ports.has(out) && edges.some(uses) && !edges.some(reaches)
        : // Nothing comes in any more: the lines out are on the only port.
          n.ports.has(base) && !n.ports.has(out) && !g.edges.some((e) => e.target === n && e.targetPort === base);
      if (rename) names.set(n.id, (names.get(n.id) ?? new Map<string, string>()).set(id, other));
    }
  };
  g.roots.forEach(visit);
  if (!names.size) return entry;
  const named = (node: string, port: string) => names.get(node)?.get(port) ?? port;
  const edge = (e: ViewEdge): ViewEdge => ({
    ...e,
    ...(e.sourcePort ? { sourcePort: named(e.source, e.sourcePort) } : {}),
    ...(e.targetPort ? { targetPort: named(e.target, e.targetPort) } : {}),
  });
  return {
    ...entry,
    view: {
      ...entry.view,
      nodes: nodes.map((n) => {
        const to = names.get(n.id);
        // The port that takes a name takes it over from the one that had it.
        return to ? { ...n, ports: n.ports.filter((p) => ![...to.values()].includes(p.id)).map((p) => ({ ...p, id: named(n.id, p.id) })) } : n;
      }),
      edges: edges.map(edge),
    },
  };
}
