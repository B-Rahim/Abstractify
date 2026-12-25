import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type ModelState } from '../src/model';

// A page nobody arranged is drawn afresh when its text changes outside the editor (ADR-0049).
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

const MORE = TEXT + 'c = rectangle "C"\nb -> c "a longer label"\nc -> a "back"\n';

describe('text changed outside the editor', () => {
  const fresh = async () => {
    const t = await setup();
    t.m.external({ file: 'main.abs', text: MORE, version: 'w1' });
    await t.settle();
    return t;
  };

  it('draws the page as the text alone would; typing it in the text panel keeps the places', async () => {
    const a = (await fresh()).at();
    const t = await setup();
    const was = t.at();
    t.m.type('main.abs', MORE);
    await new Promise((r) => setTimeout(r, 900));
    await t.settle();
    expect(t.at()['a']).toEqual(was['a']);
    expect(t.at()['b']).toEqual(was['b']);
    // Arrange page gives the same as a new drawing, and one undo takes it back.
    const typed = t.at();
    await t.m.arrangeAll('main.abs', '');
    await t.settle();
    expect(t.at()).toEqual(a);
    t.m.undo();
    await t.settle();
    expect(t.at()).toEqual(typed);
  });

  it('keeps an arranged page, and what another tab does', async () => {
    const t = await setup();
    t.m.move('main.abs', '', [{ id: 'a', x: 640, y: 420 }]);
    await t.settle();
    const was = t.at();
    t.m.external({ file: 'main.abs', text: MORE, version: 'w1' });
    await t.settle();
    expect(t.at()['a']).toEqual(was['a']);
    expect(t.at()['b']).toEqual(was['b']);
    const u = await setup();
    const before = u.at();
    u.m.external({ file: 'main.abs', text: MORE, version: 'w1', by: 'tab' });
    await u.settle();
    expect(u.at()['b']).toEqual(before['b']);
  });
});
