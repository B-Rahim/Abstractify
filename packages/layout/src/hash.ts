import { CLASS_SHAPES, isImagePath } from '@abstractify/core';
import { LAYOUT_FINGERPRINT } from './elk.js';
import { fontSizeOf } from './measure.js';
import type { ViewGraph } from './views.js';

/**
 * Everything the stored view holds besides coordinates: nodes, roles, labels,
 * stub context and side, drillability, ports, and edge ends, label and direction.
 */
export function structureHash(g: ViewGraph): string {
  const parts: string[] = [`v2|${g.id}|${LAYOUT_FINGERPRINT}`];
  if (g.flow) parts.push('flowchart 1');
  const walk = (n: ViewGraph['roots'][number], depth: number) => {
    const el = n.element;
    const row: unknown[] = [depth, n.id, n.role, n.label, n.context, n.side, n.drillable, el?.shape, el?.tech, el?.kindLabel, [...n.ports.values()]];
    // A class box's size follows its rows (ADR-0026). Added only when set, so other views keep their hash.
    if (el?.fields || el?.methods || el?.stereotype) row.push(el.fields, el.methods, el.stereotype);
    // And its text's size.
    if (el && CLASS_SHAPES.has(el.shape) && fontSizeOf(el)) row.push(fontSizeOf(el));
    // A picture's Icon is bigger than a built-in one's.
    if (el?.shape === 'icon' && isImagePath(el.icon)) row.push('image');
    if (n.lane) row.push('lane');
    parts.push(JSON.stringify(row));
    n.children.forEach((c) => walk(c, depth + 1));
  };
  g.roots.forEach((r) => walk(r, 0));
  for (const e of g.edges) {
    const row: unknown[] = ['e', e.id, e.source.id, e.sourcePort, e.target.id, e.targetPort, e.connection.label, e.connection.direction];
    if (e.connection.relation) row.push(e.connection.relation);
    if (e.connections) row.push(e.connections);
    // A label's size follows its text's.
    if (e.connection.label && fontSizeOf(e.connection)) row.push(fontSizeOf(e.connection));
    parts.push(JSON.stringify(row));
  }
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
