import { buildProject } from '@abstractify/core';
import { describe, expect, it } from 'vitest';
import { applyIdDeltas, buildBundle, emptySidecar, mergeLayouts, type Sidecar } from '../src/index.js';

const project = (text: string) => buildProject({ name: 'p', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] });
const present = { order: ['|b|', '|a|'], skip: ['|a|'], with: ['box|box.i|'] };

describe('the presentation setup in a layout file (ADR-0053)', () => {
  it('stays when the page is laid out again, and reaches the viewer', async () => {
    const first = await buildBundle(project('a = rectangle "A"\nb = rectangle "B"\n'));
    const sidecar: Sidecar = { ...first.sidecars['main.abs']!, present };
    const next = await buildBundle(project('a = rectangle "A"\nb = rectangle "B"\nc = rectangle "C"\n'), { 'main.abs': sidecar }, { redraw: true });
    expect(next.sidecars['main.abs']!.present).toEqual(present);
    expect(next.bundle.present).toEqual({ 'main.abs': present });
  });

  it('follows renames and drops what was deleted', () => {
    const sidecar: Sidecar = { ...emptySidecar(), present };
    expect(applyIdDeltas(sidecar, { a: 'first', box: 'group', 'box.i': 'group.i' }).present).toEqual({ order: ['|b|', '|first|'], skip: ['|first|'], with: ['group|group.i|'] });
    expect(applyIdDeltas(sidecar, { a: null }).present).toEqual({ order: ['|b|'], skip: [], with: ['box|box.i|'] });
  });

  it('takes the other side’s setup only when this side did not change it', () => {
    const none = emptySidecar();
    expect(mergeLayouts(none, none, { ...none, present }).present).toEqual(present);
    expect(mergeLayouts(none, { ...none, present: { skip: ['|b|'] } }, { ...none, present }).present).toEqual({ skip: ['|b|'] });
  });
});
