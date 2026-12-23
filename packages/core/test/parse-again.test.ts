import { describe, expect, it } from 'vitest';
import { offsetToPosition } from '../src/diagnostics';
import { parseFile } from '../src/parse';

describe('places in a text', () => {
  it('are the line and column counted from the start', () => {
    const text = 'ab\n\ncde\r\nf\n';
    for (let i = 0; i <= text.length + 2; i++) {
      const before = text.slice(0, i).split('\n');
      expect(offsetToPosition(text, i)).toEqual({ line: before.length, column: before[before.length - 1]!.length + 1 });
    }
    expect(offsetToPosition('', 0)).toEqual({ line: 1, column: 1 });
  });
});

describe('parsing the same text again', () => {
  it('gives the same answer, and what a caller adds to the problems stays its own', () => {
    const first = parseFile('a.abs', 'a = = "A"\n');
    const count = first.diagnostics.length;
    expect(count).toBeGreaterThan(0);
    first.diagnostics.push(first.diagnostics[0]!);
    expect(parseFile('a.abs', 'a = = "A"\n').diagnostics).toHaveLength(count);
  });
  it('keeps files with the same text apart', () => {
    parseFile('a.abs', 'x = = "X"\n');
    expect(parseFile('b.abs', 'x = = "X"\n').diagnostics[0]!.span.file).toBe('b.abs');
  });
});
