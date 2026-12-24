import { describe, expect, it } from 'vitest';
import { ADVANCED_SHAPES, buildProject, type ProjectInput } from '@abstractify/core';
import { readFileSync } from 'node:fs';

const LIBS = { file: 'libraries.abs', text: readFileSync(new URL('../../core/test/fixtures/libraries.abs', import.meta.url), 'utf8') };
import { kindChoices, kindGroups, moduleName, pagePalettes, shapeChoices } from '../src/edits';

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

  it('offers the palettes in order, Basic first, with UML names for shared shapes', () => {
    const basic = shapeChoices(all, 'Basic').map((c) => c.name);
    const advanced = shapeChoices(all, 'Advanced').map((c) => c.name);
    expect(basic).toContain('rectangle');
    expect(basic).toContain('container');
    expect(basic).not.toContain('or');
    expect(advanced).toEqual([...ADVANCED_SHAPES]);
    const uml = shapeChoices(all, 'UML');
    expect(uml.find((c) => c.name === 'oval')!.label).toBe('Use case');
    expect(shapeChoices(all, 'Basic').find((c) => c.name === 'oval')!.label).toBe('Oval');
    // Every core shape is in some palette.
    const inPalettes = new Set(['Basic', 'Advanced', 'UML', 'Sequence'].flatMap((p) => shapeChoices(all, p).map((c) => c.name)));
    expect([...inPalettes].sort()).toEqual(shapeChoices(all).map((c) => c.name).sort());
  });

  it('offers the same sections everywhere, none for sequences, and UML first on a class page', () => {
    const names = (page: 'general' | 'class' | 'sequence') => pagePalettes(all, page).map((p) => p.name);
    expect(names('general')).toEqual(['Basic', 'Advanced', 'UML']);
    expect(names('class')).toEqual(['UML', 'Basic', 'Advanced']);
    expect(pagePalettes(all, 'sequence')).toEqual(pagePalettes(all, 'general'));
  });

  it('offers only shapes for a kind, each once, and the current kind when it is something else', () => {
    const shapesOnly = kindGroups(all, { name: 'rectangle', label: 'Rectangle' });
    expect(shapesOnly.map((g) => g.label)).toEqual(['Basic', 'Advanced', 'UML']);
    // A frame of a sequence can still be made another one.
    expect(kindGroups(all, { name: 'loop', label: 'Loop' }).find((g) => g.label === 'Sequence')!.kinds.map((k) => k.name)).toContain('alt');
    const names = shapesOnly.flatMap((g) => g.kinds.map((k) => k.name));
    expect(new Set(names).size).toBe(names.length);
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
