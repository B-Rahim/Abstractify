import { describe, expect, it } from 'vitest';
import type { ShowSetup, View, ViewerBundle, ViewNode } from '../src/data';
import { moveStep, presentationStops, setStep, stepRows } from '../src/steps';

const at = (id: string, x: number, y: number, more: Partial<ViewNode> = {}): ViewNode => ({ id, role: 'element', label: id, element: id, drillable: false, x, y, width: 100, height: 40, ports: [], ...more });
const view = (id: string, nodes: ViewNode[]): View => ({ id, diagram: 'a.abs', title: id, width: 800, height: 600, nodes, edges: [] });
/** a, a closed box holding i and j, then b and c. */
const top = view('', [at('a', 0, 0), at('box', 0, 100, { role: 'block', drillable: true }), at('b', 0, 200), at('c', 0, 300)]);
const box = view('box', [at('box', 0, 0, { role: 'frame' }), at('box.i', 10, 10, { parent: 'box' }), at('box.j', 10, 100, { parent: 'box' })]);
const bundle = (present?: ShowSetup, views = [top, box]) =>
  ({ views: Object.fromEntries(views.map((v) => [`a.abs#${v.id}`, v])), elements: {}, ...(present ? { present: { 'a.abs': present } } : {}) }) as unknown as ViewerBundle;
const told = (present?: ShowSetup, views?: View[]) => presentationStops(bundle(present, views), 'a.abs').map((s) => s.map((x) => x.node ?? `(${x.view})`).join('+'));

const k = (node: string, v = '') => `${v}|${node}|`;
const [A, B, C, BOX, I, J] = [k('a'), k('b'), k('c'), k('box'), k('box.i', 'box'), k('box.j', 'box')];

describe('a presentation the author changed (ADR-0053)', () => {
  it('is the automatic one without a setup', () => {
    expect(told()).toEqual(['()', 'a', 'box', '(box)', 'box.i', 'box.j', 'b', 'c']);
  });

  it('takes the order chosen; a shape with contents brings them along', () => {
    expect(told(moveStep(bundle(), 'a.abs', BOX, C, true))).toEqual(['()', 'a', 'b', 'c', 'box', '(box)', 'box.i', 'box.j']);
    expect(told(moveStep(bundle(), 'a.abs', J, I, false))).toEqual(['()', 'a', 'box', '(box)', 'box.j', 'box.i', 'b', 'c']);
  });

  it('moves a step only among those of its own group, and never a whole level', () => {
    expect(moveStep(bundle(), 'a.abs', I, A, true)).toBeUndefined();
    expect(moveStep(bundle(), 'a.abs', A, '||', false)).toBeUndefined();
  });

  it('keeps a shape added since at its automatic place', () => {
    const more = view('', [...top.nodes, at('new', 0, 250)]);
    expect(told({ order: [C, B, A, BOX] }, [more, box])).toEqual(['()', 'c', 'b', 'new', 'a', 'box', '(box)', 'box.i', 'box.j']);
  });

  it('leaves out a skipped step with what is inside it', () => {
    expect(told(setStep(undefined, 'skip', BOX, true))).toEqual(['()', 'a', 'b', 'c']);
    expect(stepRows(bundle({ skip: [BOX] }), 'a.abs').filter((r) => r.hidden).map((r) => r.key)).toEqual([BOX, 'box||', I, J]);
  });

  it('shows a joined step with the one before it, on one level', () => {
    expect(told({ with: [J, C] })).toEqual(['()', 'a', 'box', '(box)', 'box.i+box.j', 'b+c']);
    // b follows the steps inside the box, and i the box's whole level: neither can join.
    expect(told({ with: [B, I] })).toEqual(told());
    // With the box left out, b stands next to a and can.
    expect(told({ skip: [BOX], with: [B] })).toEqual(['()', 'a+b', 'c']);
  });

  it('forgets a tick or a joining taken back', () => {
    expect(setStep({ skip: [A, B] }, 'skip', A, false)).toEqual({ skip: [B] });
  });
});
