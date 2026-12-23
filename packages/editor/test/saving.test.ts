import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type ModelState } from '../src/model';
import { freeFolder } from '../src/projects';
import { drawShared } from '../src/shared';

function setup() {
  const disk = new Map([['main.abs', 'a = circle "A"\n']]);
  const versions = new Map([['main.abs', 'v0']]);
  let n = 0;
  const how = { fail: undefined as undefined | 'error' | 'throw' };
  const io = {
    async write(file: string, text: string, base: string | null): Promise<WriteResult> {
      if (how.fail === 'throw') throw new Error('no server');
      if (how.fail) return { ok: false, error: 'disk full' };
      if ((versions.get(file) ?? null) !== base) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null };
      disk.set(file, text);
      versions.set(file, `v${++n}`);
      return { ok: true, version: `v${n}` };
    },
  };
  const snap = { project: { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: disk.get('main.abs')! }] }, versions: { 'main.abs': 'v0' }, sidecars: {}, folder: 'D:\\t' } as unknown as Snapshot;
  const states: ModelState[] = [];
  const m = new EditorModel(snap, io, (s) => states.push(s));
  return { m, disk, how, states, last: () => states.at(-1)!.save };
}

describe('saving', () => {
  it('says saving, then saved, once text and layout are both on disk', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    t.m.type('main.abs', 'a = circle "Typed"\n');
    await t.m.flush();
    expect(t.states.some((s) => s.save.state === 'saving')).toBe(true);
    expect(t.last()).toEqual({ state: 'saved' });
    expect(t.disk.get('main.abs')).toContain('Typed');
    expect(t.disk.get('main.layout.json')).toContain('Typed');
  });

  for (const fail of ['error', 'throw'] as const) {
    it(`keeps a change that could not be saved (${fail}), says so, and Save tries again`, async () => {
      const t = setup();
      await t.m.rebuild('loaded');
      await t.m.flush();
      t.how.fail = fail;
      t.m.type('main.abs', 'a = circle "Late"\n');
      expect(await t.m.save()).toMatch(/disk full|no server/);
      expect(t.last().state).toBe('failed');
      expect(await t.m.save()).toMatch(/disk full|no server/);
      expect(t.disk.get('main.abs')).toContain('"A"');
      t.how.fail = undefined;
      expect(await t.m.save()).toBeUndefined();
      expect(t.last()).toEqual({ state: 'saved' });
      expect(t.disk.get('main.abs')).toContain('Late');
      expect(t.disk.get('main.layout.json')).toContain('Late');
    });
  }
});

describe('a project from an HTML file', () => {
  it('is drawn from its own files, also with a layout that is broken', async () => {
    const p = { name: 'P', root: 'main.abs', libraries: [], images: {}, files: { 'main.abs': 'a = circle "Pump"\n', 'main.layout.json': '{ "views": 5 }' } };
    const b = await drawShared(p);
    expect(b.diagrams.map((d) => d.file)).toEqual(['main.abs']);
    expect(b.views['main.abs#']!.nodes).toHaveLength(1);
  });

  it('gets a folder of its own beside the others', () => {
    expect(freeFolder('D:\\P', 'Pump', ['D:\\P\\other'])).toBe('D:\\P\\pump');
    expect(freeFolder('D:\\P', 'Pump', ['d:\\p\\PUMP', 'D:\\P\\pump-2'])).toBe('D:\\P\\pump-3');
  });
});
