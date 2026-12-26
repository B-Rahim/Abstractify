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

describe('names of parts outside a level', () => {
  // As the viewer draws them (600 12px), measured in a browser.
  it.each([['Viewer', 38], ['Working copy', 80], ['Commands', 61.5], ['commander', 65.4], ['Command line program', 129.9], ['MMMM gateway', 93.2]])('%s fits in its box', async (label, drawn) => {
    const p = buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text: `o = rectangle "${label}"\nc = container "C" { a = rectangle "A" }\no -> c.a\n` }] });
    const stub = (await layoutDiagram(p.diagrams[0]!)).views.find((v) => v.id === 'c')!.nodes.find((n) => n.role === 'stub')!;
    expect(stub.width - 27).toBeGreaterThanOrEqual(drawn); // 12 px of room and the border on each side
    expect(stub.width - 27).toBeLessThan(drawn * 1.15 + 6);
  });

  it('a page stored with narrower ones gets them wide enough once, and nothing else moves', async () => {
    const d = buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text: 'o = rectangle "Command line program"\nc = container "C" { a = rectangle "A" }\no -> c.a\n' }] }).diagrams[0]!;
    const now = (await layoutDiagram(d)).sidecar;
    const stored = structuredClone(now);
    const c = stored.views.c!;
    c.simpler = 3;
    const stub = c.view.nodes.find((n) => n.role === 'stub')!;
    stub.width -= 30;
    const next = await layoutDiagram(d, stored);
    const v = next.views.find((x) => x.id === 'c')!;
    expect(v.nodes.find((n) => n.role === 'stub')!.width).toBe(stub.width + 30);
    expect(v.nodes.filter((n) => n.role !== 'stub')).toEqual(c.view.nodes.filter((n) => n.role !== 'stub'));
    expect(next.sidecar.views.c!.simpler).toBe(4);
    expect((await layoutDiagram(d, next.sidecar)).sidecar).toEqual(next.sidecar);
  });
});
