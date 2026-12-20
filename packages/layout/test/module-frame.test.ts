import { describe, expect, it } from 'vitest';
import { buildProject } from '@abstractify/core';
import { layoutDiagram, moveNodes } from '../src/index.js';

const diagram = (text: string) => buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }).diagrams[0]!;
const node = (v: { nodes: { id: string; x: number; y: number; width: number; height: number }[] }, id: string) => v.nodes.find((n) => n.id === id)!;

describe("a module's own view", () => {
  it('shows an empty module as a roomy frame, to put parts in', async () => {
    const { sidecar } = await layoutDiagram(diagram('app = Box "App"\n\nmodule Box "Box" {}\n'));
    const f = node(sidecar.views['Box']!.view, 'Box');
    expect(f.width).toBeGreaterThanOrEqual(360);
    expect(f.height).toBeGreaterThanOrEqual(240);
  });

  it('grows its frame to the left and up when a part is dragged past it', async () => {
    let { sidecar } = await layoutDiagram(diagram('app = Box "App"\n\nmodule Box "Box" {\n  a = circle "A"\n  b = circle "B"\n}\n'));
    const before0 = sidecar.views['Box']!.view;
    const before = node(before0, 'Box');
    const a = node(sidecar.views['Box']!.view, 'Box.a');
    sidecar = moveNodes(sidecar, 'Box', [{ id: 'Box.a', x: a.x - 200, y: a.y - 150 }]);
    const v = sidecar.views['Box']!.view;
    const f = node(v, 'Box');
    const moved = node(v, 'Box.a');
    // Inside, with the frame's padding, and nothing pushed off the view.
    expect(moved.x - f.x).toBe(22);
    expect(moved.y - f.y).toBe(46);
    expect(f.width).toBeGreaterThan(before.width);
    expect(f.height).toBeGreaterThan(before.height);
    // It lands where it was dropped, and nothing else moves.
    expect([moved.x, moved.y]).toEqual([a.x - 200, a.y - 150]);
    const b0 = node(before0, 'Box.b');
    const b = node(v, 'Box.b');
    expect([b.x, b.y]).toEqual([b0.x, b0.y]);
    expect(f.x + f.width).toBe(before.x + before.width);
  });
});
