import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type ModelState } from '../src/model';

// Arrange page on a flowchart (ADR-0043): the whole page as its text alone would give it.
const TEXT = `page: flowchart
guest = lane "Guest" {
  start = oval "Start"
  ok = diamond "Happy?"
}
kiosk = lane "Kiosk" {
  print = rounded "Print"
}
guest.start -> guest.ok
guest.ok -> kiosk.print "yes"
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

describe('Arrange page', () => {
  it('puts moved steps back in their rows; one undo brings everything back', async () => {
    const t = await setup();
    const tidy = t.at();
    t.m.move('main.abs', '', [{ id: 'guest.ok', x: 60, y: 420 }, { id: 'kiosk.print', x: 330, y: 90 }]);
    await t.settle();
    const byHand = t.at();
    expect(byHand).not.toEqual(tidy);
    await t.m.arrangeAll('main.abs', '');
    await t.settle();
    expect(t.at()).toEqual(tidy);
    expect(t.state().status).toBe('arranged the page');
    t.m.undo();
    await t.settle();
    expect(t.at()).toEqual(byHand);
  });

  it('keeps a size set by hand and a loose arrow', async () => {
    const t = await setup();
    const p = t.view().nodes.find((n) => n.id === 'kiosk.print')!;
    t.m.resize('main.abs', '', 'kiosk.print', { x: p.x, y: p.y, width: 180, height: 90 });
    t.m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 10 }, target: { x: 90, y: 10 } });
    await t.settle();
    await t.m.arrangeAll('main.abs', '');
    await t.settle();
    expect(t.view().nodes.find((n) => n.id === 'kiosk.print')).toMatchObject({ width: 180, height: 90 });
    expect(t.view().arrows).toHaveLength(1);
  });

  it('centres a new step by its real size', async () => {
    const t = await setup();
    t.m.edit('main.abs', [{ op: 'addElement', parent: 'kiosk', id: 'big', kind: 'diamond', label: 'A rather long question?' }], { place: () => ({ view: '', moves: [{ id: 'kiosk.big', x: 0, y: 400, from: [{ id: 'kiosk', dx: 0 }] }] }) });
    await t.settle();
    const n = t.view().nodes.find((x) => x.id === 'kiosk.big')!;
    const lane = t.view().nodes.find((x) => x.id === 'kiosk')!;
    expect(Math.abs(n.x + n.width / 2 - lane.x - lane.width / 2)).toBeLessThanOrEqual(1);
  });
});
