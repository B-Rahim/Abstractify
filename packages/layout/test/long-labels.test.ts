import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { layoutDiagram } from '../src/index.js';
import { textWidth, wrappedLines } from '../src/measure.js';

const lay = async (text: string) => (await layoutDiagram(buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }).diagrams[0]!)).views[0]!;
const LONG = 'A service that collects the measurements of every field station, checks them against the limits set by the grower, and tells whoever is on duty when something looks wrong today';

describe('long labels', () => {
  it('counts lines, breaking words that are too long for one', () => {
    expect(wrappedLines('Short', 200)).toBe(1);
    expect(wrappedLines('', 200)).toBe(1);
    expect(wrappedLines(LONG, 240)).toBeGreaterThanOrEqual(Math.ceil(textWidth(LONG) / 240));
    expect(wrappedLines('x'.repeat(100), 200)).toBe(Math.ceil(textWidth('x'.repeat(100)) / 200));
  });

  it('the box grows down to hold its label', async () => {
    for (const kind of ['rectangle', 'rounded', 'cylinder', 'cloud', 'hexagon', 'note', 'queue', 'component', 'document', 'package']) {
      const n = (await lay(`a = ${kind} "${LONG}"\n`)).nodes[0]!;
      expect(n.height, kind).toBeGreaterThanOrEqual(wrappedLines(LONG, n.width - 22) * 16 + 8);
    }
  });

  it('short labels keep the size they had', async () => {
    const n = (await lay('a = rectangle "Pump"\n')).nodes[0]!;
    expect([n.width, n.height]).toEqual([120, 54]);
  });
});
