import { moveNodes, type Sidecar } from '@abstractify/layout';
import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { mergeTexts } from '../src/merge';
import { EditorModel } from '../src/model';

function setup(files: Record<string, string>) {
  const disk = new Map(Object.entries(files));
  const versions = new Map([...disk.keys()].map((f) => [f, 'v0']));
  let n = 0;
  const io = {
    async write(file: string, t: string, base: string | null): Promise<WriteResult> {
      if ((versions.get(file) ?? null) !== base) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null };
      disk.set(file, t);
      versions.set(file, `v${++n}`);
      return { ok: true, version: `v${n}` };
    },
  };
  const snap = { project: { name: 't', root: 'main.abs', libraries: [], files: [...disk].map(([file, text]) => ({ file, text })) }, versions: Object.fromEntries(versions), sidecars: {} } as unknown as Snapshot;
  const m = new EditorModel(snap, io, () => {});
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await m.flush();
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const view = (id = '', file = 'main') => (JSON.parse(disk.get(`${file}.layout.json`)!) as Sidecar).views[id]!;
  const at = (id: string, v = '') => { const x = view(v).view.nodes.find((k) => k.id === id); return x && [x.x, x.y]; };
  return { m, settle, view, at, disk };
}
const TEXT = 'web = rectangle "Web"\napi = rectangle "API"\nbox = container "Box" {\n  db = cylinder "DB"\n}\nweb -> api\napi -> box.db\n';

async function placed() {
  const t = setup({ 'main.abs': TEXT });
  await t.m.rebuild('');
  await t.settle();
  t.m.move('main.abs', '', [{ id: 'web', x: 640, y: 400 }, { id: 'box', x: 100, y: 700 }]);
  await t.settle();
  const e = t.view().view.edges.find((x) => x.source === 'web')!;
  t.m.bend('main.abs', '', e.id, [e.points[0]!, { x: e.points[0]!.x, y: 600 }, { x: 900, y: 600 }, { x: 900, y: 200 }, { x: e.points.at(-1)!.x, y: 200 }, e.points.at(-1)!]);
  await t.settle();
  return t;
}
const bends = (t: Awaited<ReturnType<typeof placed>>, source: string) => t.view().view.edges.find((e) => e.source === source)?.bends;

describe('a hand-made layout follows changes to the text', () => {
  it('an id changed in the text keeps its place, and its lines their bends once they name it', async () => {
    const t = await placed();
    const was = bends(t, 'web');
    expect(was?.length).toBeGreaterThan(1);
    t.m.type('main.abs', TEXT.replace('web =', 'site ='));
    await t.settle();
    expect(t.at('site')).toEqual([640, 400]);
    expect(t.view().pinned).toContain('site');
    t.m.type('main.abs', TEXT.replaceAll('web', 'site'));
    await t.settle();
    expect(bends(t, 'site')).toEqual(was);
  });

  it('a container renamed in the text keeps its parts in place', async () => {
    const t = await placed();
    const [box, db] = [t.at('box'), t.at('box.db')];
    t.m.type('main.abs', TEXT.replaceAll('box', 'crate'));
    await t.settle();
    expect([t.at('crate'), t.at('crate.db')]).toEqual([box, db]);
  });

  it('a line cut and pasted back after a pause comes back where it was', async () => {
    const t = await placed();
    const was = bends(t, 'web');
    t.m.type('main.abs', TEXT.replace('web = rectangle "Web"\n', ''));
    await t.settle();
    expect(t.at('web')).toBeUndefined();
    t.m.type('main.abs', TEXT);
    await t.settle();
    expect(t.at('web')).toEqual([640, 400]);
    expect(t.view().pinned).toContain('web');
    expect(bends(t, 'web')).toEqual(was);
    expect(t.view().view.edges.every((e) => e.points.length > 1)).toBe(true);
  });

  it('a part deleted on the canvas is not remembered', async () => {
    const t = await placed();
    t.m.edit('main.abs', [{ op: 'deleteElement', path: 'web' }]);
    await t.settle();
    t.m.type('main.abs', t.m.text('main.abs')! + 'web = rectangle "Web"\n');
    await t.settle();
    expect(t.at('web')).not.toEqual([640, 400]);
  });

  it('a part of a module keeps its place where the module is used, and undo brings back what deleting it lost', async () => {
    const t = setup({ 'main.abs': 'r = Radio "R" {\n  collapsed: false\n}\n', 'm.abs': 'module Radio "Radio" {\n  chip = rectangle "Chip"\n  ant = rectangle "Antenna"\n  chip -> ant\n}\n' });
    await t.m.rebuild('');
    await t.settle();
    if (!t.at('r.chip')) throw new Error(JSON.stringify([t.m.state?.diagnostics, t.view().view.nodes.map((n) => n.id)]));
    t.m.move('main.abs', '', [{ id: 'r.chip', x: 500, y: 300 }]);
    await t.settle();
    expect(t.at('r.chip')).toEqual([500, 300]);
    t.m.edit('m.abs', [{ op: 'rename', path: 'Radio.chip', id: 'soc' }]);
    await t.settle();
    expect(t.at('r.soc')).toEqual([500, 300]);
    t.m.edit('m.abs', [{ op: 'deleteElement', path: 'Radio.soc' }]);
    await t.settle();
    expect(t.at('r.soc')).toBeUndefined();
    t.m.undo();
    await t.settle();
    expect(t.at('r.soc')).toEqual([500, 300]);
    expect(t.view().pinned).toContain('r.soc');
  });
});

describe('mergeTexts', () => {
  it('takes both changes when they touch different lines, ignoring columns the formatter moved', () => {
    const base = 'a   = rectangle\nbcd = rectangle\na -> bcd\n';
    expect(mergeTexts('x.abs', base, 'a = rectangle\na2 = circle\nbcd = rectangle\na -> bcd\n', 'a   = rectangle\nbcd = hexagon\na -> bcd\n')).toMatch(/^a +=.*\na2 +=.*\nbcd = hexagon\na -> bcd\n$/);
    expect(mergeTexts('x.abs', base, base.replace('bcd = rectangle', 'bcd = cloud'), base.replace('bcd = rectangle', 'bcd = hexagon'))).toBeUndefined();
  });
  it('carries a text that was unfinished anyway, but never breaks one that was fine', () => {
    const base = 'a = rectangle\nb = rectangle\nc = rectangle\n';
    expect(mergeTexts('x.abs', base, base + 'zz = = \n', base.replace('a = rectangle', 'a = hexagon'))).toBe('a = hexagon\nb = rectangle\nc = rectangle\nzz = = \n');
    const box = 'a = container {\n  b = rectangle\n}\n';
    expect(mergeTexts('x.abs', box, box.replace('a = container {', 'a = container "A" {'), box.replace('}\n', ''))).toBeUndefined();
  });
  it('random changes: never loses a line only one side changed', () => {
    let s = 5;
    const rnd = (n: number) => (s = (s * 1103515245 + 12345) % 2 ** 31) % n;
    for (let k = 0; k < 200; k++) {
      const base = Array.from({ length: 12 }, (_, i) => `n${i} = rectangle "L${i}"`);
      const change = (tag: string, from: number) => base.flatMap((l, i) => (i % 2 !== from ? [l] : rnd(3) === 0 ? [] : rnd(2) ? [l.replace('L', tag)] : [l]));
      const [a, b] = [change('A', 0), change('B', 1)];
      const out = mergeTexts('x.abs', base.join('\n') + '\n', a.join('\n') + '\n', b.join('\n') + '\n')!;
      const want = base.flatMap((l, i) => (i % 2 === 0 ? a.filter((x) => x.startsWith(`n${i} `)) : b.filter((x) => x.startsWith(`n${i} `))));
      expect(out.trim().split('\n').map((x) => x.replace(/\s+/g, ' '))).toEqual(want);
    }
  });
});
