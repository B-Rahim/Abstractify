import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type ModelState } from '../src/model';

// The user's report (2026-12-20): a shape dropped on a page lands at the bottom, not where it was dropped.
function setup(files: Record<string, string>) {
  const disk = new Map(Object.entries(files));
  let n = 0;
  const versions = new Map([...disk.keys()].map((f) => [f, 'v0']));
  const io = {
    async write(file: string, t: string, base: string | null, layoutFor?: { file: string; version: string | null }): Promise<WriteResult> {
      const stale = (versions.get(file) ?? null) !== base || (!!layoutFor && (versions.get(layoutFor.file) ?? null) !== layoutFor.version);
      if (stale) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null };
      disk.set(file, t);
      versions.set(file, `v${++n}`);
      return { ok: true, version: `v${n}` };
    },
  };
  const snap: Snapshot = { project: { name: 't', root: 'main.abs', libraries: [], files: [...disk].map(([file, text]) => ({ file, text })) } as unknown as Snapshot['project'], versions: Object.fromEntries(versions), sidecars: {} };
  const states: ModelState[] = [];
  const m = new EditorModel(snap, io, (s) => states.push(s));
  /** Someone else changes a file on the server (another tab, or on disk). */
  const change = (file: string, text: string, version: string) => (disk.set(file, text), versions.set(file, version));
  return { m, disk, change, last: () => states[states.length - 1]! };
}
const settle = async (m: EditorModel) => {
  for (let i = 0; i < 5; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 30));
  }
};

describe('a shape dropped on a page', () => {
  for (const [name, files, file] of [
    ['the main page', { 'main.abs': 'a = rectangle\n' }, 'main.abs'],
    ['an empty main page', { 'main.abs': 'title: "M"\n' }, 'main.abs'],
    ['a page made blank', { 'main.abs': 'a = rectangle\n', 'p.abs': 'title: "P"\n' }, 'p.abs'],
  ] as const) {
    it(`stays where it was dropped, on ${name}`, async () => {
      const t = setup(files);
      await t.m.rebuild('loaded');
      await settle(t.m);
      for (const [id, x, y] of [['one', 400, 300], ['two', 60, 500], ['three', 700, 40]] as const) {
        const r = t.m.edit(file, [{ op: 'addElement', parent: '', id, kind: 'cloud', label: id }], { place: () => ({ view: '', moves: [{ id, x, y }] }) });
        expect(r.ok).toBe(true);
        await settle(t.m);
      }
      const nodes = t.last().bundle.views[`${file}#`]!.nodes;
      expect(['one', 'two', 'three'].map((id) => nodes.find((x) => x.id === id)).map((x) => [x!.x, x!.y])).toEqual([[400, 300], [60, 500], [700, 40]]);
    });
  }
});

describe('two editor tabs on one project', () => {
  it('a shape dropped in one tab stays where it was dropped, also in the other tab', async () => {
    const disk = new Map([['main.abs', 'a = rectangle\n']]);
    const versions = new Map([['main.abs', 'v0']]);
    let n = 0;
    const tabs: EditorModel[] = [];
    const states: ModelState[][] = [[], []];
    const ioFor = (me: number) => ({
      async write(file: string, t: string, base: string | null, layoutFor?: { file: string; version: string | null }): Promise<WriteResult> {
        // The dropping tab's layout reaches the server a moment after the other tab has laid the new text out (the race seen in the browser).
        if (me === 0 && layoutFor) await new Promise((r) => setTimeout(r, 400));
        const stale = (versions.get(file) ?? null) !== base || (!!layoutFor && (versions.get(layoutFor.file) ?? null) !== layoutFor.version);
        if (stale) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null, ...(layoutFor ? { textVersion: versions.get(layoutFor.file) ?? null } : {}) };
        disk.set(file, t);
        const v = `v${++n}`;
        versions.set(file, v);
        // The server tells the other tab, as `abstractify serve` does; the other tab hears it at once.
        tabs[1 - me]!.external({ file, text: t, version: v, by: `tab${me}` });
        return { ok: true, version: v };
      },
    });
    const snap = (): Snapshot => ({ project: { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: disk.get('main.abs')! }] } as unknown as Snapshot['project'], versions: { 'main.abs': 'v0' }, sidecars: {} });
    tabs.push(new EditorModel(snap(), ioFor(0), (s) => states[0]!.push(s)));
    tabs.push(new EditorModel(snap(), ioFor(1), (s) => states[1]!.push(s)));
    await tabs[0]!.rebuild('loaded');
    await tabs[1]!.rebuild('loaded');
    for (const tab of tabs) await settle(tab);
    const r = tabs[0]!.edit('main.abs', [{ op: 'addElement', parent: '', id: 'hex', kind: 'hexagon', label: 'Hex' }], { place: () => ({ view: '', moves: [{ id: 'hex', x: 600, y: 300 }] }) });
    expect(r.ok).toBe(true);
    for (let i = 0; i < 3; i++) for (const tab of tabs) await settle(tab);
    await new Promise((r) => setTimeout(r, 500));
    for (const tab of tabs) await settle(tab);
    const saved = JSON.parse(disk.get('main.layout.json')!) as { views: Record<string, { view: { nodes: { id: string; x: number; y: number }[] } }> };
    const hex = saved.views['']!.view.nodes.find((x) => x.id === 'hex')!;
    expect([hex.x, hex.y]).toEqual([600, 300]);
    for (const s of states) {
      const shown = s[s.length - 1]!.bundle.views['main.abs#']!.nodes.find((x) => x.id === 'hex')!;
      expect([shown.x, shown.y]).toEqual([600, 300]);
    }
  });
});

describe('a tab that hears another tab’s edit', () => {
  it('leaves the layout to that tab (it holds the drop), but lays out a change made on disk', async () => {
    const t = setup({ 'main.abs': 'a = rectangle\n' });
    const writes: string[] = [];
    const io = (t.m as unknown as { io: { write: (...a: unknown[]) => Promise<WriteResult> } }).io;
    const write = io.write.bind(io);
    io.write = (...a: unknown[]) => (writes.push(a[0] as string), write(...a));
    await t.m.rebuild('loaded');
    await settle(t.m);
    writes.length = 0;
    t.change('main.abs', 'a = rectangle\nb = hexagon\n', 'w1');
    t.m.external({ file: 'main.abs', text: 'a = rectangle\nb = hexagon\n', version: 'w1', by: 'other-tab' });
    await settle(t.m);
    expect(writes).toEqual([]);
    t.change('main.abs', 'a = rectangle\nb = hexagon\nc = cloud\n', 'w2');
    t.m.external({ file: 'main.abs', text: 'a = rectangle\nb = hexagon\nc = cloud\n', version: 'w2' });
    await settle(t.m);
    expect(writes).toEqual(['main.layout.json']);
  });
});
