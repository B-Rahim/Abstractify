import { describe, expect, it } from 'vitest';
import type { ViewerBundle } from '../src/data';
import { pageGroups, pageHome, shownPlace } from '../src/pages';

const page = (file: string, kind?: 'sequence' | 'class') => ({ file, title: file, ...(kind ? { page: kind } : {}) });
const shown = (pages: ReturnType<typeof page>[]) => pageGroups(pages).map((g) => `${g.label}: ${g.pages.map((d) => d.file).join(' ')}`);

describe('the tabs of an exported project', () => {
  it('sets the pages apart by kind, an overview before its details', () => {
    expect(shown([page('system.abs'), page('classes-camera.abs', 'class'), page('classes.abs', 'class'), page('deploy.abs'), page('photo.abs', 'sequence')])).toEqual([
      'Architecture: system.abs deploy.abs',
      'Flows: photo.abs',
      'Classes: classes.abs classes-camera.abs',
    ]);
  });

  it('starts with the main page and its kind', () => {
    expect(shown([page('model.abs', 'class'), page('a.abs', 'class'), page('b.abs')])).toEqual(['Classes: model.abs a.abs', 'Architecture: b.abs']);
  });

  it('is one group when all pages are of one kind', () => {
    expect(pageGroups([page('b.abs'), page('a.abs')])).toHaveLength(1);
  });
});

describe('the view a page opens on', () => {
  /** A page with a sequence `flow`, and what stands beside it. */
  const bundle = (kind?: 'sequence', ...beside: string[]) =>
    ({
      diagrams: [page('main.abs', kind)],
      views: { 'main.abs#': { nodes: ['flow', ...beside].map((id) => ({ id })) }, 'main.abs#flow': { nodes: [], sequence: {} } },
    }) as unknown as ViewerBundle;

  it('is the sequence of a sequence page', () => {
    const b = bundle('sequence');
    expect(pageHome(b, 'main.abs')).toBe('flow');
    expect(shownPlace(b, { file: 'main.abs', view: '' })).toEqual({ file: 'main.abs', view: 'flow' });
    expect(shownPlace(b, { file: 'main.abs', view: '', selected: 'flow' })).toEqual({ file: 'main.abs', view: 'flow' });
    expect(shownPlace(b, { file: 'main.abs', view: '', selected: 'flow.a' })).toEqual({ file: 'main.abs', view: 'flow', selected: 'flow.a' });
  });

  it('is the top level of any other page, and of a sequence page with something beside the sequence', () => {
    expect(pageHome(bundle(), 'main.abs')).toBe('');
    expect(pageHome(bundle('sequence', 'x'), 'main.abs')).toBe('');
  });
});
