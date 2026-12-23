import { describe, expect, it } from 'vitest';
import { fitTo, keepSame } from '../src/Canvas';
import { plainColor } from '../src/picture';

describe('Fit', () => {
  const pad = { top: 60, right: 20, bottom: 20, left: 20 };
  it('puts the middle of the content in the middle of the room that is left', () => {
    const v = fitTo({ x: 100, y: 50, width: 2000, height: 400 }, { width: 1040, height: 880 }, pad, 0.004, 1);
    expect(v.zoom).toBe(0.5);
    expect(v.x + 1100 * v.zoom).toBe(520);
    expect(v.y + 250 * v.zoom).toBe(460);
  });
  it('shows a very tall diagram whole, and does not blow up a small one', () => {
    const tall = fitTo({ x: 0, y: 0, width: 5000, height: 80000 }, { width: 1040, height: 880 }, pad, 0.004, 1);
    expect(tall.zoom).toBe(0.01);
    expect(fitTo({ x: 0, y: 0, width: 50, height: 50 }, { width: 1040, height: 880 }, pad, 0.004, 1).zoom).toBe(1);
  });
});

describe('what an edit draws again', () => {
  const item = (id: string, label: string, image?: string) => ({ id, data: { label, ...(image ? { image } : {}) } });
  it('is only what says something else', () => {
    const same = keepSame<ReturnType<typeof item>>();
    const [a, b] = same([item('a', 'A'), item('b', 'B')]);
    const next = same([item('a', 'A'), item('b', 'Changed')]);
    expect(next[0]).toBe(a);
    expect(next[1]).not.toBe(b);
    expect(next[1]!.data.label).toBe('Changed');
  });
  it('includes a shape whose picture changed', () => {
    const same = keepSame<ReturnType<typeof item>>();
    const [a] = same([item('a', 'A', 'data:1')]);
    expect(same([item('a', 'A', 'data:1')])[0]).toBe(a);
    expect(same([item('a', 'A', 'data:2')])[0]!.data).toEqual({ label: 'A', image: 'data:2' });
  });
});

describe('colours in an SVG export', () => {
  it('are plain rgb, with how much of them apart', () => {
    expect(plainColor('rgb(1, 2, 3)')).toEqual({ color: 'rgb(1, 2, 3)', opacity: 1 });
    expect(plainColor('rgba(1, 2, 3, 0.5)')).toEqual({ color: 'rgb(1, 2, 3)', opacity: 0.5 });
    expect(plainColor('color(srgb 1 0.5 none / 0.25)')).toEqual({ color: 'rgb(255, 128, 0)', opacity: 0.25 });
  });
});
