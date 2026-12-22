import { buildProject } from '@abstractify/core';
import { buildBundle } from '@abstractify/layout';
import { describe, expect, it } from 'vitest';
import { levelsTo, openedFrom, type Level } from '../src/levels';

const PAGE = `hexagon = Hexagon "Hexa"
other = Document "Other"
box = container "Box" {
  inner = container "Inner" {
    collapsed: true
    a = rectangle "A"
  }
}

module Hexagon "Hexagon" {
  document = Document "Doc"
  oval = oval "Oval"
}

module Document "Document" {
  part = container "Part" {
    collapsed: true
    b = rectangle "B"
  }
}
`;
const home = () => '';

async function bundleOf(files: Record<string, string>) {
  const project = buildProject({ name: 't', root: 'main.abs', libraries: [], files: Object.entries(files).map(([file, text]) => ({ file, text })) } as never);
  return (await buildBundle(project)).bundle;
}
const views = (l: Level[] | undefined) => l?.map((x) => x.view);
const top: Level[] = [{ file: 'main.abs', view: '' }];

describe('the levels down to the open one', () => {
  it('keeps the module gone through on the way to a module inside it', async () => {
    const b = await bundleOf({ 'main.abs': PAGE });
    const second = openedFrom(b, top, 'hexagon')!;
    expect(views(second)).toEqual(['', 'Hexagon']);
    const third = openedFrom(b, second, 'Hexagon.document')!;
    expect(third.map((l) => [l.view, l.from])).toEqual([['', undefined], ['Hexagon', 'hexagon'], ['Document', 'Hexagon.document']]);
    expect(views(openedFrom(b, third, 'Document.part'))).toEqual(['', 'Hexagon', 'Document', 'Document.part']);
    // The same module by its other block: no Hexagon.
    expect(views(openedFrom(b, top, 'other'))).toEqual(['', 'Document']);
    // Going back up keeps the way, and so does the place itself.
    expect(levelsTo(b, home, { file: 'main.abs', view: 'Hexagon' }, third)).toEqual(second);
    expect(levelsTo(b, home, { file: 'main.abs', view: 'Document' }, third)).toEqual(third);
  });

  it('opens a part of a block expanded in place through the levels around it', async () => {
    const b = await bundleOf({ 'main.abs': PAGE });
    expect(views(openedFrom(b, top, 'hexagon.document'))).toEqual(['', 'Hexagon', 'Document']);
    expect(views(openedFrom(b, top, 'box.inner'))).toEqual(['', 'box', 'box.inner']);
    expect(openedFrom(b, [...top, { file: 'main.abs', view: 'box', from: 'box' }], 'hexagon')).toBeUndefined();
  });

  it('goes through a place that uses the module when it is opened directly', async () => {
    const b = await bundleOf({ 'main.abs': PAGE.replace('other = Document "Other"\n', '') });
    expect(views(levelsTo(b, home, { file: 'main.abs', view: 'Document' }, undefined))).toEqual(['', 'Hexagon', 'Document']);
    expect(views(levelsTo(b, home, { file: 'main.abs', view: 'Document.part' }, undefined))).toEqual(['', 'Hexagon', 'Document', 'Document.part']);
    // A route whose block is gone does not count.
    const stale: Level[] = [...top, { file: 'main.abs', view: 'Document', from: 'other' }];
    expect(views(levelsTo(b, home, { file: 'main.abs', view: 'Document' }, stale))).toEqual(['', 'Hexagon', 'Document']);
  });

  it('crosses files: a module page opened from its own top level or from the page that uses it', async () => {
    const b = await bundleOf({ 'main.abs': 'radio = Radio "Link"\n', 'modules.abs': 'module Radio "Radio" {\n  tx = rectangle "TX"\n}\n' });
    expect(openedFrom(b, top, 'radio')).toEqual([...top, { file: 'modules.abs', view: 'Radio', from: 'radio' }]);
    expect(levelsTo(b, home, { file: 'modules.abs', view: 'Radio' }, undefined)[0]).toEqual({ file: 'modules.abs', view: '' });
  });

  it('ends on modules nothing uses', async () => {
    const b = await bundleOf({ 'main.abs': 'x = rectangle "X"\n\nmodule Lone "Lone" {\n  y = rectangle "Y"\n}\n' });
    expect(views(levelsTo(b, home, { file: 'main.abs', view: 'Lone' }, undefined))).toEqual(['', 'Lone']);
  });
});
