import { describe, expect, it } from 'vitest';
import { applyEdits, buildProject, findElement, formatDiagnostic } from '../src/index.js';

// Icons (D2's `icon`, draw.io's clipart): an `icon` attribute on any element, and the Icon shape.
const LIB = 'library net "Net" {\n  kind db "Database" { shape: cylinder, icon: "database" }\n}\n';
const build = (text: string) =>
  buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text }, { file: 'lib.abs', text: LIB }], libraries: ['net'] });

describe('icons', () => {
  it('reads `icon` on an element, and an Icon is its own shape', () => {
    const p = build('aws = icon "AWS" { icon: "aws" }\nbox = rectangle "Box" { icon: "server" }\n');
    expect(p.diagnostics.map(formatDiagnostic)).toEqual([]);
    const d = p.diagrams[0]!;
    expect(findElement(d.elements, 'aws')).toMatchObject({ shape: 'icon', icon: 'aws' });
    expect(findElement(d.elements, 'box')).toMatchObject({ shape: 'rectangle', icon: 'server' });
  });

  it('takes the kind\'s icon, which the element may replace', () => {
    const d = build('a = db "Orders"\nb = db "Users" { icon: "users" }\n').diagrams[0]!;
    expect(findElement(d.elements, 'a')?.icon).toBe('database');
    expect(findElement(d.elements, 'b')?.icon).toBe('users');
  });

  it('needs a quoted name', () => {
    const p = build('a = icon "A" { icon: 3 }\n');
    expect(p.diagnostics.map(formatDiagnostic).join()).toContain('`icon` needs a quoted string');
  });

  it('is added with its element in one edit, as a palette drop does', () => {
    const r = applyEdits({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text: '' }] }, 'main.abs', [
      { op: 'addElement', parent: '', id: 'database', kind: 'icon', label: 'Database' },
      { op: 'setAttribute', path: 'database', key: 'icon', value: 'database' },
    ]);
    if (!r.ok) throw new Error(r.error);
    expect(r.text).toContain('database = icon "Database" { icon: "database" }');
  });
});
