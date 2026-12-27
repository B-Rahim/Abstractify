// Lines the way a person would draw them (ADR-0046).
import { buildProject } from '@abstractify/core';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layoutDiagram, moveNodes, type Sidecar, type View, type ViewEdge, type ViewNode } from '../src/index.js';
import { clearTitles, labelsOnLines, simplerLines, titleOf } from '../src/simpler.js';

const node = (id: string, x: number, y: number, more: Partial<ViewNode> = {}): ViewNode => ({ id, role: 'element', label: id, drillable: false, x, y, width: 100, height: 50, ports: [], ...more });
const edge = (source: string, target: string, points: [number, number][], more: Partial<ViewEdge> = {}): ViewEdge => ({ id: `${source}->${target}`, connection: `${source}->${target}`, source, target, direction: 'forward', points: points.map(([x, y]) => ({ x, y })), ...more });
const view = (nodes: ViewNode[], edges: ViewEdge[]): View => ({ id: '', diagram: 'a.abs', title: '', width: 800, height: 600, nodes, edges });
const pts = (v: View, i = 0) => v.edges[i]!.points.map((p) => [p.x, p.y]);

describe('simplerLines', () => {
  const a = node('a', 100, 0);
  const b = node('b', 300, 300);
  // Through the place of its label, 40 px aside.
  const bent: [number, number][] = [[150, 50], [150, 100], [260, 100], [260, 200], [340, 200], [340, 300]];

  it('takes out the corners a line does not need, and its label goes along', () => {
    const v = simplerLines(view([a, b], [edge('a', 'b', bent, { label: 'x', labelBox: { x: 240, y: 140, width: 40, height: 16 } })]));
    expect(pts(v)).toEqual([[150, 50], [150, 100], [340, 100], [340, 300]]);
    const l = v.edges[0]!.labelBox!;
    const on = v.edges[0]!.points.some((p, i, all) => i > 0 && Math.max(p.x, all[i - 1]!.x) >= l.x && Math.min(p.x, all[i - 1]!.x) <= l.x + l.width && Math.max(p.y, all[i - 1]!.y) >= l.y && Math.min(p.y, all[i - 1]!.y) <= l.y + l.height);
    expect(on).toBe(true);
  });

  it('keeps off boxes and other lines', () => {
    const v = simplerLines(view([a, b, node('c', 310, 90, { width: 60, height: 80 })], [edge('a', 'b', bent)]));
    const c = { x: 310, y: 90, width: 60, height: 80 };
    v.edges[0]!.points.forEach((p, i, all) => {
      if (!i) return;
      const q = all[i - 1]!;
      expect(Math.max(p.x, q.x) > c.x && Math.min(p.x, q.x) < c.x + c.width && Math.max(p.y, q.y) > c.y && Math.min(p.y, q.y) < c.y + c.height).toBe(false);
    });
  });

  it('slides an end a little to make a line straight, but not on a port, a fixed point or a round shape', () => {
    const step: [number, number][] = [[150, 50], [150, 170], [154, 170], [154, 300]];
    const below = node('b', 100, 300);
    const one = (more: Partial<ViewEdge> = {}, round?: Set<string>) => pts(simplerLines(view([a, below], [edge('a', 'b', step, more)]), round));
    expect(one()).toHaveLength(2);
    expect(one({ sourcePort: 'p', targetPort: 'q' })).toEqual(step);
    expect(one({ sourceAnchor: { side: 'bottom', at: 0.5 }, targetAnchor: { side: 'top', at: 0.54 } })).toEqual(step);
    expect(one({}, new Set(['a', 'b']))).toEqual(step);
    expect(one({ sourcePort: 'p' })).toEqual([[150, 50], [150, 300]]);
  });

  it('leaves lines shaped by hand', () => {
    const v = view([a, b], [edge('a', 'b', bent, { bends: [{ x: 260, y: 100 }] })]);
    expect(simplerLines(v)).toBe(v);
  });
});

describe('stored diagrams', () => {
  const text = 'a = rectangle "A"\nb = rectangle "B"\na -> b "x"\n';
  const diagram = buildProject({ name: 't', root: 'a.abs', files: [{ file: 'a.abs', text }], libraries: [] }).diagrams[0]!;

  it('get simpler lines once; the boxes stay', async () => {
    const { sidecar } = await layoutDiagram(diagram);
    const s = structuredClone(sidecar) as Sidecar;
    const old = s.views['']!;
    delete old.simpler;
    const e = old.view.edges[0]!;
    const [from, to] = [e.points[0]!, e.points.at(-1)!];
    const mid = (from.y + to.y) / 2;
    e.points = from.x === to.x ? [from, { x: from.x, y: mid }, { x: from.x + 5, y: mid }, { x: from.x + 5, y: to.y }] : [from, { x: (from.x + to.x) / 2, y: from.y }, { x: (from.x + to.x) / 2, y: from.y + 5 }, { x: to.x, y: from.y + 5 }];
    const crooked = structuredClone(e.points);
    const next = await layoutDiagram(diagram, s);
    expect(next.views[0]!.edges[0]!.points).toHaveLength(2);
    expect(next.views[0]!.nodes).toEqual(old.view.nodes);
    expect(next.sidecar.views['']!.simpler).toBe(4);
    // Done already: what is stored is what is drawn.
    s.views['']!.simpler = 2;
    expect((await layoutDiagram(diagram, s)).views[0]!.edges[0]!.points).toEqual(crooked);
  });

  it('an edit keeps the mark', async () => {
    const { sidecar } = await layoutDiagram(diagram);
    expect(moveNodes(sidecar, '', [{ id: 'a', x: 300, y: 300 }]).views['']!.simpler).toBe(4);
  });
});

// ADR-0047.
describe('labels', () => {
  const a = node('a', 100, 0);
  const b = node('b', 100, 300);
  const line: [number, number][] = [[150, 50], [150, 300]];
  const beside = { x: 160, y: 160, width: 60, height: 16 };
  const middle = (v: View) => v.edges[0]!.labelBox!.x + 30;

  it('move onto their line', () => {
    expect(middle(labelsOnLines(view([a, b], [edge('a', 'b', line, { label: 'x', labelBox: beside })])))).toBe(150);
  });

  it('keep off boxes, lines and other labels, and stay when there is no room', () => {
    const busy = [edge('a', 'b', line, { label: 'x', labelBox: beside }), edge('c', 'd', [[0, 168], [400, 168]])];
    const l = labelsOnLines(view([a, b], busy)).edges[0]!.labelBox!;
    expect(l.x + 30).toBe(150);
    expect(l.y > 168 || l.y + l.height < 168).toBe(true);
    const full = view([a, b, node('c', 115, 60, { height: 230 })], [edge('a', 'b', line, { label: 'x', labelBox: beside })]);
    expect(labelsOnLines(full)).toBe(full);
  });

  it('are on their lines in a new layout, and in one version 0.5 stored', async () => {
    const text = 'a = rectangle "A"\nb = rectangle "B"\nc = rectangle "C"\na -> b "first"\na -> c "second"\nb -> c "third"\n';
    const d = buildProject({ name: 't', root: 'a.abs', files: [{ file: 'a.abs', text }], libraries: [] }).diagrams[0]!;
    const { sidecar, views } = await layoutDiagram(d);
    const on = (e: ViewEdge) => {
      const c = { x: e.labelBox!.x + e.labelBox!.width / 2, y: e.labelBox!.y + e.labelBox!.height / 2 };
      return e.points.some((p, i, all) => i > 0 && c.x >= Math.min(p.x, all[i - 1]!.x) - 1.5 && c.x <= Math.max(p.x, all[i - 1]!.x) + 1.5 && c.y >= Math.min(p.y, all[i - 1]!.y) - 1.5 && c.y <= Math.max(p.y, all[i - 1]!.y) + 1.5);
    };
    expect(views[0]!.edges.every(on)).toBe(true);
    const s = structuredClone(sidecar) as Sidecar;
    s.views['']!.simpler = true;
    const e = s.views['']!.view.edges[0]!;
    e.labelBox = { ...e.labelBox!, x: e.labelBox!.x + 40, y: e.labelBox!.y + 14 };
    const next = await layoutDiagram(d, s);
    expect(next.views[0]!.edges.every(on)).toBe(true);
    expect(next.sidecar.views['']!.simpler).toBe(4);
  });
});

describe('names of frames', () => {
  // `b` is in the frame `f`; the line to it comes down through the name.
  const f = node('f', 100, 100, { role: 'frame', label: 'Orders and payments', width: 400, height: 200 });
  const a = node('a', 110, 0);
  const b = node('b', 130, 200, { parent: 'f' });
  const down: [number, number][] = [[160, 50], [160, 200]];
  const through = (v: View, i = 0) => {
    const t = titleOf(f);
    return v.edges[i]!.points.some((p, k, all) => k > 0 && Math.max(p.x, all[k - 1]!.x) > t.x && Math.min(p.x, all[k - 1]!.x) < t.x + t.width && Math.max(p.y, all[k - 1]!.y) > t.y && Math.min(p.y, all[k - 1]!.y) < t.y + t.height);
  };

  it('are not run through by a line that has a way past', () => {
    const was = view([f, a, b], [edge('a', 'b', down)]);
    expect(through(was)).toBe(true);
    const v = clearTitles(was);
    expect(through(v)).toBe(false);
    expect(v.nodes).toBe(was.nodes);
    // It still leaves downwards and arrives from above.
    const p = pts(v);
    expect(p[0]![0]).toBe(p[1]![0]);
    expect(p[p.length - 1]![1]).toBe(200);
  });

  it('move no line shaped by hand, none that clears them, and none without a way past', () => {
    const shaped = view([f, a, b], [edge('a', 'b', down, { bends: [{ x: 160, y: 80 }] })]);
    expect(clearTitles(shaped)).toBe(shaped);
    const clear = view([f, node('a', 350, 0), node('b', 350, 200, { parent: 'f' })], [edge('a', 'b', [[400, 50], [400, 200]])]);
    expect(clearTitles(clear)).toBe(clear);
    // Walled in on both sides, right above the frame.
    const walls = [node('w', 0, 60, { width: 150, height: 130 }), node('z', 170, 60, { width: 800, height: 130 })];
    const stuck = view([f, a, b, ...walls], [edge('a', 'b', down)]);
    expect(clearTitles(stuck)).toBe(stuck);
  });

  it('are cleared once in a diagram version 0.5 stored', async () => {
    const d = buildProject({ name: 't', root: 'a.abs', files: [{ file: 'a.abs', text: 'a = rectangle "A"\nb = rectangle "B"\na -> b\n' }], libraries: [] }).diagrams[0]!;
    const { sidecar } = await layoutDiagram(d);
    const s = structuredClone(sidecar) as Sidecar;
    s.views['']!.simpler = 2;
    const next = await layoutDiagram(d, s);
    expect(next.sidecar.views['']!.simpler).toBe(4);
    expect(next.views[0]!.nodes).toEqual(sidecar.views['']!.view.nodes);
  });
});

describe('lines side by side', () => {
  it('no two unrelated lines share a stretch in a crowded overview', async () => {
    const text = readFileSync(new URL('./fixtures/overview.abs', import.meta.url), 'utf8');
    const p = buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }] });
    expect(p.diagnostics).toEqual([]);
    const { edges } = (await layoutDiagram(p.diagrams[0]!)).views.find((x) => x.id === '')!;
    const ends = (e: ViewEdge) => [e.sourcePort && `${e.source} ${e.sourcePort}`, e.targetPort && `${e.target} ${e.targetPort}`].filter(Boolean);
    const shared: string[] = [];
    edges.forEach((e, i) => edges.slice(i + 1).forEach((o) => {
      if (ends(e).some((x) => ends(o).includes(x))) return;
      for (let k = 1; k < e.points.length; k++) for (let m = 1; m < o.points.length; m++) for (const [u, w] of [['x', 'y'], ['y', 'x']] as const) {
        const [a, b, c, d] = [e.points[k - 1]!, e.points[k]!, o.points[m - 1]!, o.points[m]!];
        if (a[u] !== b[u] || c[u] !== d[u] || Math.abs(a[u] - c[u]) >= 4) continue;
        if (Math.min(Math.max(a[w], b[w]), Math.max(c[w], d[w])) - Math.max(Math.min(a[w], b[w]), Math.min(c[w], d[w])) > 4) shared.push(`${e.id} over ${o.id}`);
      }
    }));
    expect(shared).toEqual([]);
  });
});

describe('a port over the name of its frame', () => {
  const port = (id: string, x: number, label = id) => ({ id, label, explicit: true, side: 'top' as const, x: x - 5, y: 90, width: 10, height: 10 });
  const frame = (ports: ViewNode['ports'], more: Partial<ViewNode> = {}) => node('f', 0, 100, { role: 'frame', label: 'Radio', width: 300, height: 200, ports, ...more });
  const part = node('f.a', 20, 180, { parent: 'f', width: 200 });
  const out = node('o', 0, 0, { width: 100 });
  const lines = (id: string, x: number) => [edge('o', 'f', [[x, 50], [x, 90]], { id: `in-${id}`, targetPort: id }), edge('f', 'f.a', [[x, 90], [x, 180]], { id: `on-${id}`, sourcePort: id })];
  const at = (v: View, id: string) => v.nodes.find((n) => n.id === 'f')!.ports.find((p) => p.id === id)!;
  const attached = (v: View) =>
    v.edges.every((e) => {
      const p = at(v, (e.sourcePort ?? e.targetPort)!);
      const end = e.sourcePort ? e.points[0]! : e.points.at(-1)!;
      return end.x === p.x + 5 && end.y >= p.y && end.y <= p.y + 10;
    });
  const crossed = (v: View) => {
    const t = titleOf(v.nodes.find((n) => n.id === 'f')!);
    return v.edges.some((e) => e.points.some((p, k, all) => k > 0 && Math.max(p.x, all[k - 1]!.x) > t.x && Math.min(p.x, all[k - 1]!.x) < t.x + t.width && Math.max(p.y, all[k - 1]!.y) > t.y && Math.min(p.y, all[k - 1]!.y) < t.y + t.height));
  };

  it('moves beside it, and its lines inside and outside go along', () => {
    const was = view([out, frame([port('p', 40)]), part], lines('p', 40));
    expect(crossed(was)).toBe(true);
    const v = clearTitles(was);
    expect(at(v, 'p').x).toBeGreaterThan(at(was, 'p').x);
    expect(crossed(v)).toBe(false);
    expect(attached(v)).toBe(true);
    // Once is enough.
    expect(clearTitles(v)).toEqual(v);
  });

  it('keeps its order among the others, their names apart', () => {
    const v = clearTitles(view([out, frame([port('p', 30, 'Intake'), port('q', 80, 'Stock')]), part], [...lines('p', 30), ...lines('q', 80)]));
    expect(at(v, 'q').x - at(v, 'p').x).toBeGreaterThan(30);
    expect(crossed(v)).toBe(false);
    expect(attached(v)).toBe(true);
  });

  it('stays when it is clear of the name, or there is no room beside it; its lines stay on it', () => {
    const clear = view([out, frame([port('p', 200)]), part], lines('p', 200));
    expect(clearTitles(clear)).toBe(clear);
    const full = view([out, frame([port('p', 40)], { label: 'A name as long as the frame is wide, no room' }), part], lines('p', 40));
    const v = clearTitles(full);
    expect(at(v, 'p')).toEqual(at(full, 'p'));
    expect(attached(v)).toBe(true);
  });
});

describe('a line on a fixed point', () => {
  it('stays there, whatever it runs through', () => {
    const f = node('f', 0, 100, { role: 'frame', label: 'Radio', width: 300, height: 200 });
    const part = node('f.a', 20, 180, { parent: 'f', width: 200 });
    const one = (more: Partial<ViewEdge>) => pts(clearTitles(view([f, part], [edge('f', 'f.a', [[50, 100], [50, 180]], more)])))[0];
    expect(one({})).not.toEqual([50, 100]);
    expect(one({ sourceAnchor: { side: 'top', at: 1 / 6 } })).toEqual([50, 100]);
  });
});
