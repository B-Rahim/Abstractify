import { describe, expect, it } from 'vitest';
import { routeEdges, simplify, type Point, type Rect, type RouteRequest } from '../src/route.js';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Whether segment a-b passes through the interior of r. */
function crosses(a: Point, b: Point, r: Rect): boolean {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return x1 > r.x + 0.5 && x0 < r.x + r.width - 0.5 && y1 > r.y + 0.5 && y0 < r.y + r.height - 0.5;
}

function orthogonal(pts: Point[]): boolean {
  return pts.every((p, i) => i === 0 || p.x === pts[i - 1]!.x || p.y === pts[i - 1]!.y);
}

/** Random non-overlapping boxes on a grid. */
function scene(seed: number, n: number, w = 1400, h = 900): Rect[] {
  const r = rng(seed);
  const boxes: Rect[] = [];
  while (boxes.length < n) {
    const b = { x: Math.round(r() * w), y: Math.round(r() * h), width: 60 + Math.round(r() * 100), height: 40 + Math.round(r() * 40) };
    if (boxes.every((o) => b.x > o.x + o.width + 30 || o.x > b.x + b.width + 30 || b.y > o.y + o.height + 30 || o.y > b.y + b.height + 30)) boxes.push(b);
  }
  return boxes;
}

describe('router', () => {
  it('goes around a box in the way', () => {
    const a = { x: 0, y: 0, width: 80, height: 40 };
    const wall = { x: 150, y: -100, width: 40, height: 240 };
    const b = { x: 300, y: 0, width: 80, height: 40 };
    const pts = routeEdges([{ id: 'e', source: { rect: a }, target: { rect: b }, obstacles: [wall] }]).get('e')!;
    expect(orthogonal(pts)).toBe(true);
    for (let i = 1; i < pts.length; i++) expect(crosses(pts[i - 1]!, pts[i]!, wall)).toBe(false);
    expect(pts.length).toBeLessThanOrEqual(6);
  });

  it('takes a straight line when nothing is in the way', () => {
    const pts = routeEdges([{ id: 'e', source: { rect: { x: 0, y: 0, width: 80, height: 40 } }, target: { rect: { x: 300, y: 0, width: 80, height: 40 } }, obstacles: [] }]).get('e')!;
    expect(pts).toEqual([{ x: 80, y: 20 }, { x: 300, y: 20 }]);
  });

  it('uses a port and its side', () => {
    const a = { x: 0, y: 0, width: 80, height: 40 };
    const b = { x: 300, y: 100, width: 80, height: 40 };
    const pts = routeEdges([{ id: 'e', source: { rect: a, port: { x: 40, y: 40, side: 'bottom' } }, target: { rect: b }, obstacles: [] }]).get('e')!;
    expect(pts[0]).toEqual({ x: 40, y: 40 });
    expect(pts[1]!.x).toBe(40);
    expect(pts[1]!.y).toBeGreaterThan(40);
  });

  it('leaves a frame inwards to reach a child', () => {
    const frame = { x: 0, y: 0, width: 400, height: 300 };
    const child = { x: 150, y: 120, width: 80, height: 40 };
    const pts = routeEdges([{ id: 'e', source: { rect: frame, inward: true }, target: { rect: child }, obstacles: [] }]).get('e')!;
    expect(orthogonal(pts)).toBe(true);
    const p = pts[0]!;
    expect(p.x === 0 || p.x === 400 || p.y === 0 || p.y === 300).toBe(true);
  });

  it('fuzz: 60 random scenes, routes are orthogonal and never cross a box', () => {
    const bad: string[] = [];
    let total = 0;
    let bends = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const boxes = scene(seed, 25);
      const r = rng(seed * 31);
      const reqs: RouteRequest[] = [];
      for (let k = 0; k < 15; k++) {
        const i = Math.floor(r() * boxes.length);
        let j = Math.floor(r() * boxes.length);
        if (j === i) j = (j + 1) % boxes.length;
        reqs.push({ id: `${k}`, source: { rect: boxes[i]! }, target: { rect: boxes[j]! }, obstacles: boxes.filter((_, x) => x !== i && x !== j) });
      }
      for (const [id, pts] of routeEdges(reqs)) {
        total++;
        bends += pts.length - 2;
        if (!orthogonal(pts)) bad.push(`seed ${seed} ${id}: not orthogonal`);
        for (let s = 1; s < pts.length; s++) for (const b of boxes) if (crosses(pts[s - 1]!, pts[s]!, b)) bad.push(`seed ${seed} ${id}: crosses a box`);
      }
    }
    console.log(`fuzz: ${total} routes, ${(bends / total).toFixed(2)} bends per route`);
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it('speed: 100 boxes, 120 edges', () => {
    const boxes = scene(7, 100, 3200, 2000);
    const r = rng(99);
    const reqs: RouteRequest[] = Array.from({ length: 120 }, (_, k) => {
      const i = Math.floor(r() * 100);
      const j = (i + 1 + Math.floor(r() * 99)) % 100;
      return { id: `${k}`, source: { rect: boxes[i]! }, target: { rect: boxes[j]! }, obstacles: boxes.filter((_, x) => x !== i && x !== j) };
    });
    const t = performance.now();
    routeEdges(reqs);
    const ms = performance.now() - t;
    console.log(`speed: 120 edges among 100 boxes in ${ms.toFixed(0)} ms (${(ms / 120).toFixed(1)} ms per edge)`);
    expect(ms / 120).toBeLessThan(50);
  });

  it('simplify drops collinear points', () => {
    expect(simplify([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }])).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }]);
  });

  it('floating ends of boxes that share no span attach at side middles, not near corners', () => {
    // Diagonal neighbours (the user's report: after a move, lines hugged the corners).
    const a = { x: 0, y: 0, width: 120, height: 70 };
    const b = { x: 300, y: 250, width: 120, height: 70 };
    const pts = routeEdges([{ id: 'e', source: { rect: a }, target: { rect: b }, obstacles: [] }]).get('e')!;
    const mid = (r: Rect, p: Point) => p.x === r.x + r.width / 2 || p.y === r.y + r.height / 2;
    expect(mid(a, pts[0]!)).toBe(true);
    expect(mid(b, pts.at(-1)!)).toBe(true);
  });
});

describe('ends that nearly meet', () => {
  const route = (x: number) => {
    const a = { x: 0, y: 0, width: 140, height: 50 };
    const b = { x, y: 200, width: 121, height: 50 };
    const port = (r: Rect, side: 'top' | 'bottom') => ({ rect: r, port: { x: r.x + r.width / 2, y: side === 'top' ? r.y : r.y + r.height, side } });
    return routeEdges([{ id: 'e', source: port(a, 'bottom'), target: port(b, 'top'), obstacles: [] }]).get('e')!;
  };
  it('are joined by a straight line when half a pixel apart', () => {
    expect(route(9)).toEqual([{ x: 70, y: 50 }, { x: 70, y: 200 }]);
    expect(route(10)).toEqual([{ x: 70, y: 50 }, { x: 70, y: 200 }]);
  });
  it('keep their corners when further apart', () => {
    expect(route(12)).toHaveLength(4);
  });
});
