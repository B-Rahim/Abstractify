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
    const moved = moveNodes(s, '', [{ id: 'web', x: web.x + 200, y: web.y + 2 }]);
    const e = edge(moved, 'web->api');
    expect(e.bends).toEqual(shape.slice(1, -1));
    expect(orthogonal(e.points)).toBe(true);
    // Web is past the first corner now: the line doesn't turn back for it, but joins the stretch where web is.
    expect(passesThrough(e.points, shape.slice(2))).toBe(true);
    // It still starts on web's border.
    const w = node(moved, 'web');
    const p0 = e.points[0]!;
    expect(p0.x >= w.x && p0.x <= w.x + w.width && p0.y >= w.y && p0.y <= w.y + w.height).toBe(true);
    expect([w.x, w.x + w.width].includes(p0.x) || [w.y, w.y + w.height].includes(p0.y)).toBe(true);
  });

  it('the step next to a box moves ahead of it when the box moves over it; the other bends stay', async () => {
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
    expect(e.bends!.slice(0, 2)).toEqual(shape.slice(1, 3).map((p) => ({ x: p.x, y: w.y + w.height + 12 })));
    expect(e.bends!.slice(2)).toEqual(shape.slice(3, -1));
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

describe('a box moved along a shaped route (the user\'s report, 2026-12-24)', () => {
  const pair = (a: { x: number; y: number }, b: { x: number; y: number }, source: 'right' | 'bottom', target: 'left' | 'top', points: { x: number; y: number }[]): Sidecar => {
    const box = (id: string, p: { x: number; y: number }) => ({ id, ...p, width: 120, height: 54, ports: [], role: 'element', label: id });
    const e = { id: 'a->b', source: 'a', target: 'b', sourceAnchor: { side: source, at: 0.5 }, targetAnchor: { side: target, at: 0.5 }, points, bends: points.slice(1, -1) };
    return { version: 2, views: { '': { view: { id: '', nodes: [box('a', a), box('b', b)], edges: [e], width: 800, height: 800 } } } } as unknown as Sidecar;
  };
  const drag = (s: Sidecar, id: string, x: number, y: number) => moveNodes(s, '', [{ id, x, y }]);
  const route = (s: Sidecar) => edge(s, 'a->b').points;
  /** No stretch runs back over the one before it, and none goes against the way from a to b. */
  const onward = (pts: { x: number; y: number }[], axis: 'x' | 'y') => pts.every((p, i) => !i || p[axis] >= pts[i - 1]![axis]);
  /** a and b level, the line between them slid 67 px down. */
  const slid = () => pair({ x: 24, y: 392 }, { x: 424, y: 392 }, 'right', 'left', [{ x: 144, y: 419 }, { x: 164, y: 419 }, { x: 164, y: 486 }, { x: 404, y: 486 }, { x: 404, y: 419 }, { x: 424, y: 419 }]);
  const down = () => pair({ x: -175, y: 62 }, { x: -84, y: 603 }, 'bottom', 'top', [{ x: -115, y: 116 }, { x: -115, y: 147 }, { x: -24, y: 147 }, { x: -24, y: 603 }]);

  it('a long line becomes straight where the boxes are level', () => {
    for (let x = -100; x <= -68; x++) expect(onward(route(drag(down(), 'a', x, 62)), 'y'), `x ${x}`).toBe(true);
    const e = edge(drag(down(), 'a', -84, 62), 'a->b');
    expect(e.points).toEqual([{ x: -24, y: 116 }, { x: -24, y: 603 }]);
    expect(e.bends).toBeUndefined();
  });

  it('the line never turns back for corners the box has passed', () => {
    for (let dx = -20; dx <= 200; dx += 3) {
      for (const dy of [-60, 0, 30, 66, 120]) {
        const pts = route(drag(slid(), 'a', 24 + dx, 392 + dy));
        expect(onward(pts, 'x') && orthogonal(pts), `${dx},${dy}: ${JSON.stringify(pts)}`).toBe(true);
        // The stretch placed by hand stays at its height.
        expect(pts.some((p, i) => i && Math.abs(p.y - 486) <= 1 && pts[i - 1]!.y === p.y && p.x - pts[i - 1]!.x > 40), `${dx},${dy}`).toBe(true);
      }
    }
  });

  it('nor from the other end', () => {
    for (let dx = 20; dx >= -200; dx -= 3) {
      const pts = route(drag(slid(), 'b', 424 + dx, 440));
      expect(onward(pts, 'x') && orthogonal(pts), `${dx}: ${JSON.stringify(pts)}`).toBe(true);
    }
  });

  it('the line waits where it was placed until the box is level with it', () => {
    for (let y = 440; y <= 480; y++) {
      const pts = route(drag(slid(), 'a', 24, y));
      const off = Math.abs(y + 27 - 486);
      expect(pts[off > 1 ? 2 : 0]!.y, `y ${y}`).toBe(off > 1 ? 486 : y + 27);
    }
  });

  it('and stays there when the box is moved away again', () => {
    const level = drag(slid(), 'a', 24, 459);
    expect(route(level)).toEqual([{ x: 144, y: 486 }, { x: 404, y: 486 }, { x: 404, y: 419 }, { x: 424, y: 419 }]);
    const away = [{ x: 144, y: 516 }, { x: 164, y: 516 }, { x: 164, y: 486 }, { x: 404, y: 486 }, { x: 404, y: 419 }, { x: 424, y: 419 }];
    expect(route(drag(level, 'a', 24, 489))).toEqual(away);
    // Also after another part of the line was slid, and through a saved file.
    const other = setBends(level, '', 'a->b', [{ x: 144, y: 486 }, { x: 380, y: 486 }, { x: 380, y: 419 }, { x: 424, y: 419 }]);
    expect(route(drag(upgradeSidecar(structuredClone(other)), 'a', 24, 489)).slice(0, 4)).toEqual([...away.slice(0, 3), { x: 380, y: 486 }]);
  });
});
