/**
 * Independent review of the canvas fixes (resize, anchors). Tests titled
 * "fixed: ..." tests were failing evidence in the review; they now guard the fixes.
 */
import { describe, expect, it } from 'vitest';
import { applyEdit, buildProject, type EditOp, type ProjectInput } from '@abstractify/core';
import { applyIdDeltas, anchorPoint, layoutDiagram, moveNodes, relayoutView, resizeNode, setAnchor, type Sidecar, type View } from '../src/index.js';

const project = (text: string): ProjectInput => ({ name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }) as unknown as ProjectInput;
const diagram = (text: string) => buildProject(project(text)).diagrams[0]!;
const view = (s: Sidecar, v = '') => s.views[v]!.view;
const node = (s: Sidecar, id: string, v = '') => view(s, v).nodes.find((n) => n.id === id)!;
const edge = (s: Sidecar, id: string, v = '') => view(s, v).edges.find((e) => e.id === id)!;
const lay = async (text: string, prev?: Sidecar) => (await layoutDiagram(diagram(text), prev)).sidecar;
const edit = (text: string, op: EditOp) => {
  const r = applyEdit(project(text), 'main.abs', op);
  if (!r.ok) throw new Error(r.error);
  return r;
};
/** Applies a text edit the way the editor does: id deltas, then layout on top. */
const step = async (text: string, s: Sidecar, op: EditOp) => {
  const r = edit(text, op);
  return { text: r.text, s: await lay(r.text, applyIdDeltas(s, r.idDeltas, r.connectionDeltas)), r };
};
type R = { x: number; y: number; width: number; height: number };
const inside = (c: R, f: R, pad = { top: 46, left: 22, right: 22, bottom: 22 }) =>
  c.x >= f.x + pad.left && c.y >= f.y + pad.top && c.x + c.width <= f.x + f.width - pad.right && c.y + c.height <= f.y + f.height - pad.bottom;
function segHits(a: { x: number; y: number }, b: { x: number; y: number }, r: R): boolean {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return x1 > r.x + 0.5 && x0 < r.x + r.width - 0.5 && y1 > r.y + 0.5 && y0 < r.y + r.height - 0.5;
}

const TEXT = 'web = rectangle "Web"\napi = rectangle "API"\nbox = container "Box" {\n  db = cylinder "DB"\n  cache = cylinder "Cache"\n}\nweb -> api\napi -> box.db\n';

describe('resize: frames and children', () => {
  it('resizing a frame from the top-left never leaves a child outside it', async () => {
    const s0 = await lay(TEXT);
    const box = node(s0, 'box');
    // Drag the top-left corner far down-right (shrinking).
    const s = resizeNode(s0, '', 'box', { x: box.x + 300, y: box.y + 300, width: Math.max(10, box.width - 300), height: Math.max(10, box.height - 300) });
    for (const id of ['box.db', 'box.cache']) expect(inside(node(s, id), node(s, 'box'))).toBe(true);
  });

  it('resizing a child up/left beyond its frame keeps it inside the padding', async () => {
    const s0 = await lay(TEXT);
    const db = node(s0, 'box.db');
    const s = resizeNode(s0, '', 'box.db', { x: db.x - 500, y: db.y - 500, width: db.width + 500, height: db.height + 500 });
    expect(inside(node(s, 'box.db'), node(s, 'box'))).toBe(true);
  });

  it('a child grown down/right makes the frame grow, and its siblings stay inside', async () => {
    const s0 = await lay(TEXT);
    const db = node(s0, 'box.db');
    const s = resizeNode(s0, '', 'box.db', { ...db, width: db.width + 400, height: db.height + 300 });
    for (const id of ['box.db', 'box.cache']) expect(inside(node(s, id), node(s, 'box'))).toBe(true);
  });

  it('fixed: resizeNode with a rect left of the frame padding pushes the node outside its frame (minimum-size branch)', async () => {
    const s0 = await lay(TEXT);
    const db = node(s0, 'box.db');
    const box = node(s0, 'box');
    // A tiny node dragged far left: clamped to the padding, then the minimum pushes left again.
    const s = resizeNode(s0, '', 'box.db', { x: box.x - 100, y: db.y, width: 1, height: db.height });
    const n = node(s, 'box.db');
    expect(n.width).toBeGreaterThanOrEqual(40);
    expect(inside(n, node(s, 'box'))).toBe(true);
  });

  it('a sized frame stays around its children after a sibling is added inside it', async () => {
    const s0 = await lay(TEXT);
    const box = node(s0, 'box');
    let s = resizeNode(s0, '', 'box', { ...box, width: box.width + 200, height: box.height + 100 });
    const { s: s2 } = await step(TEXT, s, { op: 'addElement', parent: 'box', id: 'q', kind: 'rectangle', label: 'Queue with a long label' });
    for (const id of ['box.db', 'box.cache', 'box.q']) expect(inside(node(s2, id), node(s2, 'box'))).toBe(true);
    s = s2;
    expect(s.views['']!.sized).toContain('box');
  });

  it('edges of a resized frame and of its children still end on their borders', async () => {
    const s0 = await lay(TEXT);
    const box = node(s0, 'box');
    const s = resizeNode(s0, '', 'box', { x: box.x - 60, y: box.y - 40, width: box.width + 120, height: box.height + 80 });
    const e = edge(s, 'api->box.db');
    const db = node(s, 'box.db');
    const last = e.points.at(-1)!;
    const onBorder = Math.abs(last.x - db.x) < 1 || Math.abs(last.x - db.x - db.width) < 1 || Math.abs(last.y - db.y) < 1 || Math.abs(last.y - db.y - db.height) < 1;
    expect(onBorder).toBe(true);
  });
});

describe('resize: sized through structural edits', () => {
  it('fixed: re-parenting a sized node keeps its size (and stays sized), rather than freezing a measured one', async () => {
    const s0 = await lay(TEXT);
    const web = node(s0, 'web');
    const s1 = resizeNode(s0, '', 'web', { ...web, width: 300, height: 140 });
    const { s: s2 } = await step(TEXT, s1, { op: 'move', path: 'web', parent: 'box' });
    expect(node(s2, 'box.web')).toMatchObject({ width: 300, height: 140 });
    expect(s2.views['']!.sized ?? []).toContain('box.web');
    expect(inside(node(s2, 'box.web'), node(s2, 'box'))).toBe(true);
  });

  it('rename of a sized node inside a frame carries the size', async () => {
    const s0 = await lay(TEXT);
    const db = node(s0, 'box.db');
    const s1 = resizeNode(s0, '', 'box.db', { ...db, width: 200, height: 120 });
    const { s: s2 } = await step(TEXT, s1, { op: 'rename', path: 'box.db', id: 'store' });
    expect(node(s2, 'box.store')).toMatchObject({ width: 200, height: 120 });
  });

  it('deleting a sized node drops it from `sized`', async () => {
    const s0 = await lay(TEXT);
    const web = node(s0, 'web');
    const s1 = resizeNode(s0, '', 'web', { ...web, width: 300 });
    const { s: s2 } = await step(TEXT, s1, { op: 'deleteElement', path: 'web' });
    expect(s2.views['']!.sized ?? []).not.toContain('web');
  });

  it('Re-layout drops anchors and keeps sizes (ADR-0043)', async () => {
    const s0 = await lay(TEXT);
    const web = node(s0, 'web');
    let s = resizeNode(s0, '', 'web', { ...web, width: 300 });
    s = setAnchor(s, '', 'web->api', 'source', { side: 'bottom', at: 0.25 });
    const r = await relayoutView(diagram(TEXT), s, '');
    expect(r.views['']!.sized).toEqual(['web']);
    expect(node(r, 'web').width).toBe(300);
    expect(edge(r, 'web->api').sourceAnchor).toBeUndefined();
  });
});

describe('resize: ports', () => {
  // How far a port's centre is from its side (ELK puts ports just outside the border); resizing keeps it.
  const offset = (p: { x: number; y: number; width: number; height: number; side: string }, n: { x: number; y: number; width: number; height: number }) => {
    const cx = p.x + p.width / 2, cy = p.y + p.height / 2;
    return { left: n.x - cx, right: cx - n.x - n.width, top: n.y - cy, bottom: cy - n.y - n.height }[p.side as 'left'];
  };
  const BLK = 'a = rectangle "A"\nm = container "M" {\n  collapsed: true\n  x = rectangle "X"\n  y = rectangle "Y"\n}\nb = rectangle "B"\na -> m.x\nm.y -> b\n';
  it('ports stay on the border of a resized block', async () => {
    const s0 = await lay(BLK);
    const m = node(s0, 'm');
    expect(m.role).toBe('block');
    const s = resizeNode(s0, '', 'm', { x: m.x - 30, y: m.y - 20, width: m.width + 140, height: m.height + 90 });
    const n = node(s, 'm');
    for (const p of n.ports) {
      const was = m.ports.find((q) => q.id === p.id)!;
      expect(Math.abs(offset(p, n) - offset(was, m)), `${p.id} ${p.side}`).toBeLessThanOrEqual(1);
    }
  });

  it('fixed: a port added to a sized (enlarged) block is drawn off its border after reconcile', async () => {
    const s0 = await lay(BLK);
    const m = node(s0, 'm');
    const s1 = resizeNode(s0, '', 'm', { ...m, width: m.width * 3, height: m.height * 3 });
    const t = BLK.replace('  y = rectangle "Y"\n', '  y = rectangle "Y"\n  z = rectangle "Z"\n') + 'b -> m.z\n';
    const s2 = await lay(t, s1);
    const n = node(s2, 'm');
    // Compared with a fresh measured layout of the same text: as far from its side (kept ports keep their side).
    const fresh = node(await lay(t), 'm');
    for (const p of n.ports) {
      const f = fresh.ports.find((q) => q.id === p.id)!;
      expect(Math.abs(offset(p, n) - offset(f, fresh)), `${p.id} ${p.side}`).toBeLessThanOrEqual(1);
    }
  });

  it('fixed: an anchor set on an end that has a port is stored but ignored by the router (silent no-op on the canvas)', async () => {
    const s0 = await lay(BLK);
    const id = view(s0).edges.find((e) => e.target === 'm')!.id;
    expect(edge(s0, id).targetPort).toBeDefined();
    const s = setAnchor(s0, '', id, 'target', { side: 'top', at: 0.1 });
    // Either setAnchor refuses an end with a port, or the route ends at the anchor.
    const stored = edge(s, id).targetAnchor;
    const ends = edge(s, id).points.at(-1)!;
    expect(stored === undefined || (ends.x === anchorPoint(node(s, 'm'), stored).x && ends.y === anchorPoint(node(s, 'm'), stored).y)).toBe(true);
  });
});

describe('anchors', () => {
  const routeLeavesPerpendicular = (pts: { x: number; y: number }[], side: string, atEnd: boolean) => {
    const [a, b] = atEnd ? [pts.at(-1)!, pts.at(-2)!] : [pts[0]!, pts[1]!];
    if (side === 'top') return a.x === b.x && b.y < a.y;
    if (side === 'bottom') return a.x === b.x && b.y > a.y;
    if (side === 'left') return a.y === b.y && b.x < a.x;
    return a.y === b.y && b.x > a.x;
  };

  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    for (const end of ['source', 'target'] as const) {
      it(`${end} anchored on ${side}: route ends there, leaves perpendicular, crosses no node`, async () => {
        const s0 = await lay(TEXT);
        const s = setAnchor(s0, '', 'web->api', end, { side, at: 0.75 });
        const e = edge(s, 'web->api');
        const n = node(s, end === 'source' ? 'web' : 'api');
        const p = end === 'source' ? e.points[0]! : e.points.at(-1)!;
        expect(p).toEqual(anchorPoint(n, { side, at: 0.75 }));
        expect(routeLeavesPerpendicular(e.points, side, end === 'target')).toBe(true);
        for (const o of view(s).nodes.filter((x) => x.role !== 'frame')) {
          for (let i = 0; i + 1 < e.points.length; i++) expect(segHits(e.points[i]!, e.points[i + 1]!, o), `crosses ${o.id}`).toBe(false);
        }
      });
    }
  }

  it('anchors follow a rename of an end (connection id changes)', async () => {
    const s0 = await lay(TEXT);
    const s1 = setAnchor(s0, '', 'web->api', 'target', { side: 'bottom', at: 0.25 });
    const { s: s2 } = await step(TEXT, s1, { op: 'rename', path: 'api', id: 'svc' });
    expect(edge(s2, 'web->svc').targetAnchor).toEqual({ side: 'bottom', at: 0.25 });
    expect(edge(s2, 'web->svc').points.at(-1)).toEqual(anchorPoint(node(s2, 'svc'), { side: 'bottom', at: 0.25 }));
  });

  it('duplicate connections: deleting the first keeps the second its own anchor', async () => {
    const t = TEXT + 'web -> api\n';
    const s0 = await lay(t);
    const ids = view(s0).edges.filter((e) => e.source === 'web' && e.target === 'api').map((e) => e.id);
    expect(ids.length).toBe(2);
    const [first, second] = ids as [string, string];
    let s = setAnchor(s0, '', second, 'source', { side: 'top', at: 0.25 });
    const conn = edge(s, first).connection;
    const { s: s2, r } = await step(t, s, { op: 'deleteConnection', id: conn });
    const left = view(s2).edges.filter((e) => e.source === 'web' && e.target === 'api');
    expect(left.length).toBe(1);
    expect(left[0]!.sourceAnchor, JSON.stringify(r.connectionDeltas)).toEqual({ side: 'top', at: 0.25 });
    s = s2;
  });

  it('duplicate connections: deleting the second does not move its anchor to the first', async () => {
    const t = TEXT + 'web -> api\n';
    const s0 = await lay(t);
    const ids = view(s0).edges.filter((e) => e.source === 'web' && e.target === 'api').map((e) => e.id);
    const [, second] = ids as [string, string];
    const s = setAnchor(s0, '', second, 'source', { side: 'top', at: 0.25 });
    const { s: s2 } = await step(t, s, { op: 'deleteConnection', id: edge(s, second).connection });
    expect(view(s2).edges.find((e) => e.source === 'web' && e.target === 'api')!.sourceAnchor).toBeUndefined();
  });

  it('reconnect to another node drops the anchor on the moved end (reconcile)', async () => {
    const s0 = await lay(TEXT);
    const s1 = setAnchor(s0, '', 'web->api', 'target', { side: 'top', at: 0.25 });
    const { s: s2 } = await step(TEXT, s1, { op: 'reconnect', id: 'web->api', to: { path: 'box.cache' } });
    expect(edge(s2, 'web->box.cache').targetAnchor).toBeUndefined();
  });

  it('a moved anchored node keeps its end on the same spot', async () => {
    const s0 = await lay(TEXT);
    const s1 = setAnchor(s0, '', 'web->api', 'target', { side: 'left', at: 0.25 });
    const api = node(s1, 'api');
    const s2 = moveNodes(s1, '', [{ id: 'api', x: api.x + 50, y: api.y + 200 }]);
    expect(edge(s2, 'web->api').points.at(-1)).toEqual(anchorPoint(node(s2, 'api'), { side: 'left', at: 0.25 }));
  });

  it('fixed: an anchor on the frame end of an inward edge (child to its own frame) is stored but ignored', async () => {
    const t = 'box = container "Box" {\n  db = cylinder "DB"\n}\nbox -> box.db\n';
    const s0 = await lay(t);
    const e0 = view(s0).edges[0]!;
    const s = setAnchor(s0, '', e0.id, 'source', { side: 'bottom', at: 0.5 });
    const e = edge(s, e0.id);
    const stored = e.sourceAnchor;
    expect(stored === undefined || JSON.stringify(e.points[0]) === JSON.stringify(anchorPoint(node(s, 'box'), stored))).toBe(true);
  });

  it('anchors in a drill-in view are independent of the top view', async () => {
    const t = 'box = container "Box" {\n  db = cylinder "DB"\n  cache = cylinder "Cache"\n}\nbox.db -> box.cache\n';
    const s0 = await lay(t);
    const id = view(s0, 'box').edges[0]!.id;
    const s = setAnchor(s0, 'box', id, 'target', { side: 'bottom', at: 0.75 });
    expect(edge(s, id, 'box').points.at(-1)).toEqual(anchorPoint(node(s, 'box.cache', 'box'), { side: 'bottom', at: 0.75 }));
    expect(edge(s, id).targetAnchor).toBeUndefined();
  });

  it('a round shape anchored at a side middle attaches on the outline', async () => {
    const t = 'a = circle "A"\nb = rectangle "B"\na -> b\n';
    const s0 = await lay(t);
    const s = setAnchor(s0, '', 'a->b', 'source', { side: 'bottom', at: 0.5 });
    const a = node(s, 'a');
    expect(edge(s, 'a->b').points[0]).toEqual({ x: Math.round(a.x + a.width / 2), y: a.y + a.height });
  });
});

describe('View sanity', () => {
  it('sized list is only written when non-empty', async () => {
    const s0 = await lay(TEXT);
    const s = moveNodes(s0, '', [{ id: 'web', x: 400, y: 400 }]);
    expect('sized' in s.views['']!).toBe(false);
    void ({} as View);
  });
});
