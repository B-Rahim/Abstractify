import { describe, expect, it } from 'vitest';
import { buildProject, type ProjectInput } from '@abstractify/core';
import { layoutDiagram, moveNodes, relayoutView, setBends, upgradeSidecar, type Sidecar } from '../src/index.js';

const TEXT = 'web = rectangle "Web"\napi = rectangle "API"\nbox = container "Box" {\n  db = cylinder "DB"\n  cache = cylinder "Cache"\n}\nweb -> api\napi -> box.db\nbox.db -> box.cache\n';
const project = (text: string): ProjectInput => ({ name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }) as unknown as ProjectInput;
const diagram = (text: string) => buildProject(project(text)).diagrams[0]!;
const node = (s: Sidecar, id: string) => s.views['']!.view.nodes.find((n) => n.id === id)!;
const edge = (s: Sidecar, id: string) => s.views['']!.view.edges.find((e) => e.id === id)!;

/** A detour: for a vertical line, out sideways and back; otherwise up from the first point, across and down to the last. */
function detour(s: Sidecar, id: string, lift = 120) {
  const pts = edge(s, id).points;
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  if (a.x === b.x) {
    const dir = Math.sign(b.y - a.y) || 1;
    return [a, { x: a.x, y: a.y + 15 * dir }, { x: a.x + lift, y: a.y + 15 * dir }, { x: a.x + lift, y: b.y - 15 * dir }, { x: b.x, y: b.y - 15 * dir }, b];
  }
  const y = Math.min(a.y, b.y) - lift;
  return [a, { x: a.x, y }, { x: b.x, y }, b];
}

/** The route passes through each point, in order, on its segments. */
function passesThrough(route: { x: number; y: number }[], pts: { x: number; y: number }[]) {
  let i = 0;
  for (const p of pts) {
    let found = false;
    for (; i < route.length - 1; i++) {
      const a = route[i]!;
      const b = route[i + 1]!;
      const on = (a.x === b.x && p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)) || (a.y === b.y && p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x));
      if (on) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

const orthogonal = (pts: { x: number; y: number }[]) => pts.every((p, i) => i === 0 || p.x === pts[i - 1]!.x || p.y === pts[i - 1]!.y);

describe('setBends (hand-shaped routes, ADR-0024)', () => {
  it('keeps the route as drawn, stores its inner corners, and keeps both through later edits', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const shape = detour(sidecar, 'web->api');
    const s = setBends(sidecar, '', 'web->api', shape);
    expect(edge(s, 'web->api').points).toEqual(shape);
    expect(edge(s, 'web->api').bends).toEqual(shape.slice(1, -1));
    const later = (await layoutDiagram(diagram(TEXT + 'extra = rectangle "Extra"\n'), s)).sidecar;
    expect(edge(later, 'web->api').points).toEqual(shape);
    expect(edge(later, 'web->api').bends).toEqual(shape.slice(1, -1));
  });

  it('routes only from a moved end to the nearest bend; the bends stay', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const shape = detour(sidecar, 'web->api');
    const s = setBends(sidecar, '', 'web->api', shape);
    const web = node(s, 'web');
    const moved = moveNodes(s, '', [{ id: 'web', x: web.x + 200, y: web.y + 10 }]);
    const e = edge(moved, 'web->api');
    expect(e.bends).toEqual(shape.slice(1, -1));
    expect(orthogonal(e.points)).toBe(true);
    expect(passesThrough(e.points, shape.slice(1))).toBe(true);
    // It still starts on web's border.
    const w = node(moved, 'web');
    const p0 = e.points[0]!;
    expect(p0.x >= w.x && p0.x <= w.x + w.width && p0.y >= w.y && p0.y <= w.y + w.height).toBe(true);
    expect([w.x, w.x + w.width].includes(p0.x) || [w.y, w.y + w.height].includes(p0.y)).toBe(true);
  });

  it('drops the bends a moved end now covers, and routes to the next one', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const shape = detour(sidecar, 'web->api');
    const s = setBends(sidecar, '', 'web->api', shape);
    const web = node(s, 'web');
    // Web moves down over the first bend.
    const moved = moveNodes(s, '', [{ id: 'web', x: web.x, y: shape[1]!.y - 10 - web.height + 20 }]);
    const w = node(moved, 'web');
    const e = edge(moved, 'web->api');
    const covered = (p: { x: number; y: number }) => p.x >= w.x && p.x <= w.x + w.width && p.y >= w.y && p.y <= w.y + w.height;
    expect(covered(shape[1]!)).toBe(true);
    expect(e.bends?.some(covered)).toBe(false);
    expect(e.bends).toEqual(shape.slice(1, -1).filter((p) => !covered(p)));
    expect(orthogonal(e.points)).toBe(true);
  });

  it('moves the bends with both ends when they move together', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const shape = detour(sidecar, 'box.db->box.cache', 30);
    const s = setBends(sidecar, '', 'box.db->box.cache', shape);
    const box = node(s, 'box');
    const moved = moveNodes(s, '', [{ id: 'box', x: box.x + 50, y: box.y + 20 }]);
    expect(edge(moved, 'box.db->box.cache').bends).toEqual(shape.slice(1, -1).map((p) => ({ x: p.x + 50, y: p.y + 20 })));
  });

  it('Reset route and Re-layout drop the bends', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const s = setBends(sidecar, '', 'web->api', detour(sidecar, 'web->api'));
    const reset = setBends(s, '', 'web->api', undefined);
    expect(edge(reset, 'web->api').bends).toBeUndefined();
    expect(edge(reset, 'web->api').points).toEqual(edge(sidecar, 'web->api').points);
    const fresh = await relayoutView(diagram(TEXT), s, '');
    expect(edge(fresh, 'web->api').bends).toBeUndefined();
  });

  describe('kinks of a few pixels', () => {
    /** web and api in line, the middle of the line `by` aside. */
    const kinked = async (by: number) => {
      let { sidecar: s } = await layoutDiagram(diagram(TEXT));
      const web = node(s, 'web');
      const api = node(s, 'api');
      s = moveNodes(s, '', [{ id: 'web', x: 0, y: 0 }, { id: 'api', x: Math.round((web.width - api.width) / 2), y: 300 }]);
      s = setBends(s, '', 'web->api', undefined);
      const [a, b] = [{ x: web.width / 2, y: web.height }, { x: web.width / 2, y: 300 }];
      return { s, a, b, shape: [a, { x: a.x, y: 130 }, { x: a.x + by, y: 130 }, { x: a.x + by, y: 200 }, { x: b.x, y: 200 }, b] };
    };

    it('are not kept when a route is shaped', async () => {
      const { s, a, b, shape } = await kinked(-3);
      const e = edge(setBends(s, '', 'web->api', shape), 'web->api');
      expect(e.points).toEqual([a, b]);
      expect(e.bends).toBeUndefined();
    });

    it('go when a box of an older shape is moved', async () => {
      const { s, shape } = await kinked(-1);
      const old: Sidecar = structuredClone(s);
      Object.assign(edge(old, 'web->api'), { points: shape, bends: shape.slice(1, -1), sourceAnchor: { side: 'bottom', at: 0.5 }, targetAnchor: { side: 'top', at: 0.5 } });
      const e = edge(moveNodes(old, '', [{ id: 'web', x: 0, y: -10 }]), 'web->api');
      expect(e.points).toHaveLength(2);
      expect(e.bends).toBeUndefined();
    });

    it('go when an older file is opened; anything else is read as it is', async () => {
      const { s, a, b, shape } = await kinked(-1);
      const old: Sidecar = structuredClone(s);
      Object.assign(edge(old, 'web->api'), { points: shape, bends: shape.slice(1, -1) });
      const opened = upgradeSidecar(old);
      expect(edge(opened, 'web->api').points).toEqual([a, b]);
      expect(edge(opened, 'web->api').bends).toBeUndefined();
      expect(upgradeSidecar(opened)).toBe(opened);
    });

    it('a step made on purpose stays', async () => {
      const { s, shape } = await kinked(-12);
      const e = edge(setBends(s, '', 'web->api', shape), 'web->api');
      expect(e.points).toEqual(shape);
      expect(e.bends).toEqual(shape.slice(1, -1));
    });
  });

  it('a straight line has no bends to keep', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    const pts = edge(sidecar, 'web->api').points;
    const s = setBends(sidecar, '', 'web->api', [pts[0]!, pts[0]!, pts[0]!]);
    expect(s).toBe(sidecar);
  });
});
