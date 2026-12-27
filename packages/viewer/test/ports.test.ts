import { describe, expect, it } from 'vitest';
import type { View } from '../src/data';
import { portFlows, portTurn } from '../src/ports';

const node = (id: string, parent?: string) => ({ id, role: 'element', label: id, ports: [], ...(parent ? { parent } : {}) });
const edge = (source: string, sourcePort: string | undefined, target: string, targetPort: string | undefined, direction = 'forward') => ({ id: `${source}${target}${direction}`, source, target, direction, points: [], ...(sourcePort ? { sourcePort } : {}), ...(targetPort ? { targetPort } : {}) });
const flows = (...edges: ReturnType<typeof edge>[]) => portFlows({ nodes: [node('box'), node('part', 'box'), node('a')], edges } as unknown as View).get('box');

describe('portFlows', () => {
  it('follows the arrows of the lines on a port', () => {
    expect(flows(edge('a', undefined, 'box', 'p'), edge('box', 'q', 'a', undefined))).toEqual({ p: 'in', q: 'out' });
  });
  it('is the same on both sides of an open container', () => {
    expect(flows(edge('a', undefined, 'box', 'p'), edge('box', 'p', 'part', undefined))).toEqual({ p: 'in' });
    expect(flows(edge('part', undefined, 'box', 'q'), edge('box', 'q', 'a', undefined))).toEqual({ q: 'out' });
  });
  it('is open for lines both ways, and without an arrow', () => {
    expect(flows(edge('a', undefined, 'box', 'p'), edge('box', 'p', 'a', undefined))).toBeUndefined();
    expect(flows(edge('a', undefined, 'box', 'p', 'both'))).toBeUndefined();
    expect(flows(edge('a', undefined, 'box', 'p', 'none'), edge('a', undefined, 'box', 'p'))).toBeUndefined();
  });
  it('points into the container, or away from it', () => {
    expect([portTurn('top', 'in'), portTurn('bottom', 'out')]).toEqual([0, 0]);
    expect([portTurn('top', 'out'), portTurn('bottom', 'in')]).toEqual([180, 180]);
    expect([portTurn('left', 'in'), portTurn('right', 'out')]).toEqual([270, 270]);
  });
});
