import { describe, expect, it } from 'vitest';
import { applyEdit, buildProject, type ProjectInput } from '@abstractify/core';
import { applyIdDeltas, anchorPoint, layoutDiagram, resizeNode, setAnchor, type Sidecar } from '../src/index.js';

const TEXT = 'web = rectangle "Web"\napi = rectangle "API"\nbox = container "Box" {\n  db = cylinder "DB"\n  cache = cylinder "Cache"\n}\nweb -> api\napi -> box.db\n';
const project = (text: string): ProjectInput => ({ name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }) as unknown as ProjectInput;
const diagram = (text: string) => buildProject(project(text)).diagrams[0]!;
const node = (s: Sidecar, id: string, view = '') => s.views[view]!.view.nodes.find((n) => n.id === id)!;
const edge = (s: Sidecar, id: string, view = '') => s.views[view]!.view.edges.find((e) => e.id === id)!;
/** Lays the text out again on top of `s`, as the editor does after an edit. */
const relayout = async (text: string, s: Sidecar) => (await layoutDiagram(diagram(text), s)).sidecar;

describe('resizeNode', () => {
  it('keeps a size the user set through later edits, where a measured size would come back', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const web = node(sidecar, 'web');
    const s = resizeNode(sidecar, '', 'web', { x: web.x, y: web.y, width: 260, height: 120 });
    expect(node(s, 'web')).toMatchObject({ width: 260, height: 120 });
    expect(s.views['']!.sized).toEqual(['web']);
    // A structural change re-runs reconcile: the size stays.
    const added = await relayout(TEXT + 'extra = rectangle "Extra"\n', s);
    expect(node(added, 'web')).toMatchObject({ width: 260, height: 120 });
    // And a rename carries it to the new id.
    const r = applyEdit(project(TEXT), 'main.abs', { op: 'rename', path: 'web', id: 'site' });
    if (!r.ok) throw new Error(r.error);
    const renamed = await relayout(r.text, applyIdDeltas(s, r.idDeltas, r.connectionDeltas));
    expect(node(renamed, 'site')).toMatchObject({ width: 260, height: 120 });
  });

  it('never shrinks a frame past its children, and its edges follow the new border', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const box = node(sidecar, 'box');
    const db = node(sidecar, 'box.db');
    const s = resizeNode(sidecar, '', 'box', { x: box.x + 400, y: box.y, width: 10, height: 10 });
    const b = node(s, 'box');
    expect(b.x).toBeLessThanOrEqual(db.x - 22);
    expect(b.x + b.width).toBeGreaterThanOrEqual(db.x + db.width + 22);
    expect(b.y + b.height).toBeGreaterThanOrEqual(db.y + db.height + 22);
    // Children don't move.
    expect(node(s, 'box.db')).toMatchObject({ x: db.x, y: db.y });
  });

  it('stops at a minimum size, keeping the edge that was not dragged', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const web = node(sidecar, 'web');
    const right = web.x + web.width;
    const s = resizeNode(sidecar, '', 'web', { x: right - 3, y: web.y, width: 3, height: web.height });
    expect(node(s, 'web').width).toBe(40);
    expect(node(s, 'web').x + node(s, 'web').width).toBe(right);
  });
});

describe('setAnchor', () => {
  it('attaches an end exactly at the chosen border point, and keeps it through edits', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const id = 'web->api';
    const s = setAnchor(sidecar, '', id, 'target', { side: 'top', at: 0.25 });
    const api = node(s, 'api');
    const end = edge(s, id).points.at(-1)!;
    expect(end).toEqual(anchorPoint(api, { side: 'top', at: 0.25 }));
    // An unrelated edit re-runs reconcile: the anchor stays and the route still ends there.
    const later = await relayout(TEXT + 'extra = rectangle "Extra"\n', s);
    expect(edge(later, id).targetAnchor).toEqual({ side: 'top', at: 0.25 });
    expect(edge(later, id).points.at(-1)).toEqual(anchorPoint(node(later, 'api'), { side: 'top', at: 0.25 }));
    // Moving the node keeps the end on the same spot of its border.
    const resized = resizeNode(later, '', 'api', { ...node(later, 'api'), width: 300 });
    expect(edge(resized, id).points.at(-1)).toEqual(anchorPoint(node(resized, 'api'), { side: 'top', at: 0.25 }));
  });

  it('lets an end float again', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const s = setAnchor(setAnchor(sidecar, '', 'web->api', 'source', { side: 'bottom', at: 0.5 }), '', 'web->api', 'source', undefined);
    expect(edge(s, 'web->api').sourceAnchor).toBeUndefined();
  });
});
