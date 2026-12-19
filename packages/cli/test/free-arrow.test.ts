import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Sidecar } from '@abstractify/layout';
import { EditorModel, type ModelState } from '@abstractify/editor/model';
import { Workspace } from '../src/workspace.js';

/**
 * Loose arrows (canvas feedback item 6), through the editor model and the real
 * server rules: kept in the layout file only, their ends follow the parts they
 * are attached to, and once both ends are on parts they become a connection.
 */
const T = 'web = rectangle "Web"\napi = rectangle "API"\n';
let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});
const settle = async (m: EditorModel) => {
  for (let i = 0; i < 6; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 30));
  }
};

async function opened() {
  const dir = mkdtempSync(join(tmpdir(), 'abs-arrow-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'abstractify.yml'), 'name: t\nroot: main.abs\n');
  writeFileSync(join(dir, 'main.abs'), T);
  const ws = new Workspace(dir);
  const states: ModelState[] = [];
  const m = new EditorModel(ws.snapshot(), { write: async (...a: Parameters<Workspace['write']>) => ws.write(...a) }, (s) => states.push(s));
  await m.rebuild('loaded');
  await settle(m);
  const read = (f: string) => readFileSync(join(dir, f), 'utf8');
  const disk = () => (JSON.parse(read('main.layout.json')) as Sidecar).views['']!.view;
  const shown = () => states[states.length - 1]!.bundle.views['main.abs#']!;
  return { m, read, disk, shown };
}

describe('loose arrows (item 6)', () => {
  it('are kept in the layout only, and an attached end follows its part', async () => {
    const { m, read, disk, shown } = await opened();
    const id = m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 300 }, target: { x: 130, y: 300 } })!;
    await settle(m);
    expect(read('main.abs')).toBe(T);
    expect(disk().arrows).toEqual([{ id, source: { x: 10, y: 300 }, target: { x: 130, y: 300 } }]);
    const web = disk().nodes.find((n) => n.id === 'web')!;
    m.arrows('main.abs', '', { op: 'end', id, end: 'target', to: { x: 0, y: 0, node: 'web', anchor: { side: 'left', at: 0.5 } } });
    await settle(m);
    expect(disk().arrows![0]!.target).toEqual({ x: web.x, y: web.y + web.height / 2, node: 'web', anchor: { side: 'left', at: 0.5 } });
    m.move('main.abs', '', [{ id: 'web', x: 400, y: 200 }]);
    await settle(m);
    expect(disk().arrows![0]!.target).toMatchObject({ x: 400, y: 200 + Math.round(web.height / 2), node: 'web' });
    expect(shown().arrows).toEqual(disk().arrows);
  });

  it('becomes a connection once both ends are on parts, and is gone from the layout and the canvas', async () => {
    const { m, read, disk, shown } = await opened();
    const id = m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 300 }, target: { x: 130, y: 300 } })!;
    await settle(m);
    m.arrows('main.abs', '', { op: 'end', id, end: 'target', to: { x: 0, y: 0, node: 'api' } });
    await settle(m);
    // What the editor does when the second end lands on a part (App.moveArrowEnd).
    const r = m.edit('main.abs', [{ op: 'connect', from: { path: 'web' }, to: { path: 'api' } }], {
      place: (res) => ({ view: '', anchors: [{ connection: res.created.connections[0]!, end: 'source', anchor: { side: 'bottom', at: 0.5 } }], removeArrows: [id] }),
    });
    expect(r.ok).toBe(true);
    await settle(m);
    expect(read('main.abs')).toContain('web -> api');
    expect(disk().arrows).toBeUndefined();
    expect(shown().arrows).toBeUndefined();
    expect(disk().edges.find((e) => e.source === 'web' && e.target === 'api')?.sourceAnchor).toEqual({ side: 'bottom', at: 0.5 });
  });

  it('a deleted part leaves the arrow end where it was; a renamed one keeps it attached', async () => {
    const { m, disk } = await opened();
    const id = m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 300 }, target: { x: 130, y: 300 } })!;
    m.arrows('main.abs', '', { op: 'end', id, end: 'source', to: { x: 0, y: 0, node: 'web' } });
    m.arrows('main.abs', '', { op: 'end', id, end: 'target', to: { x: 0, y: 0, node: 'web' } });
    await settle(m);
    m.edit('main.abs', [{ op: 'rename', path: 'web', id: 'site' }]);
    await settle(m);
    expect(disk().arrows![0]!.source.node).toBe('site');
    const at = disk().arrows![0]!.target;
    m.edit('main.abs', [{ op: 'deleteElement', path: 'site' }]);
    await settle(m);
    expect(disk().arrows![0]!.target).toEqual({ x: at.x, y: at.y });
  });
});
