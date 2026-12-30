import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { applyIdDeltas, buildBundle, buildViewGraph, layoutDiagram, moveNodes, setLines, type Sidecar } from '../src/index.js';

// ADR-0048.
const build = (text: string) => buildProject({ name: 't', root: 'a.abs', files: [{ file: 'a.abs', text }], libraries: [] });
const diagram = (text: string) => build(text).diagrams[0]!;
const lines = (text: string, view = '') => buildViewGraph(diagram(text), view, true).edges.map((e) => [e.source.id, e.connection.direction, e.target.id, e.connection.label, e.connections?.length]);

const two = 'a = rectangle "A"\nb = rectangle "B"\n';
/** Six boxes, every pair joined four times: 60 lines. */
const busy = (() => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  let t = ids.map((i) => `${i} = rectangle "${i}"\n`).join('');
  for (const [i, x] of ids.entries()) for (const y of ids.slice(i + 1)) for (let n = 0; n < 4; n++) t += `${n % 2 ? y : x} -> ${n % 2 ? x : y} "${x}${y}${n}"\n`;
  return t;
})();

describe('one line between two boxes', () => {
  it('counts the others, and points both ways only when they do', () => {
    expect(lines(two + 'a -> b "one"\na -> b "two"\na -> b\n')).toEqual([['a', 'forward', 'b', 'one +2', 3]]);
    expect(lines(two + 'a -> b "one"\nb -> a "two"\n')).toEqual([['a', 'both', 'b', 'one +1', 2]]);
    expect(lines(two + 'a -> b\na -> b\n')).toEqual([['a', 'forward', 'b', '2 connections', 2]]);
    expect(lines(two + 'a -- b "wire"\nb -> a\n')).toEqual([['b', 'forward', 'a', 'wire +1', 2]]);
    expect(lines(two + 'a -> b "one"\n')).toEqual([['a', 'forward', 'b', 'one', undefined]]);
  });

  it('shows the parts of an outside box as that box, seen from the page', () => {
    const t = 'k = container "K" {\n  x = rectangle "X"\n  y = rectangle "Y"\n}\nm = container "M" {\n  p = container "P" {\n    q = rectangle "Q"\n  }\n  r = rectangle "R"\n}\nk.x -> m.p.q "one"\nk.y -> m.p.q "two"\nm.r -> m.p.q "three"\n';
    expect(lines(t, 'm').map((l) => l[0])).toEqual(['stub:k', 'm.r']);
    expect(lines(t, 'm.p').map((l) => l[0])).toEqual(['stub:k', 'stub:m.r']);
  });

  it('is chosen for a crowded page, once, and keeps the old drawing', async () => {
    const d = diagram(busy);
    const { sidecar } = await layoutDiagram(d);
    expect(sidecar.views['']!.lines).toBe('grouped');
    expect(sidecar.views['']!.view.edges).toHaveLength(15);
    expect(await layoutDiagram(d, sidecar)).toMatchObject({ sidecar, relaidOut: [] });
    // As an older version stored it.
    const all = await setLines(d, sidecar, '', 'all');
    const { lines: _, other: __, ...before } = all.views['']!;
    const old: Sidecar = { ...all, views: { '': before } };
    const now = (await layoutDiagram(d, old)).sidecar.views['']!;
    expect(now.lines).toBe('grouped');
    expect(now.other!.view.edges).toHaveLength(60);
    // Something placed by hand: it stays as the user drew it.
    const moved = moveNodes(old, '', [{ id: 'a', x: 5, y: 5 }]);
    expect((await layoutDiagram(d, moved)).sidecar.views['']!.lines).toBe('all');
  });

  it('is not chosen for a page that grows, or with few lines', async () => {
    const small = await layoutDiagram(diagram(two + 'a -> b "one"\na -> b "two"\n'));
    expect(small.sidecar.views['']!.lines).toBe('all');
    expect((await layoutDiagram(diagram(busy), small.sidecar)).sidecar.views['']!.lines).toBe('all');
  });

  it('redraws only the lines: every box stays where it is', async () => {
    const d = diagram(two + 'c = rectangle "C"\na -> b "one"\nb -> a "two"\nb -> c\n');
    let sc = (await layoutDiagram(d)).sidecar;
    sc = (await layoutDiagram(d, moveNodes(sc, '', [{ id: 'c', x: 700, y: 30 }]))).sidecar;
    const boxes = (s: Sidecar) => s.views['']!.view.nodes.map((n) => [n.id, n.x, n.y, n.width, n.height]);
    const grouped = (await layoutDiagram(d, await setLines(d, sc, '', 'grouped'))).sidecar;
    expect(boxes(grouped)).toEqual(boxes(sc));
    expect(grouped.views['']!.view.edges).toHaveLength(2);
    expect(grouped.views['']!.view.edges.every((e) => e.points.length > 1)).toBe(true);
    // A box moved while grouped stays there when every line comes back.
    const moved = (await layoutDiagram(d, moveNodes(grouped, '', [{ id: 'a', x: 40, y: 600 }]))).sidecar;
    const all = (await layoutDiagram(d, await setLines(d, moved, '', 'all'))).sidecar;
    expect(boxes(all)).toEqual(boxes(moved));
    expect(all.views['']!.view.edges).toHaveLength(3);
  });

  it('goes back and forth without losing either arrangement', async () => {
    const d = diagram(busy);
    let sc = (await layoutDiagram(d)).sidecar;
    sc = (await layoutDiagram(d, moveNodes(sc, '', [{ id: 'a', x: 900, y: 40 }]))).sidecar;
    const at = (s: Sidecar) => s.views['']!.view.nodes.find((n) => n.id === 'a')!;
    const place = at(sc);
    const all = (await layoutDiagram(d, await setLines(d, sc, '', 'all'))).sidecar;
    expect(all.views['']!.view.edges).toHaveLength(60);
    const back = (await layoutDiagram(d, await setLines(d, all, '', 'grouped'))).sidecar;
    expect(at(back)).toEqual(place);
    expect(back.views['']!.view.edges).toHaveLength(15);
  });

  it('follows edits: a renamed box, a deleted connection', async () => {
    const d = diagram(busy);
    const sc = (await layoutDiagram(d)).sidecar;
    const first = sc.views['']!.view.edges[0]!;
    const next = applyIdDeltas(sc, { a: 'z' }, { [first.connection]: null }).views['']!;
    expect(next.lines).toBe('grouped');
    const e = next.view.edges[0]!;
    expect([e.source, e.target, e.connection, e.connections]).toEqual(['z', first.target, first.connections![1], first.connections!.slice(1)]);
  });

  it('tells the viewer', async () => {
    const { bundle } = await buildBundle(build(busy));
    expect(bundle.views['a.abs#']!.grouped).toBe(true);
  });
});
