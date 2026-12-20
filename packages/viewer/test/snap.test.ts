import { describe, expect, it } from 'vitest';
import { GRID, snapBox } from '../src/snap';

const other = { x: 100, y: 100, width: 140, height: 50 };

describe('snapBox (smart guides and grid snap)', () => {
  it('does nothing far from everything, without a grid', () => {
    expect(snapBox({ x: 400, y: 403, width: 100, height: 40 }, [other], 6)).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('lines up left edges and shows a vertical guide over both boxes', () => {
    const s = snapBox({ x: 104, y: 300, width: 80, height: 40 }, [other], 6);
    expect(s.dx).toBe(-4);
    expect(s.dy).toBe(0);
    expect(s.guides).toEqual([{ axis: 'x', at: 100, from: 100, to: 340 }]);
  });

  it('lines up centres and takes the closest line-up', () => {
    // Its lines 118 / 168 / 218 against 100 / 170 / 240: the centres are 2 apart, the closest.
    const s = snapBox({ x: 118, y: 400, width: 100, height: 40 }, [other], 6);
    expect(s.dx).toBe(2);
    expect(s.guides).toEqual([{ axis: 'x', at: 170, from: 100, to: 440 }]);
  });

  it('snaps to the grid on an axis without a guide', () => {
    const s = snapBox({ x: 104, y: 300, width: 80, height: 40 }, [other], 6, GRID);
    expect(s.dx).toBe(-4); // the guide wins on x
    expect(s.dy).toBe(Math.round(300 / GRID) * GRID - 300);
    expect(s.guides).toHaveLength(1);
  });

  it('guides every box lined up after the snap', () => {
    const second = { x: 100, y: 400, width: 60, height: 30 };
    const s = snapBox({ x: 98, y: 250, width: 50, height: 20 }, [other, second], 6);
    expect(s.dx).toBe(2);
    expect(s.guides).toEqual([{ axis: 'x', at: 100, from: 100, to: 430 }]);
  });
});
