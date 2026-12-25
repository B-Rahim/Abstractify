import { describe, expect, it } from 'vitest';
import { FLOW_GAP, flowSpot, laneSpot, pickerStep, QUICK_GAP, quickSpot } from '../src/edits';

const src = { id: 'a', x: 100, y: 100, width: 140, height: 50 };

describe('quickSpot (draw.io quick-add arrows)', () => {
  it('puts the new part beside the source on that side, lined up, a gap away', () => {
    expect(quickSpot([src], src, 'right')).toEqual({ x: 240 + QUICK_GAP, y: 100 });
    expect(quickSpot([src], src, 'left')).toEqual({ x: 100 - QUICK_GAP - 140, y: 100 });
    expect(quickSpot([src], src, 'bottom')).toEqual({ x: 100, y: 150 + QUICK_GAP });
    expect(quickSpot([src], src, 'top')).toEqual({ x: 100, y: 100 - QUICK_GAP - 50 });
  });

  it('centres a part of another size on the source', () => {
    expect(quickSpot([src], src, 'bottom', { width: 60, height: 60 })).toEqual({ x: 140, y: 150 + QUICK_GAP });
  });

  it('goes further along that side while a sibling is in the way, ignoring parts elsewhere', () => {
    const inTheWay = { id: 'b', x: 300, y: 90, width: 140, height: 60 };
    const elsewhere = { id: 'c', x: 500, y: 100, width: 140, height: 50, parent: 'box' };
    expect(quickSpot([src, inTheWay, elsewhere], src, 'right')).toEqual({ x: 300 + 140 + QUICK_GAP, y: 100 });
  });
});

describe('pickerStep (arrow keys in the shape picker)', () => {
  it('moves in the grid and stops at its edges', () => {
    const go = (at: number, key: string) => pickerStep(at, key, 0, 12, 5);
    expect([go(0, 'ArrowRight'), go(1, 'ArrowLeft'), go(1, 'ArrowDown'), go(6, 'ArrowUp')]).toEqual([1, 0, 6, 1]);
    expect([go(0, 'ArrowLeft'), go(3, 'ArrowUp'), go(11, 'ArrowRight'), go(9, 'ArrowDown')]).toEqual([0, 3, 11, 9]);
    expect(go(3, 'Enter')).toBeUndefined();
  });

  it('goes through the relations above a class, then into the grid and back', () => {
    const go = (at: number, key: string) => pickerStep(at, key, 4, 12, 5);
    expect([go(0, 'ArrowUp'), go(0, 'ArrowDown'), go(3, 'ArrowDown'), go(4, 'ArrowUp'), go(4, 'ArrowDown')]).toEqual([0, 1, 4, 3, 9]);
  });
});

describe('flowSpot and laneSpot (adding a step to a flowchart)', () => {
  const size = { width: 100, height: 40 };
  const under = { id: 'b', x: 100, y: 200, width: 140, height: 50 };

  it('takes the next free row under the step, centred on it', () => {
    expect(flowSpot([src], src, 'bottom', size)).toEqual({ x: 120, y: 150 + FLOW_GAP.row });
    expect(flowSpot([src, under], src, 'bottom', size)).toEqual({ x: 120, y: 250 + FLOW_GAP.row });
  });

  it('puts the other answer of a decision beside the first, in its row', () => {
    expect(flowSpot([src, under], src, 'bottom', size, true)).toEqual({ x: 240 + FLOW_GAP.beside, y: 205 });
  });

  it('goes to the middle of the lane it is let go in, level with the step it comes from', () => {
    const lane = { id: 'l', x: 400, y: 0, width: 200, height: 600 };
    expect(laneSpot([src, lane], lane, src, 135, size)).toEqual({ x: 450, y: 105 });
    expect(laneSpot([src, lane], lane, src, 320, size)).toEqual({ x: 450, y: 300 });
    const there = { id: 'l.a', parent: 'l', x: 440, y: 100, width: 120, height: 50 };
    expect(laneSpot([src, lane, there], lane, src, 135, size)).toEqual({ x: 450, y: 150 + FLOW_GAP.row });
  });
});
