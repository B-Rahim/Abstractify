/**
 * The "fresh" view reconcile needs, without running ELK (ADR-0021): every node
 * with its size, parent and ports, every edge with its label size. Positions
 * are left at 0: reconcile keeps kept nodes where they were and places new ones.
 *
 * ELK is still needed, and this returns undefined, when it cannot be avoided:
 * a port that did not exist before (its side and spot come from ELK), a node
 * with ports whose content changed (ELK sizes it around its ports), or a frame
 * none of whose children were there before (its inside needs an arrangement).
 */
import { edgeLabelSize, leafSize, roundLoop } from './elk.js';
import type { View, ViewEdge, ViewNode } from './types.js';
import type { GraphNode, ViewGraph } from './views.js';

export function measureView(g: ViewGraph, diagram: string, prev: View): View | undefined {
  const old = new Map(prev.nodes.map((n) => [n.id, n]));
  const nodes: ViewNode[] = [];
  const visit = (gn: GraphNode, parent: string | undefined): boolean => {
    const was = old.get(gn.id);
    const ports = [...gn.ports.values()];
    let width: number;
    let height: number;
    if (gn.role === 'frame') {
      // A kept frame keeps its size (reconcile grows it); a new one starts at its minimum.
      const kids = gn.children;
      if (kids.length && !kids.some((k) => old.get(k.id)?.parent === gn.id)) return false;
      ({ width, height } = was && was.role === 'frame' ? was : leafSize(gn));
    } else if (ports.length) {
      // ELK sizes a node with ports around them: keep the old size unless the content now needs more.
      const min = leafSize(gn);
      if (!was || was.role !== gn.role || was.label !== gn.label || was.context !== gn.context || min.width > was.width || min.height > was.height) return false;
      ({ width, height } = was);
    } else {
      ({ width, height } = leafSize(gn));
    }
    const vports = [];
    for (const p of ports) {
      const q = was?.ports.find((x) => x.id === p.id);
      if (!q) return false;
      vports.push({ ...q, label: p.label, explicit: p.explicit, ...(p.inner ? { inner: p.inner } : {}) });
    }
    const vn: ViewNode = { id: gn.id, role: gn.role, label: gn.label, drillable: gn.drillable, x: was?.x ?? 0, y: was?.y ?? 0, width, height, ports: vports };
    if (gn.lane) vn.lane = true;
    if (gn.element) vn.element = gn.element.path;
    if (gn.context) vn.context = gn.context;
    if (parent) vn.parent = parent;
    nodes.push(vn);
    return gn.children.every((c) => visit(c, gn.role === 'frame' ? gn.id : parent));
  };
  for (const r of g.roots) if (!visit(r, undefined)) return undefined;

  const edges: ViewEdge[] = g.edges.map((e) => {
    const ve: ViewEdge = { id: e.id, connection: e.connection.id, source: e.source.id, target: e.target.id, direction: e.connection.direction, points: [] };
    if (roundLoop(e)) ve.round = true;
    if (e.connections) ve.connections = e.connections;
    if (e.sourcePort) ve.sourcePort = e.sourcePort;
    if (e.targetPort) ve.targetPort = e.targetPort;
    if (e.connection.label) {
      ve.label = e.connection.label;
      ve.labelBox = { x: 0, y: 0, ...edgeLabelSize(e.connection) };
    }
    return ve;
  });
  return { id: g.id, diagram, title: g.title, width: 0, height: 0, nodes, edges };
}
