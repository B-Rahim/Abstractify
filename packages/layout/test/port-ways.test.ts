// A hidden part's lines in and out have a port each (ADR-0006).
import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { buildViewGraph, layoutDiagram } from '../src/index.js';

const diagram = (lines: string) =>
  buildProject({ name: 't', root: 'a.abs', files: [{ file: 'a.abs', text: `a = rectangle "A"\nb = rectangle "B"\nbox = container "Box" {\n  collapsed: true\n  desk = rectangle "Desk"\n  shelf = rectangle "Shelf"\n}\n${lines}\n` }], libraries: [] }).diagrams[0]!;
const IN = 'a -> box.desk';
const OUT = 'box.desk -> b';
const ends = (lines: string) => buildViewGraph(diagram(lines), '').edges.map((e) => e.sourcePort ?? e.targetPort);
const ports = (lines: string) => [...buildViewGraph(diagram(lines), '').roots.find((r) => r.id === 'box')!.ports.values()];

describe('ports of a hidden part', () => {
  it('are two when lines come in and go out, both with its name', () => {
    expect(ports(`${IN}\n${OUT}`).map((p) => [p.id, p.label, p.inner])).toEqual([['in:box.desk', 'Desk', 'box.desk'], ['out:box.desk', 'Desk', 'box.desk']]);
    expect(ends(`${IN}\n${OUT}`)).toEqual(['in:box.desk', 'out:box.desk']);
    expect(ends(`${OUT}\n${IN}`)).toEqual(['out:box.desk', 'in:box.desk']);
  });

  it('are one for lines one way, and for lines without one', () => {
    expect(ports(OUT)).toHaveLength(1);
    expect(ports(`${IN}\nb -> box.desk`)).toHaveLength(1);
    expect(ports('a -> box.desk\nbox.desk <-> b')).toHaveLength(1);
    expect(ports('a -> box.desk\nbox.shelf -> b').map((p) => p.id)).toEqual(['in:box.desk', 'in:box.shelf']);
  });

  it('are drawn apart, the way in before the way out', async () => {
    const v = (await layoutDiagram(diagram(`${IN}\n${OUT}`))).views[0]!;
    const [i, o] = v.nodes.find((n) => n.id === 'box')!.ports;
    expect([i!.side, o!.side]).toEqual(['top', 'bottom']);
  });

  const spot = (v: { nodes: { id: string; ports: { id: string; x: number; y: number; side: string }[] }[] }, id: string) => {
    const p = v.nodes.find((n) => n.id === 'box')!.ports.find((q) => q.id === id)!;
    return [p.x, p.y, p.side];
  };
  it('leave a stored line where it is when the first line the other way comes, and when it goes', async () => {
    for (const [one, way] of [[OUT, 'out'], [IN, 'in']] as const) {
      const before = await layoutDiagram(diagram(one));
      const both = await layoutDiagram(diagram(one === OUT ? `${OUT}\n${IN}` : `${IN}\n${OUT}`), before.sidecar);
      expect(spot(both.views[0]!, `${way}:box.desk`)).toEqual(spot(before.views[0]!, 'in:box.desk'));
      expect(spot(both.views[0]!, 'in:box.desk')).not.toEqual(spot(both.views[0]!, 'out:box.desk'));
      const after = await layoutDiagram(diagram(one), both.sidecar);
      expect(after.views[0]!.nodes.find((n) => n.id === 'box')!.ports).toHaveLength(1);
      expect(spot(after.views[0]!, 'in:box.desk')).toEqual(spot(both.views[0]!, `${way}:box.desk`));
    }
  });
});
