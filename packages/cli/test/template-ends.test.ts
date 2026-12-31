import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildProject } from '@abstractify/core';
import { buildBundle, type Sidecar } from '@abstractify/layout';
import { pageText, templateLayout } from '../../editor/src/page-kinds.js';
import { createProject } from '../src/projects.js';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const edges = (s: Sidecar) => Object.values(s.views).flatMap((v) => v.view.edges);

describe('a template page', () => {
  it.each(['general', 'flowchart', 'class', 'entity'] as const)('%s starts with both ends of every line locked', async (kind) => {
    const found = edges(await templateLayout(pageText(kind, 'T', true)));
    expect(found.length).toBeGreaterThan(0);
    for (const e of found) expect([e.id, !!e.sourceAnchor, !!e.targetAnchor]).toEqual([e.id, true, true]);
  });

  it('keeps its drawing under another file name, which the drawing then names', async () => {
    const text = pageText('general', 'T', true);
    const project = buildProject({ name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: 'title: "Main"\n' }, { file: 'page.abs', text }] });
    const { sidecars } = await buildBundle(project, { 'page.abs': await templateLayout(text) });
    const view = sidecars['page.abs']!.views['']!.view;
    expect(view.diagram).toBe('page.abs');
    expect(view.edges.every((e) => e.sourceAnchor && e.targetAnchor)).toBe(true);
  });

  it('is written with that drawing when it starts a project', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'abs-template-'));
    dirs.push(dir);
    const text = pageText('general', 'T', true);
    const layout = await templateLayout(text);
    expect(createProject('T', join(dir, 'p'), text, layout).ok).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'p', 'main.layout.json'), 'utf8'))).toEqual(layout);
  });
});
