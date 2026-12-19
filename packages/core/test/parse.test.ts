import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFile } from '../src/parse.js';

describe('parseFile', () => {
  it('parses the irrigation sample without syntax errors', () => {
    const text = readFileSync(new URL('../../../corpus/irrigation/system.abs', import.meta.url), 'utf8');
    const r = parseFile('system.abs', text);
    expect(r.diagnostics).toEqual([]);
    expect(r.ast.items.length).toBeGreaterThan(5);
  });

  it('lexes a->b without spaces as a connection', () => {
    const r = parseFile('t.abs', 'a = rectangle\nb = rectangle\na->b\nc-d = circle\na--b');
    expect(r.diagnostics).toEqual([]);
    expect(r.ast.items.map((i) => i.$type)).toEqual(['Element', 'Element', 'Connection', 'Element', 'Connection']);
  });

  it('accepts keywords as ids', () => {
    const r = parseFile('t.abs', 'port = rectangle "Port"\ntag = circle\nport -> tag');
    expect(r.diagnostics).toEqual([]);
  });

  it('unquotes labels and dedents triple-quoted text', () => {
    const r = parseFile('t.abs', 'a = rectangle "Say \\"hi\\"" {\n  description: """\n    line one\n      line two\n    """\n}');
    expect(r.diagnostics).toEqual([]);
    const el = r.ast.items[0] as any;
    expect(el.label).toBe('Say "hi"');
    expect(el.body.items[0].value.value).toBe('line one\n  line two');
  });

  it('reports a syntax error with a location', () => {
    const r = parseFile('t.abs', 'a = rectangle "A"\nb = = circle');
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]).toMatchObject({ code: 'syntax', span: { line: 2 } });
  });
});
