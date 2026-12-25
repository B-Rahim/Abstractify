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

  it('warns about a name that does not exist, on an element and on a kind', () => {
    const p = build('a = rectangle "A" { icon: "postgres" }\n');
    expect(p.diagnostics).toMatchObject([{ severity: 'warning', code: 'unknown-icon', span: { file: 'main.abs', line: 1 } }]);
    expect(p.diagnostics[0]!.message).toContain('Did you mean `postgresql`?');
    const lib = LIB.replace('"database" }', '"nope-nope" }');
    const q = buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text: 'a = db\nb = db\n' }, { file: 'lib.abs', text: lib }], libraries: ['net'] });
    expect(q.diagnostics).toMatchObject([{ code: 'unknown-icon', span: { file: 'lib.abs', line: 2 } }]);
  });

  it('warns about a missing picture where the files are known', () => {
    const input = { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: 'a = icon "A" { icon: "images/a.png" }\nb = icon "B" { icon: "images/b.png" }\n' }] };
    expect(buildProject(input).diagnostics).toEqual([]);
    expect(buildProject({ ...input, hasPicture: (p) => p === 'images/a.png' }).diagnostics).toMatchObject([{ severity: 'warning', code: 'missing-picture', span: { line: 2 } }]);
  });

  it('a person is the user icon, unless it has another', () => {
    const lib = LIB.replace('}\n}', '}\n  kind staff "Staff" { shape: person }\n}');
    const p = buildProject({ name: 't', root: 'main.abs', files: [{ file: 'main.abs', text: 'a = person "Guest"\nb = person "Clerk" { icon: "man" }\nc = staff "Cook"\n' }, { file: 'lib.abs', text: lib }], libraries: ['net'] });
    expect(p.diagnostics).toEqual([]);
    expect(p.diagrams[0]!.elements.map((e) => [e.kind, e.shape, e.icon])).toEqual([['person', 'icon', 'user'], ['person', 'icon', 'man'], ['staff', 'icon', 'user']]);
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
