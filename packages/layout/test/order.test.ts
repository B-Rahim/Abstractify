import { describe, expect, it } from 'vitest';
import { applyEdit, buildProject, type ProjectInput } from '@abstractify/core';
import { applyIdDeltas, layoutDiagram, moveNodes, paintOrder, relayoutView, reorderNodes, type Sidecar } from '../src/index.js';

const TEXT = 'a = rectangle "A"\nb = rectangle "B"\nc = rectangle "C"\nbox = container "Box" {\n  x = rectangle "X"\n  y = rectangle "Y"\n}\nother = container "Other" {\n  z = rectangle "Z"\n}\n';
const project = (text: string): ProjectInput => ({ name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }) as unknown as ProjectInput;
const diagram = (text: string) => buildProject(project(text)).diagrams[0]!;
const order = (s: Sidecar, view = '') => paintOrder(s.views[view]!.view);
const relayout = async (text: string, s: Sidecar) => (await layoutDiagram(diagram(text), s)).sidecar;

describe('draw order', () => {
  it('is the text order by default, each container right before its contents', async () => {
    const { sidecar } = await layoutDiagram(diagram(TEXT));
    expect(order(sidecar)).toEqual(['a', 'b', 'c', 'box', 'box.x', 'box.y', 'other', 'other.z']);
  });

  it('To Front, To Back, Forward and Backward move a node among its siblings only', async () => {
    const { sidecar: s0 } = await layoutDiagram(diagram(TEXT));
    const front = reorderNodes(s0, '', ['a'], 'front');
    expect(order(front)).toEqual(['b', 'c', 'box', 'box.x', 'box.y', 'other', 'other.z', 'a']);
    const back = reorderNodes(front, '', ['other'], 'back');
    // A container takes its contents with it.
    expect(order(back)).toEqual(['other', 'other.z', 'b', 'c', 'box', 'box.x', 'box.y', 'a']);
    const fwd = reorderNodes(back, '', ['b'], 'forward');
    expect(order(fwd)).toEqual(['other', 'other.z', 'c', 'b', 'box', 'box.x', 'box.y', 'a']);
    const bwd = reorderNodes(fwd, '', ['box.y'], 'backward');
    expect(order(bwd)).toEqual(['other', 'other.z', 'c', 'b', 'box', 'box.y', 'box.x', 'a']);
  });

  it('moves several selected siblings together, keeping their own order', async () => {
    const { sidecar: s0 } = await layoutDiagram(diagram(TEXT));
    expect(order(reorderNodes(s0, '', ['a', 'b'], 'front')).slice(-2)).toEqual(['a', 'b']);
    expect(order(reorderNodes(s0, '', ['b', 'c'], 'back')).slice(0, 2)).toEqual(['b', 'c']);
    // Nodes of different containers each move within their own.
    const both = reorderNodes(s0, '', ['a', 'box.x'], 'front');
    expect(order(both)).toEqual(['b', 'c', 'box', 'box.y', 'box.x', 'other', 'other.z', 'a']);
  });

  it('returns the same sidecar when nothing moves (undo records nothing)', async () => {
    const { sidecar: s0 } = await layoutDiagram(diagram(TEXT));
    expect(reorderNodes(s0, '', ['other'], 'front')).toBe(s0);
    expect(reorderNodes(s0, '', ['a'], 'backward')).toBe(s0);
  });

  it('survives drags, structural edits, renames, deletes and Re-layout; new shapes land on top', async () => {
    const { sidecar: s0 } = await layoutDiagram(diagram(TEXT));
    let s = reorderNodes(s0, '', ['c'], 'back');
    s = moveNodes(s, '', [{ id: 'c', x: 500, y: 500 }]);
    expect(order(s)[0]).toBe('c');
    s = await relayout(TEXT + 'd = rectangle "D"\n', s);
    expect(order(s).filter((id) => !id.includes('.'))).toEqual(['c', 'a', 'b', 'box', 'other', 'd']);
    const r = applyEdit(project(TEXT + 'd = rectangle "D"\n'), 'main.abs', { op: 'rename', path: 'c', id: 'see' });
    if (!r.ok) throw new Error(r.error);
    s = await relayout(r.text, applyIdDeltas(s, r.idDeltas, r.connectionDeltas));
    expect(order(s)[0]).toBe('see');
    const del = applyEdit(project(r.text), 'main.abs', { op: 'deleteElement', path: 'a' });
    if (!del.ok) throw new Error(del.error);
    s = await relayout(del.text, applyIdDeltas(s, del.idDeltas, del.connectionDeltas));
    expect(s.views['']!.view.order).not.toContain('a');
    s = await relayoutView(diagram(del.text), s, '');
    expect(order(s)[0]).toBe('see');
  });
});
