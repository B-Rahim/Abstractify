import { describe, expect, it } from 'vitest';
import { applyEdit, buildProject, type ProjectInput } from '@abstractify/core';
import { applyIdDeltas, anchorPoint, layoutDiagram, moveNodes, resizeNode, setAnchor, type Sidecar } from '../src/index.js';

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

  it('resizes a top-level node where it is, left of and above the origin too', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const web = node(sidecar, 'web');
    const moved = moveNodes(sidecar, '', [{ id: 'web', x: -375, y: -55 }]);
    const s = resizeNode(moved, '', 'web', { x: -375, y: -55, width: web.width + 60, height: web.height + 40 });
    expect(node(s, 'web')).toMatchObject({ x: -375, y: -55, width: web.width + 60, height: web.height + 40 });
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

describe('connections keep their points when a box moves (user report, round 3)', () => {
  it('floating ends are fixed where they are, on both ends, by a move and by a resize', async () => {
    const { sidecar: s0 } = await layoutDiagram(diagram('a = rectangle "A"\nb = rectangle "B"\na -> b\n'));
    const e0 = s0.views['']!.view.edges[0]!;
    expect(e0.sourceAnchor ?? e0.targetAnchor).toBeUndefined();
    // Where each end sits on its box, as a fraction: the same after the move.
    const spot = (n: { x: number; y: number; width: number; height: number }, p: { x: number; y: number }) => [(p.x - n.x) / n.width, (p.y - n.y) / n.height].map((v) => Math.round(v * 100) / 100);
    const b0 = node(s0, 'b');
    const s1 = moveNodes(s0, '', [{ id: 'b', x: b0.x + 260, y: b0.y + 140 }]);
    const e1 = edge(s1, e0.id);
    expect(spot(node(s1, 'a'), e1.points[0]!)).toEqual(spot(node(s0, 'a'), e0.points[0]!));
    expect(spot(node(s1, 'b'), e1.points.at(-1)!)).toEqual(spot(b0, e0.points.at(-1)!));
    expect(e1.points.at(-1)).toEqual(anchorPoint(node(s1, 'b'), e1.targetAnchor!));
    // A resize keeps them too (as fractions of the new size).
    const b1 = node(s1, 'b');
    const s2 = resizeNode(s1, '', 'b', { ...b1, width: b1.width * 2 });
    expect(edge(s2, e0.id).targetAnchor).toEqual(e1.targetAnchor);
  });
});
