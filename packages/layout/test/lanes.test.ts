import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { emptySidecar, layoutDiagram, moveNodes, resizeNode, type Sidecar, type View } from '../src/index.js';

const diagram = (text: string) => buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }).diagrams[0]!;
const lay = async (text: string, prev: Sidecar = emptySidecar()) => layoutDiagram(diagram(text), prev);
const node = (v: View, id: string) => v.nodes.find((n) => n.id === id)!;
const mid = (v: View, id: string) => ((n) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 }))(node(v, id));

const ORDER = `page: flowchart
guest = lane "Guest" {
  start = oval "Start"
  keep = diamond "Keep it?"
  done = oval "Done"
}
kiosk = lane "Kiosk" {
  count = rounded "Countdown"
  show = rounded "Show the picture"
}
backend = lane "Backend" {
  shoot = rounded "Take the photo"
  save = rounded "Save it"
}
guest.start -> kiosk.count
kiosk.count -> backend.shoot
backend.shoot -> backend.save
backend.save -> kiosk.show
kiosk.show -> guest.keep
guest.keep -> kiosk.count "no, again"
guest.keep -> guest.done "yes"
`;

/** Lanes touch each other, are equally high, and hold their steps. */
function expectRow(v: View, ids: string[]) {
  const lanes = ids.map((id) => node(v, id));
  for (const [i, l] of lanes.entries()) {
    expect([l.y, l.height], l.id).toEqual([lanes[0]!.y, lanes[0]!.height]);
    if (i) expect(l.x, l.id).toBe(lanes[i - 1]!.x + lanes[i - 1]!.width);
    for (const n of v.nodes.filter((k) => k.parent === l.id)) {
      expect(n.x, n.id).toBeGreaterThanOrEqual(l.x);
      expect(n.x + n.width, n.id).toBeLessThanOrEqual(l.x + l.width);
      expect(n.y, n.id).toBeGreaterThan(l.y);
      expect(n.y + n.height, n.id).toBeLessThanOrEqual(l.y + l.height);
    }
  }
}

// Lanes of a flowchart (ADR-0041).
describe('lanes', () => {
  it('stand side by side in the order they are written, equally high', async () => {
    const v = (await lay(ORDER)).views[0]!;
    expectRow(v, ['guest', 'kiosk', 'backend']);
    expect(v.nodes.filter((n) => n.lane).map((n) => n.id)).toEqual(['guest', 'kiosk', 'backend']);
  });

  it('share rows, so the flow reads across and down, and a loop lifts nothing', async () => {
    const v = (await lay(ORDER)).views[0]!;
    // Beside each other: a step handed over to a lane that is free there.
    expect(mid(v, 'kiosk.count').y).toBe(mid(v, 'guest.start').y);
    expect(mid(v, 'kiosk.show').y).toBe(mid(v, 'backend.save').y);
    const down = ['guest.start', 'backend.save', 'guest.done'].map((id) => mid(v, id).y);
    expect([...down].sort((a, b) => a - b)).toEqual(down);
    expect(mid(v, 'guest.keep').y).toBeGreaterThan(mid(v, 'kiosk.count').y);
  });

  it('have lines around the steps, ending on them', async () => {
    const v = (await lay(ORDER)).views[0]!;
    expect(v.edges).toHaveLength(7);
    for (const e of v.edges) {
      expect(e.points.length, e.id).toBeGreaterThan(1);
      for (const n of v.nodes.filter((k) => !k.lane && k.id !== e.source && k.id !== e.target)) {
        for (let i = 1; i < e.points.length; i++) {
          const [a, b] = [e.points[i - 1]!, e.points[i]!];
          const over = Math.min(a.x, b.x) < n.x + n.width && Math.max(a.x, b.x) > n.x && Math.min(a.y, b.y) < n.y + n.height && Math.max(a.y, b.y) > n.y;
          expect(over, `${e.id} over ${n.id}`).toBe(false);
        }
      }
    }
  });

  it('go straight to a step beside them, whatever leaves that step', async () => {
    const v = (await lay('page: flowchart\na = lane {\n  o = rounded\n}\nb = lane {\n  q = diamond\n  x = rounded\n  y = rounded\n}\na.o -> b.q\nb.q -> b.x "yes"\nb.q -> b.y "no"\n')).views[0]!;
    expect(v.edges.find((e) => e.id === 'a.o->b.q')!.points).toHaveLength(2);
  });

  it('answers of one question stand beside each other', async () => {
    const v = (await lay('page: flowchart\na = lane {\n  q = diamond\n  x = rounded\n  y = rounded\n}\na.q -> a.x "yes"\na.q -> a.y "no"\n')).views[0]!;
    expect(mid(v, 'a.x').y).toBe(mid(v, 'a.y').y);
    expect(mid(v, 'a.x').x).toBeLessThan(mid(v, 'a.y').x);
  });

  it('are shown while empty, and never closed', async () => {
    const v = (await lay('page: flowchart\na = lane\nb = lane { collapsed: true\n  x = rounded\n}\n')).views;
    expect(v).toHaveLength(1);
    expectRow(v[0]!, ['a', 'b']);
    expect(node(v[0]!, 'b.x')).toBeDefined();
  });

  it('change places when one is dragged, with what is in them', async () => {
    const { sidecar } = await lay(ORDER);
    const v = sidecar.views['']!.view;
    const lane = node(v, 'backend');
    const inside = mid(v, 'backend.save').x - lane.x;
    const after = moveNodes(sidecar, '', [{ id: 'backend', x: node(v, 'guest').x - 40, y: lane.y + 90 }]).views['']!.view;
    expectRow(after, ['backend', 'guest', 'kiosk']);
    expect(node(after, 'backend').x).toBe(node(v, 'guest').x);
    expect(mid(after, 'backend.save').x - node(after, 'backend').x).toBe(inside);
    expect(mid(after, 'backend.save').y).toBe(mid(v, 'backend.save').y);
    // The lines find their sides anew: straight to the neighbour, not around the step.
    expect(after.edges.find((e) => e.id === 'backend.save->kiosk.show')!.points.length).toBeLessThanOrEqual(4);
  });

  it('grow with a step dragged past their side, and the others make room', async () => {
    const { sidecar } = await lay(ORDER);
    const v = sidecar.views['']!.view;
    const s = node(v, 'guest.start');
    const lane = node(v, 'guest');
    const after = moveNodes(sidecar, '', [{ id: 'guest.start', x: lane.x + lane.width - 30, y: s.y }]).views['']!.view;
    expectRow(after, ['guest', 'kiosk', 'backend']);
    expect(node(after, 'guest').width).toBeGreaterThan(lane.width);
    // Out of the left side it grows to the left, and the other lanes stay.
    const left = moveNodes(sidecar, '', [{ id: 'guest.start', x: lane.x - 60, y: s.y }]).views['']!.view;
    expectRow(left, ['guest', 'kiosk', 'backend']);
    expect(node(left, 'kiosk').x).toBe(node(v, 'kiosk').x);
  });

  it('stay equally high when one is resized', async () => {
    const { sidecar } = await lay(ORDER);
    const l = node(sidecar.views['']!.view, 'kiosk');
    for (const height of [l.height + 120, l.height - 200]) {
      expectRow(resizeNode(sidecar, '', 'kiosk', { ...l, height, width: l.width + 50 }).views['']!.view, ['guest', 'kiosk', 'backend']);
    }
  });

  it('keep what was placed when a lane or a step is added', async () => {
    const { sidecar } = await lay(ORDER);
    const old = sidecar.views['']!.view;
    const more = await lay(ORDER.replace('  save = rounded', '  log = rounded "Log it"\n  save = rounded').replace('guest.start ->', 'staff = lane "Staff"\nbackend.save -> backend.log\nguest.start ->'), sidecar);
    const v = more.views[0]!;
    expectRow(v, ['guest', 'kiosk', 'backend', 'staff']);
    for (const id of ['guest.start', 'guest.keep', 'kiosk.count']) expect(mid(v, id), id).toEqual(mid(old, id));
  });
});

describe('a flowchart without lanes', () => {
  const FLOW = 'page: flowchart\na = oval\nb = rounded\nc = diamond\nd = diamond\ne = oval\na -> b\nb -> c\nc -> b "no"\nc -> d "yes"\nd -> b "again"\nd -> e "done"\n';
  it('reads in the order it is written, whatever goes back', async () => {
    const v = (await lay(FLOW)).views[0]!;
    const { x, y } = { x: ['a', 'b', 'c', 'd', 'e'].map((id) => mid(v, id).x), y: ['a', 'b', 'c', 'd', 'e'].map((id) => mid(v, id).y) };
    const rising = (n: number[]) => n.every((k, i) => !i || k > n[i - 1]!);
    expect(rising(x) || rising(y)).toBe(true);
  });

  it('is arranged again when a page becomes one, unless a step was placed by hand', async () => {
    const plain = FLOW.replace('page: flowchart\n', '');
    const first = await lay(plain);
    const fresh = (await lay(FLOW)).views[0]!;
    expect((await lay(FLOW, first.sidecar)).views[0]!.nodes).toEqual(fresh.nodes);
    const placed = moveNodes(first.sidecar, '', [{ id: 'e', x: 900, y: 900 }]);
    expect(node((await lay(FLOW, placed)).views[0]!, 'e')).toMatchObject({ x: 900, y: 900 });
  });
});
