import { buildProject } from '../../core/src/index';
import { layoutDiagram } from '../../layout/src/index';
import { ReactFlowProvider } from '@xyflow/react';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NodeBody } from '../src/Canvas';

/** The queue as drawn: where its label may stand, and where the round end begins. */
function drawn(width: number, node: Record<string, unknown> = {}) {
  const data = {
    node: { id: 'n', element: 'n', role: 'element', label: 'Name', drillable: false, x: 0, y: 0, width, height: 54, ports: [], ...node },
    info: { path: 'n', label: 'Name', shape: 'queue', style: {}, children: [], ports: [] },
    state: 'normal',
    interactive: false,
  };
  const html = renderToStaticMarkup(h(ReactFlowProvider, null, h(NodeBody as never, { id: 'n', data })));
  const num = (re: RegExp) => Number(re.exec(html)![1]);
  const text = /class="node-text[^>]*style="([^"]*)"/.exec(html)![1]!;
  const pad = (side: string) => Number(new RegExp(`padding-${side}:([\\d.]+)`).exec(text)![1]);
  return { from: pad('left'), to: width - pad('right'), end: num(/<ellipse cx="([\d.]+)"/) - num(/<ellipse[^>]* rx="([\d.]+)"/) };
}

describe('the label of a queue', () => {
  it.each([120, 135, 280])('keeps clear of its round end, %i px wide', (width) => {
    const q = drawn(width);
    expect(q.to).toBeLessThanOrEqual(q.end - 3);
  });

  it('and so it does at the head of a lifeline', () => {
    const q = drawn(135, { lifeline: { head: 40 }, height: 280 });
    expect(q.to).toBeLessThanOrEqual(q.end - 3);
  });

  it('has room on one line', async () => {
    const p = buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: 'jobs = queue "Conversion jobs"\n' }] });
    const { width } = (await layoutDiagram(p.diagrams[0]!)).views[0]!.nodes[0]!;
    const q = drawn(width);
    expect(q.to - q.from).toBeGreaterThanOrEqual(99); // 94 px as drawn (600 13px), measured in a browser
  });
});
