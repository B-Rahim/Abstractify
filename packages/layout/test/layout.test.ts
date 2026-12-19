import { describe, expect, it } from 'vitest';
import { buildProject } from '@abstractify/core';
import { loadProject } from '@abstractify/core/node';
import { buildViewGraph, layoutDiagram, viewIds, type View } from '../src/index.js';

const corpus = (name: string) => new URL(`../../../corpus/${name}/`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const diagramOf = (name: string) => loadProject(corpus(name)).diagrams[0]!;

function overlaps(a: View['nodes'][number], b: View['nodes'][number]): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

describe('views', () => {
  it('has one view per container plus the top level', () => {
    expect(viewIds(diagramOf('irrigation'))).toEqual(['', 'node', 'node.pwr', 'radio', 'backend']);
  });

  it('shows collapsed containers as blocks with inferred ports', () => {
    const g = buildViewGraph(diagramOf('irrigation'), '');
    const pwr = g.roots.find((r) => r.id === 'node')!.children.find((c) => c.id === 'node.pwr')!;
    expect(pwr.role).toBe('block');
    expect([...pwr.ports.values()]).toEqual([{ id: 'in:node.pwr.ldo', label: '3.3 V regulator', explicit: false, inner: 'node.pwr.ldo' }]);
    const radio = g.roots.find((r) => r.id === 'radio')!;
    expect(radio.role).toBe('block');
    expect([...radio.ports.keys()]).toEqual(['uart', 'rf']);
    // Connections inside a collapsed block are not drawn at this level.
    expect(g.edges.find((e) => e.id === 'node.pwr.panel->node.pwr.mppt')).toBeUndefined();
  });

  it('turns outside connections into stubs when drilling into a container', () => {
    const g = buildViewGraph(diagramOf('irrigation'), 'backend');
    const stubs = g.roots.filter((r) => r.role === 'stub').map((r) => [r.label, r.side]);
    expect(stubs).toEqual(
      expect.arrayContaining([
        ['LoRa link · RF', 'first'],
        ['Weather service', 'last'],
        ['Mobile app', 'first'],
      ]),
    );
  });

  it('shows a module instance with its ports on the frame', () => {
    const g = buildViewGraph(diagramOf('irrigation'), 'radio');
    expect(g.roots.map((r) => r.role)).toEqual(['frame']);
    expect(g.edges.map((e) => [e.source.id, e.sourcePort, e.target.id, e.targetPort])).toEqual([
      ['radio', 'uart', 'radio.tx', undefined],
      ['radio.tx', undefined, 'radio.ant', undefined],
      ['radio.ant', undefined, 'radio', 'rf'],
    ]);
  });
});

describe('layoutDiagram', () => {
  for (const name of ['irrigation', 'camera-pipeline']) {
    it(`lays out every view of ${name} without overlapping siblings`, async () => {
      const { views } = await layoutDiagram(diagramOf(name));
      for (const v of views) {
        expect(v.width).toBeGreaterThan(0);
        const byParent = new Map<string, View['nodes']>();
        for (const n of v.nodes) byParent.set(n.parent ?? '', [...(byParent.get(n.parent ?? '') ?? []), n]);
        for (const siblings of byParent.values()) {
          for (let i = 0; i < siblings.length; i++) for (let j = i + 1; j < siblings.length; j++) expect(overlaps(siblings[i]!, siblings[j]!), `${v.id}: ${siblings[i]!.id} / ${siblings[j]!.id}`).toBe(false);
        }
        for (const e of v.edges) expect(e.points.length, `${v.id}: ${e.id}`).toBeGreaterThanOrEqual(2);
      }
    });
  }

  it('places children inside their frame', async () => {
    const { views } = await layoutDiagram(diagramOf('camera-pipeline'));
    const root = views.find((v) => v.id === '')!;
    const byId = new Map(root.nodes.map((n) => [n.id, n]));
    for (const n of root.nodes) {
      if (!n.parent) continue;
      const p = byId.get(n.parent)!;
      expect(n.x >= p.x && n.y >= p.y && n.x + n.width <= p.x + p.width && n.y + n.height <= p.y + p.height, n.id).toBe(true);
    }
  });

  it('reuses the sidecar while the structure is unchanged', async () => {
    const d = diagramOf('irrigation');
    const first = await layoutDiagram(d);
    expect(first.relaidOut).toHaveLength(5);
    const second = await layoutDiagram(d, first.sidecar);
    expect(second.relaidOut).toEqual([]);
    expect(second.views).toEqual(first.views);
  });
});

describe('sidecar invalidation', () => {
  const project = (text: string) =>
    buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }], libraries: [], builtinLibraries: [] }).diagrams[0]!;

  it('relays out when a named connection changes direction', async () => {
    const first = await layoutDiagram(project('a = circle\nb = circle\nbus = a -> b\n'));
    const second = await layoutDiagram(project('a = circle\nb = circle\nbus = a <-> b\n'), first.sidecar);
    expect(second.relaidOut).toContain('');
  });

  it('relays out when a stub context changes', async () => {
    const src = (l: string) => `x = circle\nc = container "${l}" {\n  y = circle\n}\nx -> c.y\n`;
    const first = await layoutDiagram(project(src('Cloud')));
    const second = await layoutDiagram(project(src('Cloud backend platform')), first.sidecar);
    expect(second.relaidOut).toContain('c');
  });
});

describe('group colours', () => {
  it('colours containers and modules, the same for every instance, unless styled', async () => {
    const { buildBundle } = await import('../src/index.js');
    const p = buildProject({
      name: 't', root: 'main.abs', libraries: [], builtinLibraries: [],
      files: [
        { file: 'main.abs', text: 'a = M\nb = M\nc = container {\n  x = circle\n}\nd = container {\n  style { fill: "#ffffff" }\n  y = circle\n}\n' },
        { file: 'm.abs', text: 'module M {\n  port p\n}\n' },
      ],
    });
    const { bundle } = await buildBundle(p);
    const style = (path: string) => bundle.elements[`main.abs#${path}`]!.style;
    expect(style('a').stroke).toBeDefined();
    expect(style('a')).toEqual(style('b'));
    expect(style('c').stroke).not.toBe(style('a').stroke);
    expect(style('d')).toEqual({ fill: '#ffffff' });
    expect(style('c.x')).toEqual({});
  });
});
