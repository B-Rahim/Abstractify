import { describe, expect, it } from 'vitest';
import { cramped, handlesOf } from '../src/selection';

const names = (hs: ReturnType<typeof handlesOf>) => hs.map((h) => h.at);

describe('handles of a selected shape (draw.io)', () => {
  it('puts eight on the corners and the middles of the sides, just off the shape', () => {
    const hs = handlesOf(120, 60);
    expect(hs).toHaveLength(8);
    expect(hs.find((h) => h.at === 'top-left')).toMatchObject({ x: -4, y: -4 });
    expect(hs.find((h) => h.at === 'right')).toMatchObject({ x: 124, y: 30 });
    expect(hs.find((h) => h.at === 'bottom')).toMatchObject({ x: 60, y: 64 });
  });

  it('moves them outside a small or thin box', () => {
    expect(cramped(120, 60)).toBe(false);
    expect(cramped(120, 8)).toBe(true);
    const hs = handlesOf(20, 20);
    expect(hs).toHaveLength(8);
    expect(hs.find((h) => h.at === 'top-left')).toMatchObject({ x: -10, y: -10 });
    expect(hs.find((h) => h.at === 'bottom')).toMatchObject({ x: 10, y: 30 });
  });

  it('keeps only the four side ones on a tiny box', () => {
    expect(names(handlesOf(9, 9))).toEqual(['top', 'left', 'right', 'bottom']);
  });

  it('leaves out a side handle that would cover a port, never a corner', () => {
    expect(names(handlesOf(120, 80, [{ x: 60, y: 0 }, { x: 0, y: 5 }]))).toEqual(['top-left', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right']);
  });
});
