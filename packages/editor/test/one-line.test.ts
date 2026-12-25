import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { deleteConnections, EditorModel, type ModelState } from '../src/model';

// View > One line between two boxes (ADR-0048).
const TEXT = `a = rectangle "A"
b = rectangle "B"
a -> b "one"
b -> a "two"
`;

async function setup() {
  let n = 0;
  const io = {
    async write(): Promise<WriteResult> {
      return { ok: true, version: `v${++n}` };
    },
  };
  const snap = { project: { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: TEXT }] }, versions: { 'main.abs': 'a' }, sidecars: {} } as unknown as Snapshot;
  let state: ModelState | undefined;
  const m = new EditorModel(snap, io, (s) => (state = s));
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await m.flush();
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  await m.rebuild('loaded');
  await settle();
  const view = () => Object.values(state!.bundle.views).find((v) => v.id === '')!;
  const at = () => Object.fromEntries(view().nodes.map((x) => [x.id, [x.x, x.y, x.width, x.height]]));
  return { m, settle, view, at, state: () => state! };
}

describe('One line between two boxes', () => {
  it('switches a page, undoes it, and takes a new connection onto the line', async () => {
    const t = await setup();
    expect(t.view().edges).toHaveLength(2);
    await t.m.setLines('main.abs', '', 'grouped');
    await t.settle();
    expect(t.view()).toMatchObject({ grouped: true, edges: [{ label: 'one +1', connections: ['a->b', 'b->a'] }] });
    t.m.edit('main.abs', [{ op: 'connect', from: { path: 'a' }, to: { path: 'b' }, label: 'three' }], { status: 'connected' });
    await t.settle();
    expect(t.view().edges).toMatchObject([{ label: 'one +2' }]);
    t.m.undo();
    await t.settle();
    expect(t.view().edges).toMatchObject([{ label: 'one +1' }]);
    t.m.undo();
    await t.settle();
    expect(t.view().grouped).toBeUndefined();
    expect(t.view().edges).toHaveLength(2);
  });

  it('deletes all connections on a line, also several that go the same way', async () => {
    const t = await setup();
    t.m.edit('main.abs', [{ op: 'connect', from: { path: 'a' }, to: { path: 'b' }, label: 'three' }, { op: 'connect', from: { path: 'a' }, to: { path: 'b' }, label: 'four' }], { status: 'connected' });
    await t.settle();
    await t.m.setLines('main.abs', '', 'grouped');
    await t.settle();
    const all = t.view().edges[0]!.connections!;
    expect(all).toEqual(['a->b', 'b->a', 'a->b#2', 'a->b#3']);
    expect(t.m.edit('main.abs', deleteConnections(all), { status: 'deleted' })).toMatchObject({ ok: true });
    await t.settle();
    expect(t.view().edges).toEqual([]);
    expect(t.m.text('main.abs')).not.toContain('->');
    t.m.undo();
    await t.settle();
    expect(t.view().edges).toMatchObject([{ label: 'one +3', connections: all }]);
  });
});
