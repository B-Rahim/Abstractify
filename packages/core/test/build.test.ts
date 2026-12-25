import { describe, expect, it } from 'vitest';
import { buildProject, findElement, formatDiagnostic, type Project } from '../src/index.js';
import { readFileSync } from 'node:fs';
import { loadProject } from '../src/node.js';

// Nothing is built in (ADR-0008): the library mechanism is tested with libraries a project writes.
const LIBS = { file: 'libraries.abs', text: readFileSync(new URL('./fixtures/libraries.abs', import.meta.url), 'utf8') };

const corpus = (name: string) => new URL(`../../../corpus/${name}/`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function build(text: string, extra: Record<string, string> = {}): Project {
  return buildProject({
    name: 't',
    root: 'main.abs',
    files: [{ file: 'main.abs', text }, LIBS, ...Object.entries(extra).map(([file, t]) => ({ file, text: t }))],
    libraries: ['software', 'hardware'],
  });
}

function errors(p: Project): string[] {
  return p.diagnostics.map(formatDiagnostic);
}

describe('corpus', () => {
  for (const name of ['irrigation', 'camera-pipeline']) {
    it(`${name} builds without diagnostics`, () => {
      const p = loadProject(corpus(name));
      expect(errors(p)).toEqual([]);
      // The diagram, and the file of modules (its modules are its pages).
      expect(p.diagrams.map((d) => d.file).sort()).toEqual([p.root, 'modules.abs'].sort());
    });
  }

  it('instantiates modules with ports and resolves port endpoints', () => {
    const p = loadProject(corpus('irrigation'));
    const d = p.diagrams.find((x) => x.file === p.root)!;
    const radio = findElement(d.elements, 'radio')!;
    expect(radio.instanceOf).toBe('RadioLink');
    expect(radio.collapsed).toBe(true);
    expect(radio.ports.map((x) => x.id)).toEqual(['uart', 'rf']);
    expect(radio.children.map((c) => c.path)).toEqual(['radio.tx', 'radio.ant']);
    expect(d.connections).toContainEqual(expect.objectContaining({ from: { path: 'node.mcu' }, to: { path: 'radio', port: 'uart' }, direction: 'both' }));
    expect(d.connections).toContainEqual(expect.objectContaining({ from: { path: 'radio', port: 'uart' }, to: { path: 'radio.tx' }, owner: 'radio' }));
  });

  it('applies tag styles, labels and attributes', () => {
    const p = loadProject(corpus('irrigation'));
    const d = p.diagrams.find((x) => x.file === p.root)!;
    const db = findElement(d.elements, 'backend.db')!;
    expect(db).toMatchObject({ kind: 'cylinder', shape: 'cylinder', label: 'Telemetry DB', tech: 'TimescaleDB', tags: ['store', 'critical'] });
    expect(findElement(d.elements, 'node.pwr')!.collapsed).toBe(true);
    expect(findElement(d.elements, 'node')!.collapsed).toBe(false);
    expect(d.tagStyles).toMatchObject({ critical: { 'stroke-width': 3 }, store: { fill: '#dff5f2', stroke: '#0f9488' } });
  });

  it("applies a project library's kinds", () => {
    const db = findElement(build('db = datastore "Telemetry DB"').diagrams[0]!.elements, 'db')!;
    expect(db).toMatchObject({ kind: 'datastore', kindLabel: 'Data store', shape: 'cylinder' });
  });
});

describe('check errors', () => {
  it('suggests the closest kind for a typo', () => {
    expect(errors(build('a = sensr "Soil"'))).toEqual([
      expect.stringMatching(/^main\.abs:1:5: error\[unknown-kind\]: unknown kind `sensr`\. Did you mean `sensor`\?/),
    ]);
  });

  it('rejects undeclared references instead of creating boxes', () => {
    const p = build('api = service\ndb = datastore\napi -> dbb');
    expect(p.diagnostics).toHaveLength(1);
    expect(p.diagnostics[0]).toMatchObject({ code: 'unknown-reference', span: { line: 3 } });
    expect(p.diagnostics[0]!.message).toContain('Did you mean `db`?');
  });

  it('resolves names from enclosing containers', () => {
    const p = build('a = container {\n  b = rectangle\n  c = container {\n    d = rectangle\n    d -> b\n  }\n}\ne = rectangle\na.c.d -> e');
    expect(errors(p)).toEqual([]);
    expect(p.diagrams[0]!.connections.map((c) => `${c.from.path}->${c.to.path}`)).toEqual(['a.c.d->a.b', 'a.c.d->e']);
  });

  it('names the children when a nested path is wrong', () => {
    const p = build('a = container {\n  b = rectangle\n}\nx = rectangle\nx -> a.c');
    expect(p.diagnostics[0]).toMatchObject({ code: 'unknown-reference', help: 'It contains: b.' });
  });

  it('reports duplicate ids', () => {
    expect(build('a = rectangle\na = circle').diagnostics[0]).toMatchObject({ code: 'duplicate-id', span: { line: 2 } });
  });

  it('allows the same id in different containers', () => {
    expect(errors(build('a = container { x = rectangle }\nb = container { x = rectangle }'))).toEqual([]);
  });

  it('points custom keys to metadata', () => {
    const d = build('a = rectangle { owner: "me" }').diagnostics[0]!;
    expect(d.code).toBe('unknown-attribute');
    expect(d.help).toContain('metadata { owner: ... }');
  });

  it('suggests style keys', () => {
    expect(build('a = rectangle { style { fil: "#fff" } }').diagnostics[0]!.message).toContain('Did you mean `fill`?');
  });

  it('forces connections into a module through its ports', () => {
    const mod = 'module M { port p\n  inner = rectangle\n  p -> inner }';
    const p = build('m = M\nx = rectangle\nx -> m.inner', { 'mod.abs': mod });
    expect(p.diagnostics[0]).toMatchObject({ code: 'module-internal', help: 'Ports of M: `p`.' });
    expect(errors(build('m = M\nx = rectangle\nx -> m.p', { 'mod.abs': mod }))).toEqual([]);
  });

  it('reports unknown ports with a suggestion', () => {
    const p = build('m = M\nx = rectangle\nx -> m.inp', { 'mod.abs': 'module M { port input }' });
    expect(p.diagnostics[0]).toMatchObject({ code: 'unknown-port' });
    expect(p.diagnostics[0]!.message).toContain('Did you mean `input`?');
  });

  it('does not let a module see names outside it', () => {
    const p = build('outside = rectangle\nm = M', { 'mod.abs': 'module M { a = rectangle\n  a -> outside }' });
    expect(p.diagnostics[0]).toMatchObject({ code: 'unknown-reference' });
    expect(p.diagnostics[0]!.span.file).toBe('mod.abs');
  });

  it('detects modules that contain themselves', () => {
    expect(build('m = A', { 'mod.abs': 'module A { b = B }\nmodule B { a = A }' }).diagnostics.map((d) => d.code)).toContain('module-cycle');
  });

  it('rejects ports outside modules', () => {
    expect(build('a = container { port p }').diagnostics[0]!.code).toBe('port-outside-module');
  });

  it('checks attribute value types', () => {
    const codes = build('a = rectangle { collapsed: yes, tech: 5 }').diagnostics.map((d) => d.code);
    expect(codes).toEqual(['invalid-value', 'invalid-value']);
  });

  it('normalizes <- and expands chains', () => {
    const p = build('a = rectangle\nb = rectangle\nc = rectangle\na <- b -- c');
    expect(p.diagrams[0]!.connections.map((c) => [c.from.path, c.to.path, c.direction])).toEqual([
      ['b', 'a', 'forward'],
      ['b', 'c', 'none'],
    ]);
  });

  it('reports unknown libraries in the config', () => {
    const p = buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text: '' }, LIBS], libraries: ['hardwar'] });
    expect(p.diagnostics[0]!.message).toContain('Did you mean `hardware`?');
  });

  it('formats diagnostics with a help line', () => {
    const out = errors(build('a = rectangle { owner: "me" }'))[0]!;
    expect(out.split('\n')).toHaveLength(2);
    expect(out.split('\n')[1]).toMatch(/^  help: /);
  });
});

describe('deferred M1 findings', () => {
  it('type-checks connection attributes like element attributes', () => {
    const e = errors(build('a = rectangle\nb = rectangle\na -> b { type: 3, description: true, link: 4, colour: "r" }\n'));
    expect(e).toEqual([
      expect.stringContaining('`type` needs a quoted string'),
      expect.stringContaining('`description` needs a quoted string'),
      expect.stringContaining('`link` needs a quoted string'),
      expect.stringContaining('unknown connection attribute `colour`'),
    ]);
  });

  it('accepts `root: ./x.abs` and backslashes', () => {
    for (const root of ['./main.abs', '.\\main.abs']) {
      const p = buildProject({ name: 'p', root, files: [{ file: 'main.abs', text: 'a = rectangle\n' }], libraries: [] });
      expect(p.diagnostics).toEqual([]);
      expect(p.root).toBe('main.abs');
    }
  });
});

describe('review regressions', () => {
  it('rejects Object.prototype names as kinds', () => {
    expect(errors(build('a = constructor "A"\n')).join('\n')).toContain('error[unknown-kind]');
  });

  it('checks modules that are never placed', () => {
    const p = build('a = circle\n', { 'm.abs': 'module M {\n  x = sensr\n  x -> nothing\n}\n' });
    const out = errors(p).join('\n');
    expect(out).toContain('error[unknown-kind]');
    expect(out).toContain('error[unknown-reference]');
  });
});

describe('shape palettes', async () => {
  const { SHAPE_CATEGORIES, CORE_SHAPES } = await import('../src/index.js');
  it('offer only core shapes, each palette without repeats', () => {
    for (const c of SHAPE_CATEGORIES) {
      const kinds = c.items.map((i) => i.kind);
      expect(kinds.filter((k) => !(k in CORE_SHAPES))).toEqual([]);
      // Each once: a kind comes again only with a stereotype of its own (UML's data class).
      expect(new Set(c.items.map((i) => `${i.kind} ${i.stereotype ?? ''}`)).size).toBe(kinds.length);
    }
  });
});
