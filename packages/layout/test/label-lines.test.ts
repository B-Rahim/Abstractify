import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { layoutDiagram } from '../src/index.js';
import { textWidth, wrappedLines } from '../src/measure.js';

const d = (text: string) => buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }).diagrams[0]!;
const nodeOf = (r: Awaited<ReturnType<typeof layoutDiagram>>, id: string) => r.views[0]!.nodes.find((n) => n.id === id)!;

describe('labels of more lines', () => {
  it('are as wide as their widest line and as high as all of them', () => {
    expect(textWidth('ab\nabcd\na')).toBe(textWidth('abcd'));
    expect(wrappedLines('a\nb\n\nc', 200)).toBe(4);
  });
  it('make every kind of shape high enough', async () => {
    for (const kind of ['rectangle', 'diamond', 'circle', 'actor', 'class', 'icon', 'person']) {
      const one = nodeOf(await layoutDiagram(d(`a = ${kind} "One"\n`)), 'a');
      const five = nodeOf(await layoutDiagram(d(`a = ${kind} "One\\n2\\n3\\n4\\n5"\n`)), 'a');
      expect(five.height, kind).toBeGreaterThanOrEqual(one.height + 3 * 16);
      expect(five.width, kind).toBe(one.width);
    }
  });
  it('give a connection label its room', async () => {
    const v = (await layoutDiagram(d('a = rectangle\nb = rectangle\na -> b "one\\ntwo"\n'))).views[0]!;
    expect(v.edges[0]!.labelBox!.height).toBe(30);
  });
});

describe('a shape whose text changes its size', () => {
  const T = 'a = rectangle "A"\nb = rectangle "B"\nk = class "K"\na -> b\n';
  it('keeps its middle, there and back', async () => {
    const first = await layoutDiagram(d(T));
    const mid = (n: { x: number; width: number }) => n.x + n.width / 2;
    const long = await layoutDiagram(d(T.replace('"A"', '"A much longer name now"')), first.sidecar);
    expect(nodeOf(long, 'a').width).toBeGreaterThan(nodeOf(first, 'a').width);
    expect(Math.abs(mid(nodeOf(long, 'a')) - mid(nodeOf(first, 'a')))).toBeLessThanOrEqual(0.5);
    const back = await layoutDiagram(d(T), long.sidecar);
    expect(nodeOf(back, 'a')).toMatchObject({ x: nodeOf(first, 'a').x, y: nodeOf(first, 'a').y });
  });
  it('a class box keeps its top as rows are added', async () => {
    const first = await layoutDiagram(d(T));
    const more = await layoutDiagram(d(T.replace('k = class "K"', 'k = class "K" {\n  fields: ["a", "b", "c"]\n}')), first.sidecar);
    expect(nodeOf(more, 'k').height).toBeGreaterThan(nodeOf(first, 'k').height);
    expect(nodeOf(more, 'k').y).toBe(nodeOf(first, 'k').y);
  });
});
