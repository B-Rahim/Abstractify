import { describe, expect, it } from 'vitest';
import { arrangeMoves, TIDY_GAP } from '../src/arrange';
import type { ViewNode } from '../src/types';

const node = (id: string, x: number, y: number, width = 100, height = 50, parent?: string) => ({ id, x, y, width, height, parent }) as unknown as ViewNode;
const at = (moves: { id: string; x: number; y: number }[]) => Object.fromEntries(moves.map((m) => [m.id, [m.x, m.y]]));

describe('arrangeMoves', () => {
  const a = node('a', 0, 0);
  const b = node('b', 200, 30, 60, 40);
  const c = node('c', 500, 10, 80, 80);

  it('aligns to the selection bounds, moving only what changes', () => {
    expect(at(arrangeMoves([a, b, c], ['a', 'b', 'c'], 'top'))).toEqual({ b: [200, 0], c: [500, 0] });
    expect(at(arrangeMoves([a, b, c], ['a', 'b', 'c'], 'bottom'))).toEqual({ a: [0, 40], b: [200, 50] });
    expect(at(arrangeMoves([a, b, c], ['a', 'b', 'c'], 'middle'))).toEqual({ a: [0, 20], b: [200, 25], c: [500, 5] });
    expect(at(arrangeMoves([a, b], ['a', 'b'], 'right'))).toEqual({ a: [160, 0] });
    expect(at(arrangeMoves([a, b], ['a', 'b'], 'center'))).toEqual({ a: [80, 0], b: [100, 30] });
  });

  it('distributes equal space between neighbours, the ends staying', () => {
    // Free space 580 - (100+60+80) = 340: two gaps of 170.
    expect(at(arrangeMoves([a, b, c], ['c', 'a', 'b'], 'distribute-h'))).toEqual({ b: [270, 30] });
    expect(arrangeMoves([a, b], ['a', 'b'], 'distribute-h')).toEqual([]);
  });

  it('leaves out a node inside another selected node', () => {
    const box = node('box', 0, 200, 300, 200);
    const inner = node('box.x', 20, 240, 50, 50, 'box');
    expect(at(arrangeMoves([a, box, inner], ['a', 'box', 'box.x'], 'left'))).toEqual({});
    expect(at(arrangeMoves([b, box, inner], ['b', 'box', 'box.x'], 'left'))).toEqual({ b: [0, 30] });
  });

  it('tidies a rough row into one row with its median gap, lined up on the middle', () => {
    // Gaps 100 and 240: median 240 (upper middle of two); middles at 25.
    const moves = at(arrangeMoves([a, b, c], ['a', 'b', 'c'], 'tidy'));
    expect(moves).toEqual({ a: [0, 15], b: [340, 20], c: [640, 0] });
  });

  it('tidies a rough grid into even rows and columns', () => {
    const n = [node('p', 0, 0), node('q', 130, 8), node('r', 4, 90), node('s', 140, 95)];
    // Gaps: 30, 40 across, 32 down (90 - 58): median 32.
    expect(at(arrangeMoves(n, ['p', 'q', 'r', 's'], 'tidy'))).toEqual({ q: [132, 0], r: [0, 82], s: [132, 82] });
  });

  it('uses the default gap when shapes overlap', () => {
    const n = [node('p', 0, 0), node('q', 50, 10)];
    expect(at(arrangeMoves(n, ['p', 'q'], 'tidy'))).toEqual({ q: [100 + TIDY_GAP, 0] });
  });

  it('Tidy up puts blocks without a connection under the connected ones, not between them', () => {
    const n = [node('a', 0, 0), node('loose', 10, 100), node('b', 0, 200), node('c', 5, 300), node('note', 150, 5)];
    const edges = [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }];
    const p = Object.fromEntries(n.map((x) => [x.id, [x.x, x.y]]));
    Object.assign(p, at(arrangeMoves(n, n.map((x) => x.id), 'tidy', edges)));
    expect([p.a![0], p.b![0], p.c![0]]).toEqual([0, 0, 0]);
    const under = p.c![1]! + 50 + TIDY_GAP;
    expect(p.loose![1]).toBeGreaterThanOrEqual(under);
    expect(p.note![1]).toBeGreaterThanOrEqual(under);
    // Nothing connected, or everything: as before.
    expect(arrangeMoves(n, n.map((x) => x.id), 'tidy')).toEqual(arrangeMoves(n, n.map((x) => x.id), 'tidy', [{ source: 'a', target: 'elsewhere' }]));
  });
});
