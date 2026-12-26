import { describe, expect, it } from 'vitest';
import type { ViewerBundle } from '../src/data';
import { levelsTo, pageGroups, pageHome, pageRows, shownPlace, tabTitle } from '../src/pages';

const page = (file: string, kind?: 'sequence' | 'class' | 'flowchart' | 'entity') => ({ file, title: file, ...(kind ? { page: kind } : {}) });
const shown = (pages: ReturnType<typeof page>[]) => pageGroups(pages).map((g) => `${g.label}: ${g.pages.map((d) => d.file).join(' ')}`);

describe('the page menus of an exported project', () => {
  it('sets the pages apart by kind, an overview before its details', () => {
    expect(shown([page('system.abs'), page('classes-camera.abs', 'class'), page('classes.abs', 'class'), page('deploy.abs'), page('photo.abs', 'sequence')])).toEqual([
      'Architecture: system.abs deploy.abs',
      'Flows: photo.abs',
      'Classes: classes.abs classes-camera.abs',
    ]);
  });

  it('has flowcharts among the flows', () => {
    expect(shown([page('system.abs'), page('pay.abs', 'sequence'), page('order.abs', 'flowchart')])).toEqual(['Architecture: system.abs', 'Flows: order.abs pay.abs']);
  });

  it('has the tables apart from the classes', () => {
    expect(shown([page('model.abs', 'class'), page('tables.abs', 'entity')])).toEqual(['Classes: model.abs', 'Entities: tables.abs']);
  });

  it('starts with the main page and its kind', () => {
    expect(shown([page('model.abs', 'class'), page('a.abs', 'class'), page('b.abs')])).toEqual(['Classes: model.abs a.abs', 'Architecture: b.abs']);
  });

  it('is one group when all pages are of one kind', () => {
    expect(pageGroups([page('b.abs'), page('a.abs')])).toHaveLength(1);
  });
});

describe('the rows of a page menu', () => {
  const titled = (file: string, title: string) => ({ file, title, page: 'class' as const });
  const [group] = pageGroups([titled('types.abs', 'Main types'), titled('classes.abs', 'Backend classes'), titled('classes-camera.abs', 'Classes: camera')]);

  it('puts details under their overview, without the menu\'s name', () => {
    expect(pageRows(group!).map((r) => [r.label, r.overview, r.detail])).toEqual([
      ['Main types', false, false],
      ['Backend classes', true, false],
      ['Camera', false, true],
    ]);
  });

  it('finds pages by any part of their title', () => {
    expect(pageRows(group!, ' CAM').map((r) => r.file)).toEqual(['classes-camera.abs']);
    expect(pageRows(group!, 'backend')).toMatchObject([{ overview: false }]);
    expect(pageRows(group!, 'zzz')).toEqual([]);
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

describe('the title of the browser tab', () => {
  const el = (label: string) => ({ label });
  const bundle = {
    project: 'Voice',
    diagrams: [{ file: 'a.abs', title: '1. Today' }, { file: 'b.abs', title: '2. Proposed' }, { file: 's.abs', title: 'Log in', page: 'sequence' }],
    views: { 'a.abs#': { nodes: [] }, 'b.abs#': { nodes: [] }, 'b.abs#engine': { nodes: [] }, 'b.abs#engine.mix': { nodes: [] }, 's.abs#': { nodes: [{ id: 'login' }] }, 's.abs#login': { nodes: [], sequence: {} } },
    elements: { 'b.abs#engine': el('Engine'), 'b.abs#engine.mix': el('Mix'), 's.abs#login': el('Login') },
  } as unknown as ViewerBundle;
  const title = (file: string, view = '') => tabTitle(levelsTo(bundle, shownPlace(bundle, { file, view })));

  it('names the page shown, as the export does for the first one', () => {
    expect(title('a.abs')).toBe('1. Today');
    expect(title('b.abs')).toBe('2. Proposed');
    expect(title('s.abs')).toBe('Log in');
  });

  it('and the level inside it, the nearest one first', () => {
    expect(title('b.abs', 'engine')).toBe('Engine - 2. Proposed');
    expect(title('b.abs', 'engine.mix')).toBe('Mix - Engine - 2. Proposed');
  });
});
