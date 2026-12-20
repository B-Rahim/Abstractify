import { describe, expect, it } from 'vitest';
import { applyEdit, applyEdits, type EditOp } from '../src/index.js';

// Editing class rows and relations from the canvas (ADR-0026).
const TEXT = 'a = class "A" { fields: ["-id: int"] }\nb = class "B"\na -> b\n';
const project = (text = TEXT) => ({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }] });
const run = (...ops: EditOp[]) => {
  const r = applyEdits(project(), 'main.abs', ops);
  if (!r.ok) throw new Error(r.error);
  return r.text;
};

describe('class edits', () => {
  it('replaces, adds and clears the rows of a class', () => {
    expect(run({ op: 'setAttribute', path: 'a', key: 'fields', value: ['-id: int', '-name: string'] })).toContain('fields: ["-id: int", "-name: string"]');
    expect(run({ op: 'setAttribute', path: 'b', key: 'methods', value: ['+go(): bool'] })).toContain('methods: ["+go(): bool"]');
    expect(run({ op: 'setAttribute', path: 'a', key: 'fields' })).not.toContain('fields');
    expect(run({ op: 'setAttribute', path: 'a', key: 'stereotype', value: 'abstract' })).toContain('stereotype: "abstract"');
  });

  it('writes a relation bare, and end labels quoted', () => {
    const t = run({ op: 'setConnectionAttribute', id: 'a->b', key: 'relation', value: 'composition' }, { op: 'setConnectionAttribute', id: 'a->b', key: 'to-label', value: '0..*' });
    expect(t).toMatch(/a -> b \{ relation: composition,? to-label: "0\.\.\*" \}/);
  });

  it('connects with a relation in one edit', () => {
    const t = run({ op: 'connect', from: { path: 'b' }, to: { path: 'a' }, relation: 'inheritance' });
    expect(t).toContain('b -> a { relation: inheritance }');
    const bad = applyEdit(project(), 'main.abs', { op: 'connect', from: { path: 'b' }, to: { path: 'a' }, relation: 'inherit' });
    expect(bad.ok).toBe(false);
  });
});
