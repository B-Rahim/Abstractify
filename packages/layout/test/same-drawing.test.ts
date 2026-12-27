import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { buildBundle, moveNodes, type View } from '../src/index.js';

/**
 * Drawings of a crowded page, kept in the snapshot file. The loops that lead
 * lines past names, place labels and route lines are written to be fast
 * (docs/research/performance-study.md): a change that is only about speed must
 * not move anything here. After a change that is meant to draw differently,
 * look at a page in the editor, then run `pnpm test same-drawing -u`.
 */
function crowdedPage(groups: number, parts: number, seed: number): string {
  let s = seed;
  const pick = (k: number) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >> 8) % k;
  const out = ['title: "Crowded"'];
  for (let g = 0; g < groups; g++) {
    out.push(`g${g} = container "Group ${g}" {`);
    for (let i = 0; i < parts; i++) out.push(`  p${i} = ${i % 4 ? 'rounded' : 'diamond'} "Part ${g} ${i}"`);
    for (let i = 1; i < parts; i++) out.push(`  p${pick(i)} -> p${i} "step ${i}"`);
    out.push('}');
  }
  for (let g = 1; g < groups; g++) for (let k = 0; k < 3; k++) out.push(`g${pick(g)}.p${pick(parts)} -> g${g}.p${pick(parts)} "link ${k}"`);
  return out.join('\n') + '\n';
}

const drawing = (v: View) => [
  `${v.width}x${v.height}`,
  ...v.nodes.map((n) => `${n.id} ${n.x},${n.y} ${n.width}x${n.height}`),
  ...v.edges.map((e) => `${e.id} ${e.points.map((p) => `${p.x},${p.y}`).join(' ')}${e.labelBox ? ` [${e.labelBox.x},${e.labelBox.y}]` : ''}`),
];

describe('a crowded page is drawn the same', () => {
  it.each([1, 2])('seed %i', async (seed) => {
    const project = buildProject({ name: 'x', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: crowdedPage(6, 8, seed) }] });
    const sidecar = (await buildBundle(project)).sidecars['main.abs']!;
    const first = sidecar.views['']!.view;
    expect(drawing(first)).toMatchSnapshot('first layout');

    const at = (id: string) => first.nodes.find((n) => n.id === id)!;
    const move = (id: string, dx: number, dy: number, dragging: boolean) => drawing(moveNodes(sidecar, '', [{ id, x: at(id).x + dx, y: at(id).y + dy }], dragging).views['']!.view);
    expect(move('g1', 90, 70, true)).toMatchSnapshot('a container while dragged');
    expect(move('g2.p3', -60, 45, false)).toMatchSnapshot('a part dropped');
  });
});
