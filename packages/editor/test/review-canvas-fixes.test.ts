/**
 * Independent review of the canvas fixes, at the editor model level (what
 * App.tsx does for connect / rewire / resize). "BUG: ..." tests fail on purpose.
 */
import { describe, expect, it } from 'vitest';
import { buildProject, CORE_SHAPES, type ProjectInput } from '@abstractify/core';
import type { Sidecar } from '@abstractify/layout';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type AnchorSet, type ModelState } from '../src/model';
import { kindChoices, shapeChoices } from '../src/edits';

const TEXT = 'web = rectangle "Web"\napi = rectangle "API"\nbox = container "Box" {\n  db = cylinder "DB"\n  cache = cylinder "Cache"\n}\nweb -> api\n';

function setup(text = TEXT) {
  const disk = new Map<string, string>([['main.abs', text]]);
  let n = 0;
  const versions = new Map<string, string>([['main.abs', 'v0']]);
  const io = {
    async write(file: string, t: string, base: string | null, layoutFor?: { file: string; version: string | null }): Promise<WriteResult> {
      // The server's rule: every file at its base version; a layout also only for the diagram text on disk.
      const stale = (versions.get(file) ?? null) !== base || (!!layoutFor && (versions.get(layoutFor.file) ?? null) !== layoutFor.version);
      if (stale) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null, ...(layoutFor ? { textVersion: versions.get(layoutFor.file) ?? null } : {}) };
      disk.set(file, t);
      const v = `v${++n}`;
      versions.set(file, v);
      return { ok: true, version: v };
    },
  };
  const snap: Snapshot = { project: { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] } as unknown as Snapshot['project'], versions: { 'main.abs': 'v0' }, sidecars: {} };
  const states: ModelState[] = [];
  const m = new EditorModel(snap, io, (s) => states.push(s));
  const layout = () => JSON.parse(disk.get('main.layout.json')!) as Sidecar;
  const view = (v = '') => layout().views[v]!.view;
  const node = (id: string, v = '') => view(v).nodes.find((x) => x.id === id)!;
  const edgeOf = (connection: string, v = '') => view(v).edges.find((x) => x.connection === connection);
  return { m, disk, layout, view, node, edgeOf };
}
const settle = async (m: EditorModel) => {
  for (let i = 0; i < 6; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 30));
  }
};

/** What App.tsx's rewire does when the end lands on another node. */
function rewireToOther(t: ReturnType<typeof setup>, connection: string, end: 'source' | 'target', to: string, anchor: AnchorSet['anchor']) {
  const edge = t.edgeOf(connection)!;
  const other = end === 'source' ? 'target' : 'source';
  const otherAnchor = end === 'source' ? edge.targetAnchor : edge.sourceAnchor;
  return t.m.edit('main.abs', [{ op: 'reconnect', id: connection, [end === 'source' ? 'from' : 'to']: { path: to } }], {
    place: (r) => {
      const c = r.connectionDeltas[connection] ?? connection;
      const set: AnchorSet[] = [...(anchor ? [{ connection: c, end, anchor }] : []), ...(otherAnchor ? [{ connection: c, end: other, anchor: otherAnchor }] : [])];
      return set.length ? { view: '', anchors: set } : undefined;
    },
  });
}

describe('editor: anchors through edits', () => {
  it('rewire to another node: the new end takes its point, the other end keeps its own', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.m.anchor('main.abs', '', 'web->api', 'source', { side: 'bottom', at: 0.75 });
    await settle(t.m);
    const r = rewireToOther(t, 'web->api', 'target', 'box.cache', { side: 'top', at: 0.25 });
    expect(r.ok).toBe(true);
    await settle(t.m);
    const e = t.edgeOf('web->box.cache')!;
    expect(e.sourceAnchor).toEqual({ side: 'bottom', at: 0.75 });
    expect(e.targetAnchor).toEqual({ side: 'top', at: 0.25 });
  });

  it('drawing a duplicate connection anchors the new one (#2), not the existing one', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.m.edit('main.abs', [{ op: 'connect', from: { path: 'web' }, to: { path: 'api' } }], {
      place: (r) => ({ view: '', anchors: [{ connection: r.created.connections[0]!, end: 'target', anchor: { side: 'left', at: 0.5 } }] }),
    });
    await settle(t.m);
    expect(t.edgeOf('web->api')!.targetAnchor).toBeUndefined();
    expect(t.edgeOf('web->api#2')!.targetAnchor).toEqual({ side: 'left', at: 0.5 });
  });

  it('a resized node in a drill-in view does not change it in the top view', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    const before = t.node('box.db');
    const d = t.node('box.db', 'box');
    t.m.resize('main.abs', 'box', 'box.db', { ...d, width: d.width + 200 });
    await settle(t.m);
    expect(t.node('box.db', 'box').width).toBe(d.width + 200);
    expect(t.node('box.db').width).toBe(before.width);
  });

  it('a resized node keeps its size after a rename made through the model', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    const w = t.node('web');
    t.m.resize('main.abs', '', 'web', { ...w, width: 333, height: 99 });
    await settle(t.m);
    t.m.edit('main.abs', [{ op: 'rename', path: 'web', id: 'site' }]);
    await settle(t.m);
    expect(t.node('site')).toMatchObject({ width: 333, height: 99 });
    expect(t.edgeOf('site->api')).toBeDefined();
  });
});

describe('library palette', () => {
  it('offers each core shape exactly once, in CORE_SHAPES order, with no domain kinds', () => {
    const p = buildProject({ name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: TEXT }] } as unknown as ProjectInput);
    const shapes = shapeChoices(kindChoices(p));
    expect(shapes.map((s) => s.name)).toEqual(Object.keys(CORE_SHAPES));
  });
});
