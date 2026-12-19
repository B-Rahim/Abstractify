import { describe, expect, it } from 'vitest';
import { buildProject, type ProjectInput } from '@abstractify/core';
import { builtinLibraries } from '@abstractify/core/node';
import { kindChoices, shapeChoices } from '../src/edits';

describe('shapeChoices', () => {
  it('offers each core shape exactly once, and no domain kinds or modules', () => {
    const project = buildProject({ name: 't', root: 'main.abs', libraries: ['hardware', 'software'], files: [{ file: 'main.abs', text: 'a = rectangle\n' }], builtinLibraries: builtinLibraries() } as unknown as ProjectInput);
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
