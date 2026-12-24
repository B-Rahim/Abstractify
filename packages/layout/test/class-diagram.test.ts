import { describe, expect, it } from 'vitest';
import { buildProject, formatDiagnostic, lineLook, parseMember } from '@abstractify/core';
import { loadProject } from '@abstractify/core/node';
import { buildBundle, layoutDiagram } from '../src/index.js';

// Class members, relations and end labels (ADR-0026).
const corpus = (name: string) => new URL(`../../../corpus/${name}/`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const build = (text: string) => buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }] });

describe('class members', () => {
  it('reads a member string as UML writes it', () => {
    expect(parseMember('-id: int')).toMatchObject({ visibility: '-', name: 'id', type: 'int', method: false });
    expect(parseMember('{abstract} +pay(amount: Money): bool')).toMatchObject({ visibility: '+', name: 'pay(amount: Money)', type: 'bool', method: true, abstract: true });
    expect(parseMember('{static} #count')).toMatchObject({ visibility: '#', name: 'count', static: true });
    expect(parseMember('+addLine(p: Product, qty: int)')).toMatchObject({ name: 'addLine(p: Product, qty: int)', method: true });
    expect(parseMember('anything goes').name).toBe('anything goes');
  });

  it('builds fields, methods and stereotype on class shapes only', () => {
    const p = build('a = class { fields: ["-id: int"], methods: ["+go()"], stereotype: "abstract" }\nb = rectangle { fields: ["x"] }');
    const a = p.diagrams[0]!.elements[0]!;
    expect(a.fields).toEqual(['-id: int']);
    expect(a.methods).toEqual(['+go()']);
    expect(a.stereotype).toBe('abstract');
    expect(p.diagnostics.map(formatDiagnostic)).toEqual([expect.stringContaining('`fields` is drawn only on a class box, and `b` is a rectangle')]);
  });

  it('sizes a class box to its rows', async () => {
    const small = build('a = class "A" { fields: ["-id: int"] }');
    const big = build('a = class "A" { fields: ["-id: int", "-b: int", "-c: int"], methods: ["+aVeryLongMethodName(first: Something, second: SomethingElse): Result"] }');
    const [s] = (await layoutDiagram(small.diagrams[0]!)).views[0]!.nodes;
    const [b] = (await layoutDiagram(big.diagrams[0]!)).views[0]!.nodes;
    expect(b!.height).toBeGreaterThan(s!.height);
    expect(b!.width).toBeGreaterThan(s!.width);
  });

  it('grows a class box with its font size, also one from a tag', async () => {
    const at = async (text: string) => {
      const { bundle } = await buildBundle(build(text));
      const node = Object.values(bundle.views)[0]!.nodes[0]!;
      return { height: node.height, box: bundle.elements['main.abs#a']!.classBox! };
    };
    const plain = await at('a = class "A" { fields: ["-id: int"], methods: ["+go()"] }');
    const large = await at('a = class "A" { fields: ["-id: int"], methods: ["+go()"], style { font-size: 26 } }');
    const tagged = await at('a = class "A" { tags: [big], fields: ["-id: int"], methods: ["+go()"] }\nstyles { tag big { font-size: 26 } }');
    expect(plain.box.row).toBe(18);
    expect(large.box.row).toBe(36);
    expect(large.height).toBeGreaterThan(plain.height);
    expect(large.box.methodsTop + large.box.row).toBeLessThanOrEqual(large.height);
    expect(tagged).toEqual(large);
  });

  it('grows a class that is already placed when its font does, in a module too', async () => {
    const text = (style: string) => `module m {\n  k = class "K" { fields: ["-id: int"]${style} }\n}\na = class "A" { fields: ["-id: int"]${style} }\nb = m`;
    const first = await buildBundle(build(text('')));
    const after = await buildBundle(build(text(', style { font-size: 26 }')), first.sidecars);
    const sizes = (b: typeof first) => Object.values(b.bundle.views).flatMap((v) => v.nodes.filter((n) => /(^|\.)[ak]$/.test(n.id)).map((n) => n.height));
    expect(sizes(first).length).toBeGreaterThan(1);
    sizes(first).forEach((h, i) => expect(sizes(after)[i]).toBeGreaterThan(h));
  });
});

describe('relations', () => {
  it('reads relation and end labels, and refuses a misspelt relation', () => {
    const p = build('a = class\nb = class\na -> b { relation: composition, from-label: "1", to-label: "0..*" }\na -> b { relation: inherit }');
    expect(p.diagrams[0]!.connections[0]).toMatchObject({ relation: 'composition', fromLabel: '1', toLabel: '0..*' });
    expect(p.diagnostics.map(formatDiagnostic)).toEqual([expect.stringContaining('unknown relation `inherit`. Did you mean `inheritance`?')]);
  });

  it('gives each relation its heads and line', () => {
    expect(lineLook('forward', 'inheritance')).toEqual({ source: 'none', target: 'triangle', dashed: false });
    expect(lineLook('forward', 'realization')).toEqual({ source: 'none', target: 'triangle', dashed: true });
    expect(lineLook('forward', 'composition')).toEqual({ source: 'filled-diamond', target: 'none', dashed: false });
    expect(lineLook('forward', 'aggregation')).toEqual({ source: 'diamond', target: 'none', dashed: false });
    expect(lineLook('forward', 'dependency')).toEqual({ source: 'none', target: 'open', dashed: true });
    expect(lineLook('none', 'association')).toEqual({ source: 'none', target: 'none', dashed: false });
    // No relation: today's closed arrow, by direction.
    expect(lineLook('both', undefined)).toEqual({ source: 'arrow', target: 'arrow', dashed: false });
    // Heads set by hand win.
    expect(lineLook('forward', 'inheritance', { 'target-arrowhead': 'diamond' }).target).toBe('diamond');
  });

  it('keeps `type` as a free protocol name next to a relation', () => {
    const p = build('a = class\nb = class\na -> b { type: "REST", relation: dependency }');
    expect(p.diagnostics).toEqual([]);
    expect(p.diagrams[0]!.connections[0]).toMatchObject({ type: 'REST', relation: 'dependency' });
  });
});

describe('the shop sample', () => {
  it('builds clean and puts parents above their children', async () => {
    const project = loadProject(corpus('uml-shop'));
    expect(project.diagnostics.map(formatDiagnostic)).toEqual([]);
    const view = (await layoutDiagram(project.diagrams[0]!)).views[0]!;
    const node = (id: string) => view.nodes.find((n) => n.id === id)!;
    expect(node('payment').y + node('payment').height).toBeLessThanOrEqual(node('card').y);
    expect(node('payable').y + node('payable').height).toBeLessThanOrEqual(node('payment').y);
    // The reversed lines still run from child to parent.
    const up = view.edges.find((e) => e.source === 'card' && e.target === 'payment')!;
    expect(up.points[0]!.y).toBeGreaterThan(up.points[up.points.length - 1]!.y);
  });

  it('hands the viewer the rows and the line looks', async () => {
    const { bundle } = await buildBundle(loadProject(corpus('uml-shop')));
    const payment = bundle.elements['shop.abs#payment']!;
    expect(payment.classBox?.stereotype).toBe('abstract');
    expect(payment.classBox?.methods[0]).toMatchObject({ name: 'pay()', abstract: true });
    expect(bundle.elements['shop.abs#payable']!.classBox?.stereotype).toBe('interface');
    const owns = Object.values(bundle.connections).find((c) => c.relation === 'composition')!;
    expect(owns.look.source).toBe('filled-diamond');
    expect(owns.toLabel).toBe('1..*');
  });
});
