import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { layoutDiagram, moveNodes, resizeNode, setAnchor, type Sidecar, type View } from '../src/index.js';

const diagram = (text: string) => buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }).diagrams[0]!;
const loops = (v: View) => v.edges.filter((e) => e.source === e.target);
/** Starts and ends on its node's border, square corners, never through the node, in the view. */
function check(v: View) {
  for (const e of loops(v)) {
    const n = v.nodes.find((x) => x.id === e.source)!;
    const p = e.points;
    expect(p.length).toBeGreaterThanOrEqual(4);
    const border = (q: { x: number; y: number }) => ((q.x === n.x || q.x === n.x + n.width) && q.y >= n.y && q.y <= n.y + n.height) || ((q.y === n.y || q.y === n.y + n.height) && q.x >= n.x && q.x <= n.x + n.width);
    expect(border(p[0]!) && border(p[p.length - 1]!), JSON.stringify([n, p])).toBe(true);
    for (let i = 1; i < p.length; i++) {
      const [a, b] = [p[i - 1]!, p[i]!];
      expect(a.x === b.x || a.y === b.y).toBe(true);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      expect(mid.x > n.x && mid.x < n.x + n.width && mid.y > n.y && mid.y < n.y + n.height).toBe(false);
    }
    for (const q of p) expect(q.x >= (v.x ?? 0) && q.y >= (v.y ?? 0) && q.x <= (v.x ?? 0) + v.width && q.y <= (v.y ?? 0) + v.height).toBe(true);
    if (e.labelBox) {
      const l = e.labelBox;
      expect(l.x < n.x + n.width && l.x + l.width > n.x && l.y < n.y + n.height && l.y + l.height > n.y, 'label on its node').toBe(false);
    }
  }
}

describe('a connection from a node to itself', () => {
  it('is drawn as a loop outside it, on any shape, a frame and a closed block too', async () => {
    const { views } = await layoutDiagram(diagram('a = rectangle "A"\nc = circle "C"\nf = container "F" {\n  x = rectangle "X"\n}\ng = container "G" {\n  collapsed: true\n  y = rectangle "Y"\n}\na -> a "retry"\nc -> c\nf -> f\ng -> g\na -> c\nf.x -> f.x "again"\n'));
    expect(loops(views[0]!)).toHaveLength(5);
    check(views[0]!);
    const c = views[0]!.nodes.find((n) => n.id === 'c')!;
    const e = loops(views[0]!).find((x) => x.source === 'c')!;
    // On a circle: from the middle of a side, where its outline is.
    expect([e.points[0]!.x, e.points[0]!.y]).toEqual([c.x + c.width, c.y + Math.round(c.height / 2)]);
  });

  it('two loops on one node take different corners', async () => {
    const { views } = await layoutDiagram(diagram('a = rectangle "A"\na -> a "one"\na -> a "two"\n'));
    check(views[0]!);
    const [p, q] = loops(views[0]!).map((e) => JSON.stringify(e.points));
    expect(p).not.toBe(q);
  });

  it('added later it moves nothing, follows its node, and goes with fixed points', async () => {
    const first = await layoutDiagram(diagram('a = rectangle "A"\nb = rectangle "B"\na -> b\n'));
    const text = 'a = rectangle "A"\nb = rectangle "B"\na -> b\na -> a\n';
    const { sidecar: s, views } = await layoutDiagram(diagram(text), first.sidecar);
    check(views[0]!);
    expect(views[0]!.nodes.map((n) => [n.id, n.x, n.y])).toEqual(first.views[0]!.nodes.map((n) => [n.id, n.x, n.y]));
    const v = (x: Sidecar) => x.views['']!.view;
    const a = v(s).nodes.find((n) => n.id === 'a')!;
    check(v(moveNodes(s, '', [{ id: 'a', x: a.x + 300, y: a.y + 40 }])));
    check(v(resizeNode(s, '', 'a', { x: a.x, y: a.y, width: 240, height: 100 })));
    const id = loops(v(s))[0]!.id;
    for (const [side, at] of [['left', 0.5], ['bottom', 0.25], ['right', 0.5]] as const) {
      const one = setAnchor(s, '', id, 'source', { side: 'left', at: 0.5 });
      check(v(one));
      check(v(setAnchor(one, '', id, 'target', { side, at })));
    }
  });

  it('between two parts hidden in a closed block it is still left out', async () => {
    const { views } = await layoutDiagram(diagram('g = container "G" {\n  collapsed: true\n  x = rectangle "X"\n  y = rectangle "Y"\n}\ng.x -> g.y\n'));
    expect(loops(views[0]!)).toHaveLength(0);
  });
});
