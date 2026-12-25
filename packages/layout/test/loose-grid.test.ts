import { describe, expect, it } from 'vitest';
import { buildProject } from '@abstractify/core';
import { layoutDiagram, relayoutView, type View } from '../src/index.js';

const project = (text: string) => buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }] }).diagrams[0]!;
const lay = async (text: string) => (await layoutDiagram(project(text))).views[0]!;
const parts = (n: number, body = 'class { fields: ["+id: int", "+name: str"] }') => Array.from({ length: n }, (_, i) => `n${i} = ${body}`).join('\n');
const chain = 'a = rectangle\nb = rectangle\nc = rectangle\na -> b\nb -> c\n';
const rows = (v: View) => new Set(v.nodes.filter((n) => /(^|\.)n\d+$/.test(n.id)).map((n) => n.y)).size;
const overlaps = (v: View) =>
  v.nodes.flatMap((a, i) => v.nodes.slice(i + 1).filter((b) => a.parent === b.parent && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).map((b) => `${a.id}/${b.id}`));

// ELK puts nodes without lines in one long row (ADR-0015).
describe('nodes that no line joins', () => {
  it('wrap into rows, in the order they are written', async () => {
    // A relation keeps the page top to bottom, as class pages are.
    const v = await lay(`p = class\nq = class\nq -> p { relation: inheritance }\n${parts(16)}`);
    expect(rows(v)).toBeGreaterThan(2);
    expect(v.width / v.height).toBeLessThan(2.5);
    expect(overlaps(v)).toEqual([]);
    const loose = v.nodes.filter((n) => /^n\d+$/.test(n.id));
    const reading = [...loose].sort((a, b) => a.y - b.y || a.x - b.x).map((n) => n.id);
    expect(reading).toEqual(Array.from({ length: 16 }, (_, i) => `n${i}`));
  });

  it('wrap inside a container, beside what is connected there, and stay inside it', async () => {
    const v = await lay(`x = rectangle\nf = container {\n${chain}${parts(14, 'rectangle')}\n}\nx -> f.a`);
    const f = v.nodes.find((n) => n.id === 'f')!;
    const inside = v.nodes.filter((n) => n.parent === 'f');
    expect(inside).toHaveLength(17);
    expect(rows(v)).toBeGreaterThan(1);
    expect(overlaps(v)).toEqual([]);
    for (const n of inside) {
      expect(n.x >= f.x && n.y >= f.y && n.x + n.width <= f.x + f.width && n.y + n.height <= f.y + f.height).toBe(true);
    }
  });

  it('leave a stored layout alone until it is laid out again', async () => {
    const d = project(parts(12));
    const first = await layoutDiagram(d);
    const moved = structuredClone(first.sidecar);
    moved.views['']!.view.nodes.forEach((n, i) => ((n.x = 24 + i * 200), (n.y = 24)));
    expect(rows((await layoutDiagram(d, moved)).views[0]!)).toBe(1);
    const again = await relayoutView(d, moved, '');
    expect(rows(again.views['']!.view)).toBeGreaterThan(1);
  });
});
