import { describe, expect, it } from 'vitest';
import { segmentHandles, slideSegment } from '../src/bends';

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
