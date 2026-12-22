import { describe, expect, it } from 'vitest';
import { connectionPoints, portsOnly } from '../src/Canvas';

describe('connectionPoints', () => {
  it('box-like shapes: three on each side', () => {
    expect(connectionPoints('rectangle')).toHaveLength(12);
    expect(connectionPoints('cylinder')).toHaveLength(12);
  });
  it('round and pointed shapes: the side middles, where the outline touches its box', () => {
    for (const s of ['circle', 'oval', 'diamond', 'hexagon', 'person']) expect(connectionPoints(s).map((a) => a.at)).toEqual([0.5, 0.5, 0.5, 0.5]);
  });
  it('no points on a slanted or wavy side, which is off the box', () => {
    expect(connectionPoints('parallelogram').map((a) => a.side)).not.toContain('left');
    expect(connectionPoints('parallelogram').map((a) => a.side)).not.toContain('right');
    expect(connectionPoints('document').map((a) => a.side)).not.toContain('bottom');
    expect(connectionPoints('cloud')).toEqual([]);
  });
});

describe('portsOnly', () => {
  it('holds for a module with declared ports, not for one without, nor for a plain shape', () => {
    expect(portsOnly(true, [{ explicit: true }])).toBe(true);
    expect(portsOnly(true, [])).toBe(false);
    expect(portsOnly(true, [{ explicit: false }])).toBe(false);
    expect(portsOnly(false, [{ explicit: true }])).toBe(false);
  });
});
