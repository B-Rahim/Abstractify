import { describe, expect, it } from 'vitest';
import type { View, ViewerBundle, ViewNode } from '../src/data';
import { presentationSteps } from '../src/steps';

type N = Partial<ViewNode> & { id: string };
const node = (n: N): ViewNode => ({ role: 'element', label: n.id, element: n.id, drillable: false, x: 0, y: 0, width: 100, height: 40, ports: [], ...n });
const at = (id: string, x: number, y: number, more: Partial<ViewNode> = {}) => node({ id, x, y, ...more });
const view = (id: string, nodes: ViewNode[], arrows: string[] = [], more: Partial<View> = {}): View => ({
  id, diagram: 'a.abs', title: id, width: 800, height: 600, nodes,
  edges: arrows.map((a, i) => {
    const [, source, how, target] = /^(\S+) (->|--|<->) (\S+)$/.exec(a)!;
    return { id: `e${i}`, connection: `e${i}`, source: source!, target: target!, direction: how === '->' ? 'forward' : how === '--' ? 'none' : 'both', points: [{ x: 0, y: i * 10 }, { x: 50, y: i * 10 }] };
  }),
  ...more,
});
const bundle = (views: View[], modules: Record<string, string> = {}) =>
  ({
    views: Object.fromEntries(views.map((v) => [`a.abs#${v.id}`, v])),
    elements: Object.fromEntries(Object.entries(modules).map(([id, instanceOf]) => [`a.abs#${id}`, { instanceOf }])),
  }) as unknown as ViewerBundle;
/** `(view)` for a whole level, `view/shape` or `view/~message` for a stop in it. */
const told = (views: View[], modules?: Record<string, string>) =>
  presentationSteps(bundle(views, modules), 'a.abs').map((s) => (s.node ? `${s.view}/${s.node}` : s.edge ? `${s.view}/~${s.edge}` : `(${s.view})`));

describe('presentationSteps', () => {
  it('shows the whole page, then each shape along the arrows, wherever they sit', () => {
    expect(told([view('', [at('c', 0, 0), at('a', 300, 200), at('b', 0, 400)], ['a -> b', 'b -> c'])])).toEqual(['()', '/a', '/b', '/c']);
  });

  it('reads rows left to right where no arrow decides', () => {
    expect(told([view('', [at('d', 0, 100), at('b', 200, 6), at('a', 0, 0), at('c', 400, 3)], ['a -- b', 'c <-> a'])])).toEqual(['()', '/a', '/b', '/c', '/d']);
  });

  it('tells a chain in one piece, and a shape only after all that leads to it', () => {
    const nodes = [at('a', 0, 0), at('x', 300, 0), at('b', 0, 100), at('y', 300, 100), at('end', 150, 200)];
    expect(told([view('', nodes, ['a -> b', 'x -> y', 'b -> end', 'y -> end'])])).toEqual(['()', '/a', '/b', '/x', '/y', '/end']);
  });

  it('enters a loop where it is reached, and one with no way in at its first shape', () => {
    const nodes = [at('b', 0, 0), at('start', 0, 100), at('a', 0, 200), at('note', 300, 0)];
    expect(told([view('', nodes, ['start -> a', 'a -> b', 'b -> a'])])).toEqual(['()', '/note', '/start', '/a', '/b']);
    expect(told([view('', [at('p', 0, 0), at('q', 0, 100)], ['q -> p', 'p -> q'])])).toEqual(['()', '/p', '/q']);
  });

  it('goes inside a closed shape after it, then on with the level above', () => {
    const inside = view('box', [at('box', 0, 0, { role: 'frame' }), at('box.i', 10, 10, { parent: 'box' }), at('stub:b', 300, 10, { role: 'stub', element: 'b' })], ['box.i -> stub:b']);
    expect(told([view('', [at('box', 0, 0, { role: 'block', drillable: true }), at('b', 200, 0)], ['box -> b']), inside])).toEqual(['()', '/box', '(box)', 'box/box.i', '/b']);
  });

  it('tells an open frame, then what it holds, without going into its own level', () => {
    const nodes = [at('f', 0, 0, { role: 'frame', drillable: true, width: 300, height: 200 }), at('f.a', 10, 100, { parent: 'f' }), at('f.b', 10, 20, { parent: 'f' }), at('z', 0, 400)];
    const own = view('f', [at('f', 0, 0, { role: 'frame' }), at('f.a', 10, 10, { parent: 'f' })]);
    expect(told([view('', nodes, ['f.a -> f.b', 'z -> f.a']), own])).toEqual(['()', '/z', '/f', '/f.a', '/f.b']);
  });

  it('goes inside a module once, at its first instance', () => {
    const inst = (id: string) => view(id, [at(id, 0, 0, { role: 'frame' }), at(`${id}.p`, 10, 10, { parent: id })]);
    const top = view('', [at('m1', 0, 0, { role: 'block', drillable: true }), at('m2', 200, 0, { role: 'block', drillable: true })]);
    expect(told([top, inst('m1'), inst('m2')], { m1: 'm', m2: 'm' })).toEqual(['()', '/m1', '(m1)', 'm1/m1.p', '/m2']);
  });

  it('tells a sequence message by message with its notes, and starts inside a page that is one', () => {
    const head = { lifeline: { head: 40 } };
    const seq = view('s', [at('s.a', 0, 0, head), at('s.b', 200, 0, head), at('s.n', 0, 15)], ['s.a -> s.b', 's.n -- s.b', 's.b -> s.a'], { sequence: { slots: [], activations: [], fragments: [] } });
    expect(told([view('', [at('s', 0, 0, { role: 'block', drillable: true })]), seq])).toEqual(['(s)', 's/~e0', 's/s.n', 's/~e2']);
  });

  it('has nothing to tell for an empty page', () => {
    expect(told([view('', [])])).toEqual([]);
    expect(told([])).toEqual([]);
  });
});
