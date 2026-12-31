import { describe, expect, it } from 'vitest';
import { applyEdit, buildProject, type ProjectInput } from '@abstractify/core';
import { applyIdDeltas, anchorPoint, layoutDiagram, lockEnds, moveNodes, resizeNode, setAnchor, type Sidecar } from '../src/index.js';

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

describe('a line end attached to the box itself stays free when boxes move (draw.io floating end)', () => {
  const two = async () => (await layoutDiagram(diagram('a = rectangle "A"\nb = rectangle "B"\na -> b\n'))).sidecar;

  it('picks new sides after a move, during the drag too, and after a resize', async () => {
    const s0 = await two();
    const id = s0.views['']!.view.edges[0]!.id;
    const a = node(s0, 'a');
    const beside = [{ id: 'b', x: a.x + a.width + 100, y: a.y }];
    for (const s of [moveNodes(s0, '', beside), moveNodes(s0, '', beside, true)]) {
      const e = edge(s, id);
      expect(e.sourceAnchor ?? e.targetAnchor).toBeUndefined();
      // Side by side: one straight line, from A's right side to B's left.
      expect(e.points).toHaveLength(2);
      expect(e.points[0]!.x).toBe(a.x + a.width);
      expect(e.points[1]!.x).toBe(beside[0]!.x);
    }
    const s1 = moveNodes(s0, '', beside);
    const s2 = resizeNode(s1, '', 'b', { ...node(s1, 'b'), height: 140 });
    expect(edge(s2, id).sourceAnchor ?? edge(s2, id).targetAnchor).toBeUndefined();
  });

  it('locks both ends where they are, and frees them again', async () => {
    const s0 = await two();
    const id = s0.views['']!.view.edges[0]!.id;
    const locked = lockEnds(s0, '', id, true);
    const was = edge(locked, id);
    expect(was.points).toEqual(edge(s0, id).points);
    expect([was.sourceAnchor?.side, was.targetAnchor?.side]).toEqual(['bottom', 'top']);
    const a = node(locked, 'a');
    const moved = moveNodes(locked, '', [{ id: 'b', x: a.x + a.width + 100, y: a.y }]);
    expect(edge(moved, id).targetAnchor).toEqual(was.targetAnchor);
    const freed = lockEnds(moved, '', id, false);
    expect(edge(freed, id).sourceAnchor ?? edge(freed, id).targetAnchor).toBeUndefined();
    expect(edge(freed, id).points).toHaveLength(2);
  });

  it('keeps an end the user fixed on a point, and only that one', async () => {
    const s0 = await two();
    const id = s0.views['']!.view.edges[0]!.id;
    const fixed = setAnchor(s0, '', id, 'source', { side: 'bottom', at: 0.25 });
    const a = node(fixed, 'a');
    const s = moveNodes(fixed, '', [{ id: 'b', x: a.x + a.width + 100, y: a.y }]);
    const e = edge(s, id);
    expect(e.sourceAnchor).toEqual({ side: 'bottom', at: 0.25 });
    expect(e.points[0]).toEqual(anchorPoint(node(s, 'a'), e.sourceAnchor!));
    expect(e.targetAnchor).toBeUndefined();
  });
});

describe('a free end takes one of its shape’s connection points (draw.io Snap to Point)', () => {
  /** How far along its side each end of the first line is. */
  const along = (s: Sidecar) => {
    const e = s.views['']!.view.edges[0]!;
    return [['source', e.points[0]!], ['target', e.points.at(-1)!]].map(([end, p]) => {
      const n = node(s, e[end as 'source' | 'target']);
      const q = p as { x: number; y: number };
      return Math.abs(q.y - n.y) < 1 || Math.abs(q.y - n.y - n.height) < 1 ? (q.x - n.x) / n.width : (q.y - n.y) / n.height;
    });
  };

  it.each([['rectangle', [0.25, 0.5, 0.75]], ['diamond', [0.5]]] as const)('wherever a %s is moved to', async (shape, points) => {
    const { sidecar: s0 } = await layoutDiagram(diagram(`a = ${shape} "A"\nb = ${shape} "B"\na -> b\n`));
    const a = node(s0, 'a');
    for (const [dx, dy] of [[40, 200], [90, 130], [200, 30], [260, -90], [-150, 75], [15, -180]]) {
      const s = moveNodes(s0, '', [{ id: 'b', x: a.x + dx!, y: a.y + dy! }]);
      for (const at of along(s)) expect(Math.min(...points.map((p) => Math.abs(p - at))), `${dx},${dy}: ${at}`).toBeLessThan(0.02);
    }
  });
});

describe('a line in and a line out of a box', () => {
  it('do not share a point, where they would look like one line passing by', async () => {
    const { sidecar: s0 } = await layoutDiagram(diagram('a = diamond "A"\nb = rectangle "B"\nc = rectangle "C"\na -> b\nb -> c\n'));
    const a = node(s0, 'a');
    const b = node(s0, 'b');
    const s = moveNodes(s0, '', [{ id: 'b', x: a.x + a.width + 20, y: b.y - 30 }]);
    const [into, out] = s.views['']!.view.edges;
    expect(into!.points.at(-1)).not.toEqual(out!.points[0]);
  });
});
