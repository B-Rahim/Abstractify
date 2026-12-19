import { describe, expect, it } from 'vitest';
import type { Sidecar } from '@abstractify/layout';
import { sidecarsToSave } from '../src/workspace';

const sc = (n: number) => ({ version: 2, views: { [`v${n}`]: {} } }) as unknown as Sidecar;

describe('sidecarsToSave', () => {
  it('saves changed layouts of files that parse, never of files with a syntax error', () => {
    const stored = { 'a.abs': JSON.stringify(sc(1)), 'b.abs': JSON.stringify(sc(1)), 'c.abs': JSON.stringify(sc(1)) };
    const laidOut = { 'a.abs': sc(1), 'b.abs': sc(2), 'c.abs': sc(2) };
    expect(sidecarsToSave(stored, laidOut, ['c.abs']).map(([f]) => f)).toEqual(['b.abs']);
  });
});
