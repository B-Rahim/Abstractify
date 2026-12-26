import { buildProject } from '@abstractify/core';
import { expect, it } from 'vitest';
import { buildBundle } from '../src/index.js';

it('draws each module of a page once', async () => {
  const project = buildProject({ name: 'p', root: 'modules.abs', libraries: [], files: [{ file: 'modules.abs', text: 'module Radio "Radio" {\n  port in "in"\n  chip = rectangle "Chip"\n  in -> chip\n}\n' }] });
  expect(project.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const { bundle } = await buildBundle(project);
  expect(bundle.views['modules.abs#']!.nodes.map((n) => n.id)).toEqual(['Radio']);
});
