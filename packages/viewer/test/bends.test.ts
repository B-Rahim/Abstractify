import { describe, expect, it } from 'vitest';
import { segmentHandles, slideSegment, snapSegment } from '../src/bends';

// A Z: right, down, right.
const z = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 80 },
  { x: 200, y: 80 },
];

describe('slideSegment (ADR-0024)', () => {
  it('slides an inner segment with both its corners', () => {
    expect(slideSegment(z, 1, 30)).toEqual([
      { x: 0, y: 0 },
      { x: 130, y: 0 },
      { x: 130, y: 80 },
      { x: 200, y: 80 },
    ]);
  });

  it('keeps an end where it is with a jog next to it', () => {
    expect(slideSegment(z, 0, -25)).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: -25 },
      { x: 100, y: -25 },
      { x: 100, y: 80 },
      { x: 200, y: 80 },
    ]);
  });

  it('turns a straight line into a detour, both ends staying', () => {
    expect(slideSegment([{ x: 0, y: 0 }, { x: 0, y: 100 }], 0, 40)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 20 },
      { x: 40, y: 20 },
      { x: 40, y: 80 },
      { x: 0, y: 80 },
      { x: 0, y: 100 },
    ]);
  });

  it('merges a segment slid onto its neighbour, and does nothing for no move', () => {
    // The middle slid back to x 0 lines up with the start: the Z becomes an L.
    expect(slideSegment(z, 1, -100)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 80 },
      { x: 200, y: 80 },
    ]);
    expect(slideSegment(z, 1, 0)).toEqual(z);
  });
});

describe('segmentHandles', () => {
  it('puts a handle in the middle of each segment long enough to grab', () => {
    expect(segmentHandles([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 10 }, { x: 160, y: 10 }])).toEqual([
      { k: 0, at: { x: 50, y: 0 }, vertical: false },
      { k: 2, at: { x: 130, y: 10 }, vertical: false },
    ]);
  });
});

describe('snapSegment', () => {
  // The two boxes are in line at x -65; the middle part is 1 px off, on a grid line.
  const kinked = [{ x: -65, y: -254 }, { x: -65, y: -190 }, { x: -66, y: -190 }, { x: -66, y: -116 }, { x: -65, y: -116 }, { x: -65, y: -44 }];
  it('puts a part in line with the rest of the route', () => {
    expect(snapSegment(kinked, 2, -68, 6)).toBe(-65);
    expect(slideSegment(kinked, 2, 1)).toEqual([kinked[0], kinked[5]]);
  });
  it('keeps a straight line straight until it is dragged further', () => {
    const line = [{ x: 0, y: 0 }, { x: 0, y: 100 }];
    expect(snapSegment(line, 0, 5, 6)).toBe(0);
    expect(snapSegment(line, 0, 8, 6)).toBeUndefined();
  });
});
