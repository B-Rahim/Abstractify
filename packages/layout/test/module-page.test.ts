import { buildProject } from '@abstractify/core';
import { expect, it } from 'vitest';
import { buildBundle } from '../src/index.js';

it('gives each module a view of its own, and keeps it off the top level', async () => {
  const project = buildProject({ name: 'p', root: 'modules.abs', libraries: [], files: [{ file: 'modules.abs', text: 'module Radio "Radio" {\n  port in "in"\n  chip = rectangle "Chip"\n  in -> chip\n}\n' }] });
  expect(project.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const { bundle } = await buildBundle(project);
  expect(bundle.views['modules.abs#']!.nodes).toEqual([]);
  expect(bundle.diagrams).toMatchObject([{ file: 'modules.abs', modulesOnly: true }]);
  expect(bundle.views['modules.abs#Radio']!.nodes.map((n) => n.id)).toEqual(['Radio', 'Radio.chip']);
});
