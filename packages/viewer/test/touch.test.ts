import { describe, expect, it } from 'vitest';
import { touchShapes, touching } from '../src/touch';

const box = { x: 0, y: 0, width: 100, height: 60 };

describe('lines reach the outline of a slanted or round shape', () => {
  it('goes on to the side of a diamond, straight ahead', () => {
    // Half way to the corner, the diamond is half of half its height lower.
    expect(touching({ x: 25, y: 0 }, { x: 25, y: -40 }, 'diamond', box)).toEqual({ x: 25, y: 15 });
    expect(touching({ x: 75, y: 60 }, { x: 75, y: 90 }, 'diamond', box)).toEqual({ x: 75, y: 45 });
    expect(touching({ x: 0, y: 15 }, { x: -30, y: 15 }, 'diamond', box)).toEqual({ x: 25, y: 15 });
  });

  it('leaves a corner, a box and a slanted line as they are', () => {
    expect(touching({ x: 50, y: 0 }, { x: 50, y: -40 }, 'diamond', box)).toEqual({ x: 50, y: 0 });
    expect(touching({ x: 25, y: 0 }, { x: 25, y: -40 }, 'rectangle', box)).toEqual({ x: 25, y: 0 });
    expect(touching({ x: 25, y: 0 }, { x: 0, y: -40 }, 'diamond', box)).toEqual({ x: 25, y: 0 });
  });

  it('does both ends of a line, on the curve of an oval too', () => {
    const [a, b] = touchShapes([{ x: 20, y: 60 }, { x: 20, y: 100 }], { shape: 'oval', box }, { shape: 'diamond', box: { x: 0, y: 100, width: 80, height: 40 } });
    expect(a!.y).toBeCloseTo(54, 5); // 1 - sqrt(1 - 0.6²) = 0.2 of 30
    expect(b).toEqual({ x: 20, y: 110 });
  });
});
