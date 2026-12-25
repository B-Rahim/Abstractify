import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { layoutDiagram, moveNodes, setLines, type Sidecar, type View } from '../src/index.js';

// ADR-0049.
const diagram = (text: string) => buildProject({ name: 't', root: 'a.abs', files: [{ file: 'a.abs', text }], libraries: [] }).diagrams[0]!;
const boxes = 'a = rectangle "A"\nb = rectangle "B"\nc = rectangle "C"\nd = rectangle "D"\n';
const before = diagram(boxes + 'a -> b\nc -> d\n');
const after = diagram(boxes + 'a -> b "a long label here"\nc -> d "another long label"\nb -> c "and one more label"\nd -> a "back to the start"\n');
const at = (v: View) => v.nodes.map((n) => [n.id, n.x, n.y]);
const layout = async (d = before, s?: Sidecar, redraw = false) => layoutDiagram(d, s, { redraw });

describe('a page changed outside the editor', () => {
  it('is drawn afresh when nobody arranged it, and only when it changed', async () => {
    const { sidecar } = await layout();
    const fresh = await layout(after);
    expect((await layout(after, sidecar, true)).views).toEqual(fresh.views);
    expect(at((await layout(after, sidecar)).views[0]!)).toEqual(at((await layout()).views[0]!));
    expect(await layout(before, sidecar, true)).toMatchObject({ sidecar, relaidOut: [] });
  });

  it('keeps its places once something was placed by hand', async () => {
    const moved = (await layout(before, moveNodes((await layout()).sidecar, '', [{ id: 'a', x: 700, y: 500 }]))).sidecar;
    expect(at((await layout(after, moved, true)).views[0]!)).toEqual(at(moved.views['']!.view));
  });

  it('keeps the way the user chose to draw its lines', async () => {
    const chosen = (await layout(before, await setLines(before, (await layout()).sidecar, '', 'grouped'))).sidecar;
    expect((await layout(after, chosen, true)).sidecar.views['']!.lines).toBe('grouped');
  });
});

describe('labels after an edit', () => {
  it('keep off boxes and each other where there is room', async () => {
    const text = (l: string) => `a = rectangle "A"\nb = rectangle "B"\nc = rectangle "C"\na -> b "${l}"\na -> c "${l}"\na -> b "${l} too"\n`;
    const { sidecar } = await layout(diagram(text('x')));
    const v = (await layout(diagram(text('what goes over it')), sidecar)).views[0]!;
    const labels = v.edges.map((e) => e.labelBox!);
    const hit = (p: (typeof labels)[0], q: (typeof labels)[0]) => p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
    labels.forEach((l, i) => {
      expect(v.nodes.some((n) => hit(l, n))).toBe(false);
      expect(labels.slice(i + 1).some((o) => hit(l, o))).toBe(false);
    });
  });
});
