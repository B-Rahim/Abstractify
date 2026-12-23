import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type ModelState } from '../src/model';

/** A line to a part inside a module of another file: two files, one change (ADR-0033). */
const MAIN = 'mcu = rectangle "MCU"\nradio = Radio "LoRa" {\n  collapsed: false\n}\n';
const MODULES = 'module Radio "Radio" {\n  port uart "UART"\n\n  tx  = rectangle "Transceiver"\n  ant = circle    "Antenna"\n\n  uart -> tx\n}\n';

function setup() {
  const disk = new Map<string, string>([['main.abs', MAIN], ['modules.abs', MODULES]]);
  const versions = new Map<string, string>([['main.abs', 'a'], ['modules.abs', 'b']]);
  const writes: string[] = [];
  let n = 0;
  const io = {
    async write(file: string, t: string, base: string | null): Promise<WriteResult> {
      if ((versions.get(file) ?? null) !== base) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null };
      writes.push(file);
      disk.set(file, t);
      versions.set(file, `v${++n}`);
      return { ok: true, version: `v${n}` };
    },
  };
  const snap = { project: { name: 't', root: 'main.abs', libraries: [], files: [...disk].map(([file, text]) => ({ file, text })) }, versions: Object.fromEntries(versions), sidecars: {} } as unknown as Snapshot;
  let state: ModelState | undefined;
  const m = new EditorModel(snap, io, (s) => (state = s));
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await m.flush();
      await new Promise((r) => setTimeout(r, 30));
    }
  };
  const draw = () => {
    const p = m.throughPorts('main.abs', { path: 'mcu' }, { path: 'radio.ant' });
    if (!p.ok) throw new Error(JSON.stringify(p));
    return m.edit('main.abs', [{ op: 'connect', from: p.from, to: p.to }], { setup: p.setup, status: 'connected' });
  };
  return { m, disk, versions, writes, settle, draw, state: () => state! };
}

describe('a change across two files', () => {
  it('saves the module first, and one undo takes both back; redo does both again', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    await t.settle();
    t.writes.length = 0;
    const r = t.draw();
    expect(r).toMatchObject({ ok: true, created: { connections: ['mcu->radio.ant_in'] } });
    await t.settle();
    expect(t.disk.get('main.abs')).toContain('mcu -> radio.ant_in');
    expect(t.disk.get('modules.abs')).toContain('ant_in -> ant');
    expect(t.writes.filter((f) => f.endsWith('.abs'))).toEqual(['modules.abs', 'main.abs']);
    expect(t.state().diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const after = [t.disk.get('main.abs'), t.disk.get('modules.abs')];
    t.writes.length = 0;
    expect(t.m.undo()).toEqual({ file: 'main.abs', label: 'connected' });
    await t.settle();
    expect([t.disk.get('main.abs'), t.disk.get('modules.abs')]).toEqual([MAIN, MODULES]);
    expect(t.writes.filter((f) => f.endsWith('.abs'))).toEqual(['main.abs', 'modules.abs']);
    expect(t.state().history.undo).toBeUndefined();
    t.m.redo();
    await t.settle();
    expect([t.disk.get('main.abs'), t.disk.get('modules.abs')]).toEqual(after);
  });

  it('changes nothing when the last part of it is refused', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    const r = t.m.edit('main.abs', [{ op: 'connect', from: { path: 'mcu' }, to: { path: 'nobody' } }], { setup: [{ file: 'modules.abs', ops: [{ op: 'addPort', module: 'Radio', id: 'x' }] }] });
    expect(r.ok).toBe(false);
    await t.settle();
    expect([t.m.text('main.abs'), t.m.text('modules.abs')]).toEqual([MAIN, MODULES]);
    expect(t.state().history.undo).toBeUndefined();
  });

  it('is undone without someone else’s change to either file', async () => {
    const t = setup();
    await t.m.rebuild('loaded');
    t.draw();
    await t.settle();
    t.disk.set('modules.abs', t.disk.get('modules.abs') + '# theirs\n');
    t.versions.set('modules.abs', 'theirs');
    t.m.external({ file: 'modules.abs', text: t.disk.get('modules.abs')!, version: 'theirs' } as never);
    await t.settle();
    t.m.undo();
    await t.settle();
    expect(t.disk.get('main.abs')).toBe(MAIN);
    expect(t.disk.get('modules.abs')).toMatch(/^module Radio(?![\s\S]*ant_in)[\s\S]*# theirs\n$/);
  });
});
