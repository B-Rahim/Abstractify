import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProject } from '@abstractify/core';
import { loadProject } from '@abstractify/core/node';
import { addExpansions, buildBundle, expansionOf, layoutDiagram, toggleExpanded, type Expansion, type Sidecar, type View, type ViewerBundle } from '../src/index.js';

/** Expanding in place in the exported viewer (ADR-0011): what the page is given is enough, whatever order things are opened in. */
const ROOT = join(import.meta.dirname, '../../..');

async function exported(project: ReturnType<typeof buildProject>, sidecars: Record<string, Sidecar> = {}): Promise<ViewerBundle> {
  const { bundle, sidecars: out } = await buildBundle(project, sidecars);
  await addExpansions(project, bundle, out);
  // As the page reads it.
  return JSON.parse(JSON.stringify(bundle)) as ViewerBundle;
}

const NESTED = `core = container "Core" {
  collapsed: true
  api = rectangle "API"
  store = container "Store" {
    collapsed: true
    db = cylinder "DB"
    cache = rectangle "Cache"
    db -> cache
  }
  api -> store.db "reads"
}
web = rectangle "Web"
mail = rectangle "Mail"
other = container "Other" {
  collapsed: true
  x = rectangle "X"
}
web -> core.api
core.store.cache -> mail
mail -> other.x
`;
const nested = () => exported(buildProject({ name: 'p', root: 'a.abs', files: [{ file: 'a.abs', text: NESTED }], libraries: [] }));

const boxes = (v: View) => Object.fromEntries(v.nodes.map((n) => [n.id, [n.x, n.y, n.width, n.height].map(Math.round)]));
const sound = (v: View, ctx: string) => {
  const by = new Map(v.nodes.map((n) => [n.id, n]));
  for (const a of v.nodes) {
    for (const b of v.nodes) {
      if (a.id >= b.id || a.parent !== b.parent) continue;
      expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `${ctx}: ${a.id} overlaps ${b.id}`).toBe(false);
    }
    const p = a.parent ? by.get(a.parent) : undefined;
    if (p) expect(a.x >= p.x && a.y >= p.y && a.x + a.width <= p.x + p.width && a.y + a.height <= p.y + p.height, `${ctx}: ${a.id} inside ${p.id}`).toBe(true);
  }
  // Every line starts and ends at its boxes, and on its ports.
  const touches = (id: string, port: string | undefined, p: { x: number; y: number }) => {
    const n = port ? by.get(id)?.ports.find((q) => q.id === port) : by.get(id);
    const by1 = port ? 1 : 14;
    return !!n && p.x >= n.x - by1 && p.x <= n.x + n.width + by1 && p.y >= n.y - by1 && p.y <= n.y + n.height + by1;
  };
  for (const e of v.edges) expect(touches(e.source, e.sourcePort, e.points[0]!) && touches(e.target, e.targetPort, e.points.at(-1)!), `${ctx}: ${e.id} is attached`).toBe(true);
};
const closable = (x: Expansion) => x.entry.view.nodes.filter((n) => n.role === 'block' && x.entry.folds?.[n.id]?.open).map((n) => n.id);

describe('expanding in the viewer', () => {
  it('opens in place with its lines to the parts, a nested one inside it, and closes back to the same drawing', async () => {
    const b = await nested();
    const start = expansionOf(b, 'a.abs', '')!;
    const was = boxes(start.entry.view);
    const one = await toggleExpanded(b, 'a.abs', start, 'core');
    expect(one.entry.view.nodes.find((n) => n.id === 'core')!.role).toBe('frame');
    expect(one.entry.view.nodes.find((n) => n.id === 'core.store')!.role).toBe('block');
    expect(boxes(one.entry.view).core!.slice(0, 2)).toEqual(was.core!.slice(0, 2));
    expect(one.entry.view.edges.some((e) => e.source === 'web' && e.target === 'core.api')).toBe(true);
    const two = await toggleExpanded(b, 'a.abs', one, 'core.store');
    expect(two.entry.view.edges.some((e) => e.source === 'core.store.cache' && e.target === 'mail')).toBe(true);
    const three = await toggleExpanded(b, 'a.abs', two, 'other');
    for (const [k, x] of Object.entries({ one, two, three })) sound(x.entry.view, k);
    // Closed in another order than they were opened.
    let x = three;
    for (const id of ['core.store', 'core', 'other']) x = await toggleExpanded(b, 'a.abs', x, id);
    expect(boxes(x.entry.view)).toEqual(was);
    expect(x.entry.view.edges).toEqual(start.entry.view.edges);
    // The bundle itself is as it was.
    expect(boxes(b.views['a.abs#']!)).toEqual(was);
  });

  it('closing the outer one closes what is expanded inside it, with everything back in its place', async () => {
    const b = await nested();
    let x = expansionOf(b, 'a.abs', '')!;
    for (const id of ['other']) x = await toggleExpanded(b, 'a.abs', x, id);
    const was = boxes(x.entry.view);
    for (const id of ['core', 'core.store', 'core']) x = await toggleExpanded(b, 'a.abs', x, id);
    expect([...x.open]).toEqual(['other']);
    expect(boxes(x.entry.view)).toEqual(was);
    x = await toggleExpanded(b, 'a.abs', x, 'core');
    expect(x.entry.view.nodes.find((n) => n.id === 'core.store')!.role).toBe('block');
    sound(x.entry.view, 'again');
  });

  for (const dir of ['corpus/irrigation', 'corpus/camera-pipeline', 'docs/showcase'])
    it(`every closed container of ${dir} opens, one by one and all together`, async () => {
      const root = join(ROOT, dir);
      const project = loadProject(root);
      const sidecars: Record<string, Sidecar> = {};
      for (const d of project.diagrams) {
        try {
          sidecars[d.file] = JSON.parse(readFileSync(join(root, d.file.replace(/\.abs$/, '.layout.json')), 'utf8')) as Sidecar;
        } catch {
          // Laid out here.
        }
      }
      const b = await exported(project, sidecars);
      let count = 0;
      for (const k of Object.keys(b.expansions?.views ?? {})) {
        const [file, id] = k.split('#') as [string, string];
        const start = expansionOf(b, file, id)!;
        const was = boxes(start.entry.view);
        for (const c of closable(start)) {
          const open = await toggleExpanded(b, file, start, c);
          sound(open.entry.view, `${k} ${c}`);
          expect(boxes((await toggleExpanded(b, file, open, c)).entry.view), `${k} ${c} closed`).toEqual(was);
          count++;
        }
        let x = start;
        for (let next = closable(x); next.length; next = closable(x)) x = await toggleExpanded(b, file, x, next[0]!);
        sound(x.entry.view, `${k} all`);
      }
      expect(count).toBeGreaterThan(0);
    });

  it('opened or closed in one step, as undo in the editor does, each keeps its own lines', async () => {
    const lay = async (closed: boolean, previous?: Sidecar) => {
      const text = NESTED.replace('  collapsed: true\n  api', `  collapsed: ${closed}\n  api`).replace('  collapsed: true\n  x = rectangle "X"', `  collapsed: ${closed}\n  x = rectangle "X"\n  y = rectangle "Y"\n  x -> y`);
      const p = buildProject({ name: 'p', root: 'a.abs', files: [{ file: 'a.abs', text }], libraries: [] });
      return (await layoutDiagram(p.diagrams[0]!, previous)).sidecar;
    };
    let s = await lay(true);
    for (const closed of [false, true, false]) {
      s = await lay(closed, s);
      sound(s.views['']!.view, closed ? 'closed' : 'open');
    }
  });
});
