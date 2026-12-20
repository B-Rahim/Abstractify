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
