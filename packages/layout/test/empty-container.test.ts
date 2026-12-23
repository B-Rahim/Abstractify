import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { layoutDiagram } from '../src/index.js';

const diagram = (text: string) => buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }).diagrams[0]!;
const box = (v: { nodes: { id: string }[] }) => v.nodes.find((n) => n.id === 'box') as { role: string; width: number; height: number; drillable: boolean };

describe('a container with nothing in it', () => {
  it('is a frame with room for a first part, and has no level to open', async () => {
    const { views } = await layoutDiagram(diagram('box = container "Box"\na = rectangle "A"\n'));
    expect(box(views[0]!)).toMatchObject({ role: 'frame', drillable: false });
    expect(box(views[0]!).width).toBeGreaterThanOrEqual(200);
    expect(box(views[0]!).height).toBeGreaterThanOrEqual(140);
    expect(views).toHaveLength(1);
  });

  it('keeps its frame when its last part leaves', async () => {
    const full = await layoutDiagram(diagram('box = container "Box" {\n  a = rectangle "A"\n  b = rectangle "B"\n}\n'));
    const was = box(full.views[0]!);
    const after = await layoutDiagram(diagram('box = container "Box"\na = rectangle "A"\nb = rectangle "B"\n'), full.sidecar);
    expect(box(after.views[0]!)).toMatchObject({ role: 'frame', width: was.width, height: was.height });
  });

  it('a plain shape without parts stays a shape', async () => {
    const { views } = await layoutDiagram(diagram('box = rectangle "Box"\n'));
    expect(box(views[0]!).role).toBe('element');
  });
});
