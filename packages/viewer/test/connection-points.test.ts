import { describe, expect, it } from 'vitest';
import { connectionPoints } from '../src/Canvas';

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
