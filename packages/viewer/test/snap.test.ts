import { describe, expect, it } from 'vitest';
import { GRID, snapBox, snapResize } from '../src/snap';

const other = { x: 100, y: 100, width: 140, height: 50 };

describe('snapBox (smart guides and grid snap)', () => {
  it('does nothing far from everything, without a grid', () => {
    expect(snapBox({ x: 400, y: 403, width: 100, height: 40 }, [other], 6)).toEqual({ dx: 0, dy: 0, guides: [], gaps: [] });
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

  describe('spacing hints', () => {
    const l = { x: 0, y: 0, width: 100, height: 50 };
    const r = { x: 300, y: 10, width: 100, height: 50 };

    it('snaps halfway between its level neighbours and shows both gaps', () => {
      // Free space 100..300 for a 60 wide box: x 170 gives two gaps of 70.
      const s = snapBox({ x: 166, y: 20, width: 60, height: 40 }, [l, r], 6);
      expect(s.dx).toBe(4);
      expect(s.gaps).toEqual([
        { axis: 'x', from: 100, to: 170, at: 35 }, // the middle of the height it shares with each
        { axis: 'x', from: 230, to: 300, at: 40 },
      ]);
      expect(s.guides.filter((g) => g.axis === 'x')).toEqual([]);
    });

    it('repeats the gap its neighbour already has', () => {
      // l to r is 200 apart: a box after r snaps 200 after it.
      const s = snapBox({ x: 597, y: 10, width: 80, height: 50 }, [l, r], 6);
      expect(s.dx).toBe(3);
      expect(s.gaps.map((g) => [g.from, g.to])).toEqual([
        [100, 300],
        [400, 600],
      ]);
    });

    it('ignores boxes that are not level with it', () => {
      const s = snapBox({ x: 166, y: 300, width: 60, height: 40 }, [l, r], 6);
      expect(s.gaps).toEqual([]);
    });
  });
});

describe('snapResize', () => {
  const other = { x: 300, y: 0, width: 100, height: 80 };
  const start = { x: 0, y: 0, width: 100, height: 50 };
  const min = { width: 40, height: 24 };

  it('snaps the edge being dragged and keeps the held one', () => {
    const s = snapResize({ x: 0, y: 0, width: 296, height: 50 }, start, [other], 6, undefined, min);
    expect(s.box).toEqual({ x: 0, y: 0, width: 300, height: 50 });
    expect(s.guides).toEqual([{ axis: 'x', at: 300, from: 0, to: 80 }]);
  });

  it('snaps a moving start edge, the end staying put', () => {
    const s = snapResize({ x: 0, y: 37, width: 100, height: 13 }, { x: 0, y: 0, width: 100, height: 50 }, [other], 6, undefined, { width: 1, height: 1 });
    expect(s.box).toEqual({ x: 0, y: 40, width: 100, height: 10 });
  });

  it('uses the grid when no edge is near, and never goes below the minimum size', () => {
    expect(snapResize({ x: 0, y: 0, width: 150, height: 50 }, start, [other], 6, GRID, min).box.width).toBe(154);
    // The bottom edge at 25 would snap to 20, under the minimum 24: it stays.
    expect(snapResize({ x: 0, y: 0, width: 100, height: 25 }, start, [{ x: 500, y: 10, width: 10, height: 10 }], 6, undefined, min).box.height).toBe(25);
  });
});
