import type { ViewNode } from '../src/data.js';
import { describe, expect, it } from 'vitest';
import { nextShape } from '../src/neighbor.js';

const node = (id: string, x: number, y: number, more: Partial<ViewNode> = {}): ViewNode => ({ id, role: 'block', label: id, drillable: false, x, y, width: 100, height: 50, ports: [], ...more });

describe('nextShape (Alt+Arrow)', () => {
  const nodes = [node('a', 0, 0), node('b', 200, 0), node('c', 400, 0), node('below', 0, 200), node('off', 150, 300), node('stub', 100, 0, { role: 'stub' })];

  it('takes the nearest shape that way', () => {
    expect(nextShape(nodes, 'a', 'right')).toBe('b');
    expect(nextShape(nodes, 'c', 'left')).toBe('b');
    expect(nextShape(nodes, 'a', 'down')).toBe('below');
    expect(nextShape(nodes, 'below', 'up')).toBe('a');
  });

  it('stays where nothing lies that way', () => {
    expect(nextShape(nodes, 'a', 'left')).toBeUndefined();
    expect(nextShape(nodes, 'a', 'up')).toBeUndefined();
  });

  it('starts at the first shape when none is selected', () => {
    expect(nextShape(nodes, undefined, 'right')).toBe('a');
  });

  it('does not count a frame around the shape, or what a frame holds, as that way', () => {
    const framed = [node('frame', 0, 0, { role: 'frame', width: 500, height: 300 }), node('in', 20, 50), node('next', 220, 50), node('out', 700, 60)];
    expect(nextShape(framed, 'in', 'right')).toBe('next');
    expect(nextShape(framed, 'frame', 'right')).toBe('out');
  });
});
