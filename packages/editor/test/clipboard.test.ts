import type { View } from '@abstractify/layout';
import { describe, expect, it } from 'vitest';
import { clipOf, pasteMoves } from '../src/clipboard';

const view = {
  id: 'node',
  diagram: 'system.abs',
  title: 'Node',
  width: 600,
  height: 400,
  nodes: [
    { id: 'node.a', element: 'node.a', role: 'element', label: 'A', drillable: false, x: 100, y: 100, width: 100, height: 50, ports: [] },
    { id: 'node.b', element: 'node.b', role: 'element', label: 'B', drillable: false, x: 300, y: 200, width: 100, height: 50, ports: [] },
  ],
  edges: [],
} as unknown as View;

const clip = clipOf('TEXT', 'system.abs', view, { 'node.a': 'a', 'node.b': 'b' });

describe('pasteMoves', () => {
  it('centres the copied group on the pointer, keeping its arrangement', () => {
    const m = pasteMoves(clip, 'TEXT', 'system.abs', 'node', { a: 'x.a', b: 'x.b' }, { at: { x: 1000, y: 1000 } });
    // Group spans 100..400 x 100..250: centre (250, 175).
    expect(m).toEqual([
      { id: 'x.a', x: 850, y: 925 },
      { id: 'x.b', x: 1050, y: 1025 },
    ]);
  });

  it('puts copies beside the originals in the same view, and leaves other views to the layout', () => {
    expect(pasteMoves(clip, 'TEXT', 'system.abs', 'node', { a: 'node.a_2' }, { offset: 20 })).toEqual([{ id: 'node.a_2', x: 120, y: 120 }]);
    expect(pasteMoves(clip, 'TEXT', 'system.abs', '', { a: 'a' }, { offset: 20 })).toEqual([]);
    expect(pasteMoves(clip, 'TEXT', 'other.abs', 'node', { a: 'node.a_2' }, { offset: 20 })).toEqual([]);
  });

  it('stacks text it does not know at the pointer', () => {
    const m = pasteMoves(clip, 'OTHER', 'system.abs', 'node', { p: 'p', q: 'q' }, { at: { x: 500, y: 500 } });
    expect(m).toEqual([
      { id: 'p', x: 430, y: 475 },
      { id: 'q', x: 430, y: 545 },
    ]);
  });
});
