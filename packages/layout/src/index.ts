import type { Diagram } from '@abstractify/core';
import { LAYOUT_FINGERPRINT, layoutGraph } from './elk.js';
import type { View } from './types.js';
import { buildViewGraph, viewIds, type ViewGraph } from './views.js';

export * from './types.js';
export { buildViewGraph, viewIds } from './views.js';

/**
 * The layout sidecar, stored next to each diagram as `<name>.layout.json`
 * (ADR-0001). It keeps every view's geometry, keyed by a hash of the view's
 * structure: while the structure is unchanged the stored layout is reused, so
 * positions are stable and the editor can later pin hand-made positions here.
 * Mixing pinned and auto-placed elements is the Milestone 1 risk prototype.
 */
export interface Sidecar {
  version: 1;
  views: Record<string, { hash: string; view: View }>;
}

export function emptySidecar(): Sidecar {
  return { version: 1, views: {} };
}

export interface DiagramLayout {
  views: View[];
  sidecar: Sidecar;
  /** Views that had to be laid out again because their structure changed. */
  relaidOut: string[];
}

export async function layoutDiagram(diagram: Diagram, previous?: Sidecar): Promise<DiagramLayout> {
  const sidecar = emptySidecar();
  const views: View[] = [];
  const relaidOut: string[] = [];
  for (const id of viewIds(diagram)) {
    const graph = buildViewGraph(diagram, id);
    const hash = structureHash(graph);
    const old = previous?.version === 1 ? previous.views[id] : undefined;
    let view: View;
    if (old && old.hash === hash) {
      view = old.view;
    } else {
      view = await layoutGraph(graph, diagram.file);
      relaidOut.push(id);
    }
    views.push(view);
    sidecar.views[id] = { hash, view };
  }
  return { views, sidecar, relaidOut };
}

/**
 * Everything the stored view holds besides coordinates: nodes, roles, labels,
 * stub context and side, drillability, ports, and edge ends, label and direction.
 */
function structureHash(g: ViewGraph): string {
  const parts: string[] = [`v2|${g.id}|${LAYOUT_FINGERPRINT}`];
  const walk = (n: ViewGraph['roots'][number], depth: number) => {
    const el = n.element;
    parts.push(JSON.stringify([depth, n.id, n.role, n.label, n.context, n.side, n.drillable, el?.shape, el?.tech, el?.kindLabel, [...n.ports.values()]]));
    n.children.forEach((c) => walk(c, depth + 1));
  };
  g.roots.forEach((r) => walk(r, 0));
  for (const e of g.edges) parts.push(JSON.stringify(['e', e.id, e.source.id, e.sourcePort, e.target.id, e.targetPort, e.connection.label, e.connection.direction]));
  return fnv1a(parts.join('\n'));
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export { buildBundle, viewKey, type ViewerBundle, type ElementInfo, type ConnectionInfo } from './bundle.js';
