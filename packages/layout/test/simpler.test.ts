// Lines the way a person would draw them (ADR-0046).
import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { layoutDiagram, moveNodes, type Sidecar, type View, type ViewEdge, type ViewNode } from '../src/index.js';
import { simplerLines } from '../src/simpler.js';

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
    expect(next.sidecar.views['']!.simpler).toBe(true);
    // Done already: what is stored is what is drawn.
    s.views['']!.simpler = true;
    expect((await layoutDiagram(diagram, s)).views[0]!.edges[0]!.points).toEqual(crooked);
  });

  it('an edit keeps the mark', async () => {
    const { sidecar } = await layoutDiagram(diagram);
    expect(moveNodes(sidecar, '', [{ id: 'a', x: 300, y: 300 }]).views['']!.simpler).toBe(true);
  });
});
