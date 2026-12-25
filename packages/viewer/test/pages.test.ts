import { describe, expect, it } from 'vitest';
import { pageGroups } from '../src/pages';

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
