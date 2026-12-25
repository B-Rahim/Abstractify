import { describe, expect, it } from 'vitest';
import type { Sidecar } from '@abstractify/layout';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type ModelState } from '../src/model';

const TEXT = 'web = rectangle "Web"\napi = rectangle "API"\nbox = container "Box" {\n  db = cylinder "DB"\n}\nweb -> api\n';

/** A server in memory: versioned files, like packages/cli's Workspace. */
function setup(text = TEXT) {
  const disk = new Map<string, string>([['main.abs', text]]);
  let n = 0;
  const versions = new Map<string, string>([['main.abs', 'v0']]);
  const writes: string[] = [];
  const io = {
    async write(file: string, t: string, base: string | null, layoutFor?: { file: string; version: string | null }): Promise<WriteResult> {
      writes.push(file);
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
  const node = (id: string, view = '') => layout().views[view]!.view.nodes.find((x) => x.id === id);
  /** Simulates another program changing the file on disk. */
  const external = (t: string) => {
    disk.set('main.abs', t);
    versions.set('main.abs', `x${++n}`);
    return versions.get('main.abs')!;
  };
  return { m, disk, writes, states, layout, node, external, last: () => states[states.length - 1]! };
}

const settle = async (m: EditorModel) => {
  for (let i = 0; i < 5; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 30));
  }
};

describe('EditorModel', () => {
  it('creates an element where it was dropped, pinned, and saves text and layout', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    const r = t.m.edit('main.abs', [{ op: 'addElement', parent: 'box', id: 'cache', kind: 'cylinder', label: 'Cache' }], { place: () => ({ view: '', moves: [{ id: 'box.cache', x: 600, y: 400 }] }) });
    expect(r.ok).toBe(true);
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('cache = cylinder "Cache"');
    const cache = t.node('box.cache')!;
    expect([cache.x, cache.y]).toEqual([600, 400]);
    expect(t.layout().views['']!.pinned).toContain('box.cache');
    // The frame grew around it.
    const box = t.node('box')!;
    expect(box.x + box.width).toBeGreaterThanOrEqual(600 + cache.width);
  });

  it('keeps a dragged position through a rename and a re-parent', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.m.move('main.abs', '', [{ id: 'web', x: 700, y: 30 }]);
    await settle(t.m);
    expect(t.node('web')).toMatchObject({ x: 700, y: 30 });
    t.m.edit('main.abs', [{ op: 'rename', path: 'web', id: 'site' }]);
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('site -> api');
    expect(t.node('site')).toMatchObject({ x: 700, y: 30 });
    t.m.edit('main.abs', [{ op: 'move', path: 'api', parent: 'box' }], { place: (r) => ({ view: '', moves: [{ id: r.idDeltas['api']!, x: 400, y: 300 }] }) });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toMatch(/box = container "Box" \{[^}]*api = rectangle "API"/);
    expect(t.node('box.api')).toMatchObject({ x: 400, y: 300 });
  });

  it('connects and deletes', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    t.m.edit('main.abs', [{ op: 'connect', from: { path: 'api' }, to: { path: 'box.db' }, label: 'reads' }]);
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('api -> box.db "reads"');
    expect(t.layout().views['']!.view.edges.map((e) => e.connection)).toHaveLength(2);
    t.m.edit('main.abs', [{ op: 'deleteElement', path: 'box.db' }]);
    await settle(t.m);
    expect(t.disk.get('main.abs')).not.toContain('db');
    expect(t.node('box.db')).toBeUndefined();
  });

  it('drops its edit when the file changed elsewhere, and shows theirs', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.external(TEXT + 'extra = rectangle\n');
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'Website' }]);
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('extra = rectangle');
    expect(t.disk.get('main.abs')).not.toContain('Website');
    expect(t.m.text('main.abs')).toContain('extra = rectangle');
    expect(t.last().status).toMatch(/changed elsewhere/);
    // And the next edit is made on top of theirs.
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'Website' }]);
    await settle(t.m);
    expect(t.disk.get('main.abs')).toMatch(/Website[\s\S]*extra/);
  });

  it('ignores an external change to a file it is saving (the save meets it as a conflict)', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'Website' }]);
    const v = t.external(TEXT + 'other = rectangle\n');
    t.m.external({ file: 'main.abs', text: TEXT + 'other = rectangle\n', version: v });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('other = rectangle');
    expect(t.m.text('main.abs')).toContain('other = rectangle');
  });

  it('pauses editing while a file does not parse', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.m.external({ file: 'main.abs', text: TEXT + 'broken = = {\n', version: 'x' });
    await settle(t.m);
    const r = t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'W' }]);
    expect(r.ok).toBe(false);
  });

  it('fixes a drawn connection at the points it was drawn between, once laid out', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    const r = t.m.edit('main.abs', [{ op: 'connect', from: { path: 'web' }, to: { path: 'box.db' } }], {
      place: (res) => ({ view: '', anchors: [{ connection: res.created.connections[0]!, end: 'target', anchor: { side: 'top', at: 0.25 } }] }),
    });
    expect(r.ok && r.created.connections).toEqual(['web->box.db']);
    await settle(t.m);
    const e = t.layout().views['']!.view.edges.find((x) => x.connection === 'web->box.db')!;
    expect(e.targetAnchor).toEqual({ side: 'top', at: 0.25 });
    const db = t.node('box.db')!;
    expect(e.points.at(-1)).toEqual({ x: Math.round(db.x + 0.25 * db.width), y: db.y });
  });

  it('resizes a node and keeps the size through an edit', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await settle(t.m);
    const web = t.node('web')!;
    t.m.resize('main.abs', '', 'web', { x: web.x, y: web.y, width: 300, height: 140 });
    await settle(t.m);
    t.m.edit('main.abs', [{ op: 'addElement', parent: '', id: 'extra', kind: 'rectangle' }]);
    await settle(t.m);
    expect(t.node('web')).toMatchObject({ width: 300, height: 140 });
  });
});

describe('pages (ADR-0028)', () => {
  it('adds a page as a new file, a copy with the layout of the page it copies, and deletes one with its layout', async () => {
    const t = setup();
    const removed: string[] = [];
    (t.m as unknown as { io: { remove: (f: string, b: string) => Promise<WriteResult> } }).io.remove = async (f) => {
      removed.push(f);
      t.disk.delete(f);
      return { ok: true, version: '' };
    };
    await t.m.rebuild('loaded');
    await settle(t.m);
    expect(t.m.addPage('flow.abs', 'title: "Flow"\na = rectangle\n')).toBe(true);
    expect(t.m.addPage('flow.abs', 'again')).toBe(false);
    await settle(t.m);
    expect(t.disk.get('flow.abs')).toBe('title: "Flow"\na = rectangle\n');
    expect(t.last().bundle.diagrams.map((d) => d.file).sort()).toEqual(['flow.abs', 'main.abs']);
    // A copy keeps the hand-made positions.
    t.m.move('main.abs', '', [{ id: 'web', x: 900, y: 40 }]);
    await settle(t.m);
    expect(t.m.addPage('copy.abs', t.m.text('main.abs')!, 'main.abs')).toBe(true);
    await settle(t.m);
    const copy = t.last().bundle.views['copy.abs#']!.nodes.find((n) => n.id === 'web')!;
    expect([copy.x, copy.y]).toEqual([900, 40]);
    expect((await t.m.removePage('flow.abs')).ok).toBe(true);
    expect(removed).toEqual(['flow.abs']);
    expect(t.m.fileNames()).toEqual(['copy.abs', 'main.abs']);
    expect(t.last().bundle.diagrams.map((d) => d.file)).not.toContain('flow.abs');
  });

  it('deletes the main page: the next page is the main one then, and the only page is emptied, which Undo takes back', async () => {
    const t = setup();
    const removed: (string | undefined)[][] = [];
    (t.m as unknown as { io: { remove: (f: string, b: string, n?: string) => Promise<WriteResult> } }).io.remove = async (f, _b, n) => {
      removed.push([f, n]);
      return { ok: true, version: '' };
    };
    await t.m.rebuild('loaded');
    t.m.addPage('b.abs', 'title: "B"\nb = rectangle\n');
    // Straight away: the page just added is saved first, and can take the place.
    expect((await t.m.removePage('main.abs')).ok).toBe(true);
    expect(removed).toEqual([['main.abs', 'b.abs']]);
    expect(t.disk.has('b.abs')).toBe(true);
    expect(t.last().project.root).toBe('b.abs');
    expect(t.last().diagnostics).toEqual([]);
    expect(t.last().bundle.diagrams.map((d) => d.file)).toEqual(['b.abs']);
    t.m.move('b.abs', '', [{ id: 'b', x: 700, y: 300 }]);
    await settle(t.m);

    expect((await t.m.removePage('b.abs')).ok).toBe(true);
    await settle(t.m);
    expect(removed).toHaveLength(1);
    expect(t.disk.get('b.abs')).toBe('title: "Page"\n');
    expect(t.last().bundle.views['b.abs#']!.nodes).toEqual([]);
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('b.abs')).toBe('title: "B"\nb = rectangle\n');
    const b = t.last().bundle.views['b.abs#']!.nodes[0]!;
    expect([b.x, b.y]).toEqual([700, 300]);
  });
});
