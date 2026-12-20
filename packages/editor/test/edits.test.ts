import { describe, expect, it } from 'vitest';
import { ADVANCED_SHAPES, buildProject, type ProjectInput } from '@abstractify/core';
import { readFileSync } from 'node:fs';

const LIBS = { file: 'libraries.abs', text: readFileSync(new URL('../../core/test/fixtures/libraries.abs', import.meta.url), 'utf8') };
import { kindChoices, kindGroups, moduleName, shapeChoices } from '../src/edits';

describe('shapeChoices', () => {
  it('offers each core shape exactly once, and no domain kinds or modules', () => {
    const project = buildProject({ name: 't', root: 'main.abs', libraries: ['hardware', 'software'], files: [{ file: 'main.abs', text: 'a = rectangle\n' }, LIBS] } as unknown as ProjectInput);
    const all = kindChoices(project);
    expect(all.some((c) => c.group === 'hardware')).toBe(true); // the picker still has them
    const shapes = shapeChoices(all);
    expect(shapes.every((c) => c.group === 'shape')).toBe(true);
    const names = shapes.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('rectangle');
    expect(names).toContain('container');
  });
});

describe('palettes and the Kind list', () => {
  const project = buildProject({ name: 't', root: 'main.abs', libraries: ['hardware', 'software'], files: [{ file: 'main.abs', text: 'a = rectangle\nb = arrow-right "Next"\nc = or\n' }, LIBS] } as unknown as ProjectInput);
  const all = kindChoices(project);

  it("splits the core shapes into draw.io's General and Advanced palettes", () => {
    const general = shapeChoices(all, 'general').map((c) => c.name);
    const advanced = shapeChoices(all, 'advanced').map((c) => c.name);
    expect(general).toContain('rectangle');
    expect(general).toContain('container');
    expect(general).not.toContain('or');
    expect(advanced).toEqual([...ADVANCED_SHAPES]);
    expect([...general, ...advanced].sort()).toEqual(shapeChoices(all).map((c) => c.name).sort());
  });

  it('offers only shapes for a kind, and the current kind when it is something else', () => {
    const shapesOnly = kindGroups(all, { name: 'rectangle', label: 'Rectangle' });
    expect(shapesOnly.map((g) => g.label)).toEqual(['General', 'Advanced']);
    const names = shapesOnly.flatMap((g) => g.kinds.map((k) => k.name));
    expect(names.some((n) => all.find((c) => c.name === n)?.group !== 'shape')).toBe(false);
    const mcu = kindGroups(all, { name: 'mcu', label: 'Microcontroller' });
    expect(mcu[0]).toEqual({ label: 'Current', kinds: [{ name: 'mcu', label: 'Microcontroller' }] });
  });

  it('the advanced shapes are core kinds the DSL accepts', () => {
    expect(project.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const els = project.diagrams[0]!.elements;
    expect(els.map((e) => [e.kind, e.shape, e.kindLabel])).toEqual([
      ['rectangle', 'rectangle', 'Rectangle'],
      ['arrow-right', 'arrow-right', 'Arrow right'],
      ['or', 'or', 'Or'],
    ]);
  });
});

describe('moduleName', () => {
  it('makes a PascalCase name from a label, numbered when taken', () => {
    expect(moduleName('Mobile app', new Set())).toBe('MobileApp');
    expect(moduleName('Mobile app', new Set(['MobileApp']))).toBe('MobileApp2');
    expect(moduleName('3D viewer', new Set())).toBe('M3DViewer');
    expect(moduleName('—', new Set())).toBe('Module');
  });
});
