import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { presentationSteps, stepKey } from '../../viewer/src/steps';
import { bundleProject } from '../src/commands';

const corpus = (name: string) => join(__dirname, '..', '..', '..', 'corpus', name);

describe('presenting the corpus', () => {
  for (const name of ['irrigation', 'camera-pipeline', 'uml-shop', 'uml-login']) {
    it(`${name}: every step is there to show, none twice, no shape of a shown level left out`, async () => {
      const { bundle } = await bundleProject(corpus(name), { write: false });
      for (const { file } of bundle.diagrams) {
        const steps = presentationSteps(bundle, file);
        // A file of modules only has an empty page: there is nothing to present.
        if (file.endsWith('modules.abs')) {
          expect(steps).toEqual([]);
          continue;
        }
        expect(steps.length).toBeGreaterThan(0);
        expect(new Set(steps.map(stepKey)).size).toBe(steps.length);
        for (const s of steps) {
          const view = bundle.views[`${file}#${s.view}`]!;
          expect(view).toBeDefined();
          if (s.node) expect(view.nodes.some((n) => n.id === s.node)).toBe(true);
          if (s.edge) expect(view.edges.some((e) => e.id === s.edge)).toBe(true);
        }
        for (const id of new Set(steps.map((s) => s.view))) {
          const view = bundle.views[`${file}#${id}`]!;
          const expected = [...new Set(view.nodes.filter((n) => n.role !== 'stub' && n.id !== id && !n.lifeline).map((n) => n.id))];
          expect(steps.filter((s) => s.view === id && s.node).map((s) => s.node).sort()).toEqual(expected.sort());
        }
      }
    });
  }

  it('uml-login starts in its sequence and tells it in the order it is written', async () => {
    const { bundle } = await bundleProject(corpus('uml-login'), { write: false });
    const file = bundle.diagrams[0]!.file;
    const steps = presentationSteps(bundle, file);
    expect(steps[0]).toEqual({ view: 'login' });
    const labels = steps.filter((s) => s.edge).map((s) => bundle.views[`${file}#login`]!.edges.find((e) => e.id === s.edge)!.label);
    expect(labels.slice(0, 5)).toEqual(['enter credentials', 'login(user, pw)', 'hash(pw)', 'findUser(user)', 'row']);
    expect(labels.at(-1)).toBe('show dashboard');
  });
});
