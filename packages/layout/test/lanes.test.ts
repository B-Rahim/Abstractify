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

/** How far two lines run on top of each other, or so close that they look like one. */
function shared(a: View['edges'][number], b: View['edges'][number]): number {
  const parts = (e: typeof a) => e.points.slice(1).map((q, i) => {
    const p = e.points[i]!;
    const down = p.x === q.x;
    return { down, at: down ? p.x : p.y, lo: down ? Math.min(p.y, q.y) : Math.min(p.x, q.x), hi: down ? Math.max(p.y, q.y) : Math.max(p.x, q.x) };
  });
  return parts(a).flatMap((s) => parts(b).map((t) => (s.down === t.down && Math.abs(s.at - t.at) <= 2 ? Math.max(0, Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo)) : 0))).reduce((x, y) => x + y, 0);
}

/** How often two lines cross. */
function crossings(a: View['edges'][number], b: View['edges'][number]): number {
  let n = 0;
  for (const [e, f] of [[a, b], [b, a]] as const)
    for (let i = 1; i < e.points.length; i++) for (let k = 1; k < f.points.length; k++) {
      const [p, q, r, s] = [e.points[i - 1]!, e.points[i]!, f.points[k - 1]!, f.points[k]!];
      if (p.x === q.x && r.y === s.y && Math.min(r.x, s.x) < p.x && p.x < Math.max(r.x, s.x) && Math.min(p.y, q.y) < r.y && r.y < Math.max(p.y, q.y)) n++;
    }
  return n;
}
/** Every pair of lines that cross or run on top of each other. */
const tangles = (v: View) => v.edges.flatMap((a, i) => v.edges.slice(i + 1).filter((b) => crossings(a, b) || shared(a, b)).map((b) => `${a.id} / ${b.id}`));

/** Every line starts and ends on the border of its step. */
function expectAttached(v: View) {
  for (const e of v.edges) {
    for (const [id, p] of [[e.source, e.points[0]!], [e.target, e.points.at(-1)!]] as const) {
      const n = node(v, id);
      const off = Math.max(n.x - p.x, p.x - n.x - n.width, n.y - p.y, p.y - n.y - n.height, Math.min(p.x - n.x, n.x + n.width - p.x, p.y - n.y, n.y + n.height - p.y));
      expect(off, `${e.id} at ${id}`).toBeLessThanOrEqual(1);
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

  it('leave a step where it is dropped, on either side of its lane', async () => {
    const { sidecar } = await lay(ORDER);
    const v = sidecar.views['']!.view;
    const lane = node(v, 'kiosk');
    const s = node(v, 'kiosk.count');
    for (const x of [lane.x - 120, lane.x + 4, lane.x + lane.width - s.width - 4, lane.x + lane.width + 60]) {
      const after = moveNodes(sidecar, '', [{ id: s.id, x: Math.round(x), y: s.y }]).views['']!.view;
      expect(node(after, s.id).x, `dropped at ${x}`).toBe(Math.round(x));
      expectRow(after, ['guest', 'kiosk', 'backend']);
      // Both neighbours keep their width, and a line's ends are on its steps.
      for (const id of ['guest', 'backend']) expect(node(after, id).width).toBe(node(v, id).width);
      expectAttached(after);
    }
  });

  it('are not moved while a step is dragged: only its lines follow', async () => {
    const { sidecar } = await lay(ORDER);
    const v = sidecar.views['']!.view;
    const lane = node(v, 'kiosk');
    const s = node(v, 'kiosk.count');
    for (const x of [lane.x - 120, lane.x + lane.width - 20]) {
      const during = moveNodes(sidecar, '', [{ id: s.id, x: Math.round(x), y: s.y }], true).views['']!.view;
      expect(during.nodes.filter((n) => n.id !== s.id)).toEqual(v.nodes.filter((n) => n.id !== s.id));
      expectAttached(during);
    }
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

// Boxes stand on whole pixels, so the middles of an odd and an even one differ by half a pixel.
describe('an answer that goes back', () => {
  const text = (rate: string, pass: string) => `page: flowchart
team = lane "Team" {
  train = rounded "Train"
  samples = rounded "Convert the recordings"
  publish = rounded "Publish"
}
listeners = lane "Listeners" {
  rate = rounded "${rate}"
  pass = diamond "${pass}"
}
team.train -> team.samples
team.samples -> listeners.rate
listeners.rate -> listeners.pass
listeners.pass -> team.publish "yes"
listeners.pass -> team.train "no"
`;
  const RATES = ['Rate the samples blind', 'Rate the samples blindl', 'Rate the samples', 'Rate them all'];
  const PASSES = ['Dialect kept and voice natural?', 'Dialect kept, voice natural?', 'Is the dialect kept?', 'Is the dialect kept now?'];

  it('leaves the question where no line arrives, whatever the widths of the boxes', async () => {
    const apart = new Set<number>();
    for (const r of RATES) for (const p of PASSES) {
      const v = (await lay(text(r, p))).views[0]!;
      apart.add(Math.abs(mid(v, 'listeners.rate').x - mid(v, 'listeners.pass').x));
      const [into, no] = [v.edges.find((e) => e.source === 'listeners.rate')!, v.edges.find((e) => e.label === 'no')!];
      expect(shared(into, no), `${r} / ${p}`).toBe(0);
    }
    expect([...apart].sort()).toEqual([0, 0.5]); // both cases were tried
  });

  it('and so it does when only that line is drawn again', async () => {
    const { sidecar } = await lay(text(RATES[0]!, PASSES[0]!).replace('listeners.pass -> team.train "no"\n', ''));
    const v = (await lay(text(RATES[0]!, PASSES[0]!), sidecar)).views[0]!;
    expect(shared(v.edges.find((e) => e.source === 'listeners.rate')!, v.edges.find((e) => e.label === 'no')!)).toBe(0);
  });
});

describe('a choice between several options', () => {
  const OPTIONS = ['card', 'cash', 'transfer', 'voucher', 'points'];
  const text = (n: number, after: boolean, order = OPTIONS.slice(0, n)) => `page: flowchart
buyer = lane "Buyer" {
  start = oval "Order ready"
  how = diamond "How do they pay?"
}
shop = lane "Shop" {
${OPTIONS.slice(0, n).map((o) => `  ${o} = rounded "Take the ${o}"`).join('\n')}
${after ? '  receipt = rounded "Print the receipt"\n' : ''}}
buyer.start -> buyer.how
${order.map((o) => `buyer.how -> shop.${o} "${o}"`).join('\n')}
${after ? order.map((o) => `shop.${o} -> shop.receipt`).join('\n') : ''}
`;

  it.each([2, 3, 4, 5])('%i options: no line crosses another or runs over it', async (n) => {
    const v = (await lay(text(n, false))).views[0]!;
    expect(tangles(v)).toEqual([]);
    expectAttached(v);
  });

  it('each leaves from a place of its own', async () => {
    const v = (await lay(text(5, true))).views[0]!;
    const from = v.edges.filter((e) => e.source === 'buyer.how').map((e) => e.points[0]!);
    for (const [i, p] of from.entries()) for (const q of from.slice(i + 1)) expect(Math.abs(p.x - q.x) + Math.abs(p.y - q.y)).toBeGreaterThan(8);
  });

  it('a single way out still leaves from the middle of a side', async () => {
    const v = (await lay(ORDER)).views[0]!;
    for (const e of v.edges) {
      const [n, p] = [mid(v, e.source), e.points[0]!];
      expect(Math.min(Math.abs(p.x - n.x), Math.abs(p.y - n.y)), e.id).toBeLessThanOrEqual(1);
    }
  });

  // Either side is as good for the answer, so the line into the question comes from both in turn.
  it.each(['left', 'right'])('an answer that skips a step leaves the straight line from the %s into the question alone', async (side) => {
    const kernel = 'kernel = lane "Kernel" {\n  drivers = rounded "Start drivers and the core app"\n}\n';
    const core = `core = lane "Core app" {
  images = diamond "Bootloader or Bluetooth image outdated?"
  update = rounded "Install the carried images"
  main = rounded "Run and unlock with the PIN"
}
`;
    const v = (await lay(`page: flowchart
${side === 'left' ? kernel + core : core + kernel}kernel.drivers -> core.images
core.images -> core.update "yes"
core.images -> core.main "no"
core.update -> core.main
`)).views[0]!;
    expect(v.edges.find((e) => e.source === 'kernel.drivers')!.points).toHaveLength(2);
    expect(tangles(v)).toEqual([]);
  });

  it('an answer that goes back does not cross the other one', async () => {
    const v = (await lay(`page: flowchart
team = lane "Team" {
  train = rounded "Train and keep several versions"
  samples = rounded "Convert the test recordings"
  publish = rounded "Publish with the best settings"
}
listeners = lane "Listeners" {
  rate = rounded "Rate the samples blind"
  pass = diamond "Dialect kept and voice natural?"
}
team.train -> team.samples
team.samples -> listeners.rate
listeners.rate -> listeners.pass
listeners.pass -> team.publish "yes"
listeners.pass -> team.train "no"
`)).views[0]!;
    expect(tangles(v)).toEqual([]);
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
