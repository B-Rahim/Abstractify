import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { applyEdits, buildProject, type ProjectInput } from '@abstractify/core';
import { builtinLibraries, readConfig, readSources } from '@abstractify/core/node';
import type { Sidecar } from '@abstractify/layout';
import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type ModelState } from '../src/model';
import { dropParent } from '../src/edits';

const repo = resolve(__dirname, '../../..');

/** An in-memory server seeded from a corpus project (or given files). `hold` delays writes until released. */
function server(opts: { corpus?: string; files?: Record<string, string>; root?: string } = {}) {
  let input: ProjectInput;
  const disk = new Map<string, string>();
  const sidecars: Record<string, unknown> = {};
  if (opts.corpus) {
    const dir = join(repo, 'scratch', 'review4', opts.corpus); // a copy of the committed corpus
    const config = readConfig(dir);
    const files = readSources(dir);
    for (const f of files) {
      disk.set(f.file, f.text);
      const p = join(dir, f.file.replace(/\.abs$/, '.layout.json'));
      if (existsSync(p)) {
        const t = readFileSync(p, 'utf8');
        disk.set(f.file.replace(/\.abs$/, '.layout.json'), t);
        sidecars[f.file] = JSON.parse(t);
      }
    }
    input = { ...config, files, builtinLibraries: builtinLibraries() } as ProjectInput;
  } else {
    const files = Object.entries(opts.files ?? {}).map(([file, text]) => ({ file, text }));
    for (const f of files) disk.set(f.file, f.text);
    input = { name: 't', root: opts.root ?? files[0]!.file, libraries: ['software', 'hardware'], files, builtinLibraries: builtinLibraries() } as unknown as ProjectInput;
  }
  let n = 0;
  const versions = new Map<string, string>();
  for (const f of input.files) versions.set(f.file, `v0-${f.file}`);
  const writes: { file: string; text: string }[] = [];
  let gate: Promise<void> | undefined;
  let release: () => void = () => {};
  const io = {
    async write(file: string, t: string, base: string | null, layoutFor?: { file: string; version: string | null }): Promise<WriteResult> {
      if (gate) await gate;
      writes.push({ file, text: t });
      // The server's rule: every file at its base version; a layout also only for the diagram text on disk.
      const stale = (versions.get(file) ?? null) !== base || (!!layoutFor && (versions.get(layoutFor.file) ?? null) !== layoutFor.version);
      if (stale) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null, ...(layoutFor ? { textVersion: versions.get(layoutFor.file) ?? null } : {}) };
      disk.set(file, t);
      const v = `v${++n}`;
      versions.set(file, v);
      return { ok: true, version: v };
    },
  };
  const snapshot = (): Snapshot => ({
    project: { ...input, files: [...disk].filter(([f]) => f.endsWith('.abs')).map(([file, text]) => ({ file, text })) },
    versions: Object.fromEntries(versions),
    sidecars: Object.fromEntries([...disk].filter(([f]) => f.endsWith('.layout.json')).map(([f, t]) => [f.replace(/\.layout\.json$/, '.abs'), JSON.parse(t)])),
  });
  const states: ModelState[] = [];
  const m = new EditorModel(snapshot(), io, (s) => states.push(s));
  const layout = (file: string) => JSON.parse(disk.get(file.replace(/\.abs$/, '.layout.json'))!) as Sidecar;
  const node = (file: string, id: string, view = '') => layout(file).views[view]?.view.nodes.find((x) => x.id === id);
  const external = (file: string, t: string) => {
    disk.set(file, t);
    versions.set(file, `x${++n}`);
    return versions.get(file)!;
  };
  const hold = () => {
    gate = new Promise((r) => (release = () => ((gate = undefined), r())));
  };
  const problems = () => buildProject({ ...input, files: [...disk].filter(([f]) => f.endsWith('.abs')).map(([file, text]) => ({ file, text })) }).diagnostics.filter((d) => d.severity === 'error');
  return { m, disk, writes, states, layout, node, external, hold, release: () => release(), snapshot, problems, last: () => states[states.length - 1]! };
}

const settle = async (m: EditorModel) => {
  for (let i = 0; i < 8; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 40));
  }
};

const SIMPLE = 'web = rectangle "Web"\napi = rectangle "API"\nbox = container "Box" {\n  db = cylinder "DB"\n}\nweb -> api\n';

describe('review slice 4: model', () => {
  it('fixed: a placement is lost when the next edit comes before the layout finishes (create, then rename at once)', async () => {
    const t = server({ files: { 'main.abs': SIMPLE } });
    await t.m.rebuild('loaded');
    await settle(t.m);
    // As App.create does: add, placed where dropped...
    t.m.edit('main.abs', [{ op: 'addElement', parent: '', id: 'rectangle', kind: 'rectangle', label: 'Rectangle' }], { place: () => ({ view: '', moves: [{ id: 'rectangle', x: 900, y: 500 }] }) });
    // ...then the user names it before the (async) layout of the add finished.
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'rectangle', label: 'Cache' }, { op: 'rename', path: 'rectangle', id: 'cache' }]);
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('cache = rectangle "Cache"');
    const n = t.node('main.abs', 'cache');
    expect([n?.x, n?.y]).toEqual([900, 500]);
  });

  it('fixed: a conflict drops our rename in the text but keeps it in the layout, losing the element\'s pinned position', async () => {
    const t = server({ files: { 'main.abs': SIMPLE } });
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.m.move('main.abs', '', [{ id: 'web', x: 800, y: 20 }]);
    await settle(t.m);
    expect(t.node('main.abs', 'web')).toMatchObject({ x: 800, y: 20 });
    // Someone else edits the file; our rename is then refused as a conflict.
    t.external('main.abs', SIMPLE + 'extra = rectangle "Extra"\n');
    t.m.edit('main.abs', [{ op: 'rename', path: 'web', id: 'site' }]);
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('web -> api');
    expect(t.node('main.abs', 'web')).toMatchObject({ x: 800, y: 20 });
    expect(t.layout('main.abs').views['']!.pinned).toContain('web');
  });

  it('fixed: a reload (reconnect / settings change) while a save is in flight leaves the text behind its version: the next edit silently overwrites the saved one', async () => {
    const t = server({ files: { 'main.abs': SIMPLE } });
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.hold();
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'Website' }]);
    await new Promise((r) => setTimeout(r, 0)); // the save request is sent (held by the server)
    // The save is on its way; meanwhile the event stream reconnects and the project is loaded again.
    const snap = t.snapshot(); // taken before the write landed: still "Web"
    t.m.reset(snap);
    await t.m.rebuild('reconnected');
    t.release();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('Website');
    expect(t.m.text('main.abs')).toBe(t.disk.get('main.abs')); // shows what was saved
    // The editor still shows the old text, but holds the new version...
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'api', label: 'Backend' }]);
    await settle(t.m);
    // ...so this edit is accepted on top of the stale text and "Website" is gone, without a conflict.
    expect(t.disk.get('main.abs')).toContain('Backend');
    expect(t.disk.get('main.abs')).toContain('Website');
  });

  it('fixed: a reload right after an edit (before its save job ran) drops the edit silently', async () => {
    const t = server({ files: { 'main.abs': SIMPLE } });
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'Website' }]);
    t.m.reset(t.snapshot()); // reset clears `dirty`, so the queued job returns early
    await t.m.rebuild('reconnected');
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('Website');
  });

  it('fixed: move() throws when a dragged node is not in the working layout yet (drag right after a rename, before the rebuild)', async () => {
    const t = server({ files: { 'main.abs': SIMPLE } });
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.m.edit('main.abs', [{ op: 'rename', path: 'web', id: 'site' }]);
    // The canvas still shows the old bundle (node `web`) until the rebuild lands.
    expect(() => t.m.move('main.abs', '', [{ id: 'web', x: 10, y: 10 }])).not.toThrow();
    await settle(t.m);
  });

  it('rapid successive edits are all saved, in order, against the right versions', async () => {
    const t = server({ files: { 'main.abs': SIMPLE } });
    await t.m.rebuild('loaded');
    await settle(t.m);
    for (let i = 0; i < 8; i++) t.m.edit('main.abs', [{ op: 'addElement', parent: 'box', id: `n${i}`, kind: 'rectangle', label: `N${i}` }], { place: () => ({ view: '', moves: [{ id: `box.n${i}`, x: 100 + i * 10, y: 400 }] }) });
    await settle(t.m);
    for (let i = 0; i < 8; i++) expect(t.disk.get('main.abs')).toContain(`n${i} = rectangle "N${i}"`);
    expect(t.problems()).toEqual([]);
  });

  it('a conflict in the middle of a queue drops the queued edits and the next edit builds on theirs', async () => {
    const t = server({ files: { 'main.abs': SIMPLE } });
    await t.m.rebuild('loaded');
    await settle(t.m);
    t.hold();
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'A' }]);
    t.external('main.abs', SIMPLE.replace('"API"', '"Theirs"'));
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'B' }]);
    t.release();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('"Theirs"');
    expect(t.m.text('main.abs')).toBe(t.disk.get('main.abs'));
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'C' }]);
    await settle(t.m);
    expect(t.disk.get('main.abs')).toMatch(/"C"[\s\S]*"Theirs"/);
  });
});

describe('review slice 4: irrigation corpus', () => {
  it('create in a drill-in view of a collapsed container, rename, re-parent to the top, connect across containers, delete: text stays valid, comments stay, layout ids follow', async () => {
    const t = server({ corpus: 'irrigation' });
    await t.m.rebuild('loaded');
    await settle(t.m);
    const comments = (s: string) => s.split('\n').filter((l) => l.trim().startsWith('#'));
    const before = comments(t.disk.get('system.abs')!);
    let r = t.m.edit('system.abs', [{ op: 'addElement', parent: 'node.pwr', id: 'rectangle', kind: 'rectangle', label: 'Rectangle' }], { place: () => ({ view: 'node.pwr', moves: [{ id: 'node.pwr.rectangle', x: 500, y: 300 }] }) });
    expect(r.ok).toBe(true);
    await settle(t.m);
    expect(t.node('system.abs', 'node.pwr.rectangle', 'node.pwr')).toMatchObject({ x: 500, y: 300 });
    r = t.m.edit('system.abs', [{ op: 'setLabel', path: 'node.pwr.rectangle', label: 'Fuse' }, { op: 'rename', path: 'node.pwr.rectangle', id: 'fuse' }]);
    expect(r.ok).toBe(true);
    await settle(t.m);
    expect(t.node('system.abs', 'node.pwr.fuse', 'node.pwr')).toMatchObject({ x: 500, y: 300 });
    // Out of the root frame in the drill-in view: parent is the view's container (no change); to the top level from the top view.
    r = t.m.edit('system.abs', [{ op: 'move', path: 'node.pwr.fuse', parent: '' }], { place: (res) => ({ view: '', moves: [{ id: res.idDeltas['node.pwr.fuse']!, x: 1500, y: 40 }] }) });
    expect(r.ok).toBe(true);
    await settle(t.m);
    expect(t.node('system.abs', 'fuse')).toMatchObject({ x: 1500, y: 40 });
    expect(t.layout('system.abs').views['node.pwr']!.view.nodes.some((n) => n.id.includes('fuse'))).toBe(false);
    r = t.m.edit('system.abs', [{ op: 'connect', from: { path: 'fuse' }, to: { path: 'node.pwr.batt' } }]);
    expect(r.ok).toBe(true);
    await settle(t.m);
    // A stub for the outside end in the drill-in view of the power block.
    expect(t.layout('system.abs').views['node.pwr']!.view.nodes.some((n) => n.id === 'stub:fuse')).toBe(true);
    r = t.m.edit('system.abs', [{ op: 'rename', path: 'node.pwr', id: 'power' }]);
    expect(r.ok).toBe(true);
    await settle(t.m);
    const sc = t.layout('system.abs');
    expect(Object.keys(sc.views)).toContain('node.power');
    expect(Object.keys(sc.views)).not.toContain('node.pwr');
    expect(t.disk.get('system.abs')).toContain('fuse -> node.power.batt');
    expect(t.disk.get('system.abs')).toContain('power.ldo -> mcu');
    r = t.m.edit('system.abs', [{ op: 'deleteElement', path: 'fuse' }]);
    await settle(t.m);
    expect(t.problems()).toEqual([]);
    expect(comments(t.disk.get('system.abs')!)).toEqual(before);
    const ids = JSON.stringify(t.layout('system.abs'));
    expect(ids).not.toMatch(/fuse|node\.pwr\b/);
  });

  it('fixed: collapse toggles on an instance and a plain container write `collapsed` only when it differs from the default', async () => {
    const t = server({ corpus: 'irrigation' });
    await t.m.rebuild('loaded');
    await settle(t.m);
    // Expand the instance (default collapsed) -> collapsed: false; collapse again -> removed.
    t.m.edit('system.abs', [{ op: 'setAttribute', path: 'radio', key: 'collapsed', value: false }]);
    await settle(t.m);
    expect(t.disk.get('system.abs')).toMatch(/radio = RadioLink "LoRa link" \{\s*collapsed: false\s*\}/);
    t.m.edit('system.abs', [{ op: 'setAttribute', path: 'radio', key: 'collapsed' }]);
    await settle(t.m);
    expect(t.disk.get('system.abs')).toContain('radio = RadioLink "LoRa link"\n'); // BUG (minor): leaves `radio = RadioLink "LoRa link" {}`
    expect(t.problems()).toEqual([]);
  });

  it('module instances and their insides refuse edits (move into, move out, create inside, connect inside)', async () => {
    const t = server({ corpus: 'irrigation' });
    await t.m.rebuild('loaded');
    await settle(t.m);
    const before = t.disk.get('system.abs');
    expect(t.m.edit('system.abs', [{ op: 'move', path: 'farmer', parent: 'radio' }]).ok).toBe(false);
    expect(t.m.edit('system.abs', [{ op: 'move', path: 'radio.tx', parent: '' }]).ok).toBe(false);
    expect(t.m.edit('system.abs', [{ op: 'addElement', parent: 'radio', id: 'x', kind: 'rectangle' }]).ok).toBe(false);
    expect(t.m.edit('system.abs', [{ op: 'connect', from: { path: 'farmer' }, to: { path: 'radio.tx' } }]).ok).toBe(false);
    await settle(t.m);
    expect(t.disk.get('system.abs')).toBe(before);
  });
});

describe('review slice 4: re-parent and naming edge cases', () => {
  it('fixed: dragging the root frame of a drill-in view asks to move the container into itself (the drag is lost with an error)', () => {
    // What Canvas.reparentTarget computes for the root frame of view `box`.
    const view = { id: 'box', diagram: 'main.abs', title: '', width: 400, height: 300, edges: [], nodes: [{ id: 'box', role: 'frame', element: 'box', label: 'Box', x: 0, y: 0, width: 400, height: 300, ports: [], drillable: true }, { id: 'box.db', role: 'element', element: 'box.db', parent: 'box', label: 'DB', x: 20, y: 40, width: 100, height: 50, ports: [], drillable: false }] } as never;
    const parent = dropParent(view, { x: 600, y: 600 }, 'box');
    const current = ''; // parent of `box`
    // reparentTarget returns `parent` when it differs from the current parent: here `box` itself.
    const target = parent === current ? undefined : parent;
    expect(target).not.toBe('box');
  });

  it('moving an element next to a sibling with the same id renames it and keeps references', () => {
    const files = [{ file: 'main.abs', text: 'db = cylinder "DB1"\nbox = container "Box" {\n  db = cylinder "DB2"\n}\nweb = rectangle\nweb -> db\nweb -> box.db\n' }];
    const r = applyEdits({ name: 't', root: 'main.abs', libraries: [], files, builtinLibraries: builtinLibraries() } as unknown as ProjectInput, 'main.abs', [{ op: 'move', path: 'db', parent: 'box' }]);
    // Either refused, or renamed with references updated.
    if (r.ok) {
      const moved = r.idDeltas['db']!;
      expect(moved).not.toBe('box.db');
      expect(r.text).toContain(`web -> ${moved}`);
    } else expect(r.error).toMatch(/db/);
  });

  it.each(['Port', 'Module', 'Styles', 'Tag', 'True', 'Collapsed', 'Title', 'Container'])('naming a new element "%s" (id from slug) is accepted', (name) => {
    const files = [{ file: 'main.abs', text: 'rectangle = rectangle "Rectangle"\n' }];
    const id = name.toLowerCase();
    const r = applyEdits({ name: 't', root: 'main.abs', libraries: [], files, builtinLibraries: builtinLibraries() } as unknown as ProjectInput, 'main.abs', [
      { op: 'setLabel', path: 'rectangle', label: name },
      { op: 'rename', path: 'rectangle', id },
    ]);
    expect(r.ok ? 'ok' : r.error).toBe('ok');
  });
});

describe('review slice 4: camera-pipeline corpus', () => {
  it('re-parents across nesting levels, keeping cross-container references, drill-in pins and stubs consistent', async () => {
    const t = server({ corpus: 'camera-pipeline' });
    await t.m.rebuild('loaded');
    await settle(t.m);
    // Pin rx in the drill-in view of the fabric.
    const view = 'soc.fabric';
    const rx0 = t.node('pipeline.abs', 'soc.fabric.rx', view)!;
    t.m.move('pipeline.abs', view, [{ id: 'soc.fabric.rx', x: rx0.x + 37, y: rx0.y + 41 }]);
    await settle(t.m);
    const rx1 = t.node('pipeline.abs', 'soc.fabric.rx', view)!;
    // Rename the fabric: the drill-in view, its pins and the node ids follow.
    t.m.edit('pipeline.abs', [{ op: 'rename', path: 'soc.fabric', id: 'pl' }]);
    await settle(t.m);
    const sc = t.layout('pipeline.abs');
    expect(sc.views['soc.pl']?.pinned).toContain('soc.pl.rx');
    expect(t.node('pipeline.abs', 'soc.pl.rx', 'soc.pl')).toMatchObject({ x: rx1.x, y: rx1.y });
    expect(t.disk.get('pipeline.abs')).toContain('camera -> soc.pl.rx "MIPI"');
    expect(t.disk.get('pipeline.abs')).toContain('pl.detect.irq -> cpu.app "defect IRQ"');
    // Move the collapsed ISP out to the top level: references in two scopes must be rewritten.
    let r = t.m.edit('pipeline.abs', [{ op: 'move', path: 'soc.pl.isp', parent: '' }]);
    expect(r.ok).toBe(true);
    await settle(t.m);
    expect(t.problems()).toEqual([]);
    expect(Object.keys(t.layout('pipeline.abs').views)).toContain('isp');
    // And into a module instance: refused.
    r = t.m.edit('pipeline.abs', [{ op: 'move', path: 'isp', parent: 'soc.pl.detect' }]);
    expect(r.ok).toBe(false);
    // Into its own descendant: refused.
    r = t.m.edit('pipeline.abs', [{ op: 'move', path: 'soc', parent: 'soc.cpu' }]);
    expect(r.ok).toBe(false);
    // Delete a container with connections crossing it.
    r = t.m.edit('pipeline.abs', [{ op: 'deleteElement', path: 'soc.cpu' }]);
    expect(r.ok).toBe(true);
    await settle(t.m);
    expect(t.problems()).toEqual([]);
    expect(JSON.stringify(t.layout('pipeline.abs'))).not.toContain('soc.cpu');
    const s = t.last();
    expect(s.bundle.diagrams.map((d) => d.file)).toEqual(['pipeline.abs']);
  });
});
