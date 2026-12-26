import type { View, ViewEdge } from '@abstractify/layout';
import { describe, expect, it } from 'vitest';
import type { Snapshot, WriteResult } from '../src/api';
import { clipOf, pastePlacement, type PasteAt } from '../src/clipboard';
import { EditorModel, type ModelState } from '../src/model';

// A copy keeps its drawing, and the originals keep theirs (ADR-0051).
const TEXT = `user = person "User"
web = container "Web" {
  collapsed: true
  page = rectangle "Page"
  store = rectangle "Store"
  page -> store "keeps"
}
api = container "API" {
  orders = rectangle "Orders"
  users = rectangle "Users"
  orders -> users "who"
}
db = cylinder "Database"
user -> web.page "opens"
web.store -> api.orders "asks"
web.store -> api.users "asks too"
api.orders -> db "reads"
api.orders -> db "writes"
db -> user "reports"
`;
const FLOW = `page: flowchart
a = oval "Start"
b = diamond "Ready?"
c = rectangle "Work"
d = oval "End"
a -> b
b -> c "yes"
c -> b "again"
b -> d "no"
`;

async function open(text: string) {
  let n = 0;
  const io = { write: async (): Promise<WriteResult> => ({ ok: true, version: `v${++n}` }) };
  const snap = { project: { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] }, versions: { 'main.abs': 'a' }, sidecars: {} } as unknown as Snapshot;
  let state: ModelState | undefined;
  const m = new EditorModel(snap, io, (s) => (state = s));
  const settle = async () => {
    for (let i = 0; i < 3; i++) (await m.flush(), await new Promise((r) => setTimeout(r, 10)));
  };
  await m.rebuild('loaded');
  await settle();
  const view = (id = ''): View => structuredClone(Object.values(state!.bundle.views).find((v) => v.id === id && v.diagram === 'main.abs')!);
  const paste = async (paths: string[], where: PasteAt, from = '', into = from) => {
    const r = m.copy('main.abs', paths);
    if (!r.ok) throw new Error(r.error);
    const clip = clipOf(r.text, 'main.abs', view(from), r.roots, m.drawing('main.abs', from, paths));
    const done = m.edit('main.abs', [{ op: 'paste', parent: into, text: r.text }], { place: (res) => pastePlacement(clip, r.text, 'main.abs', into, res.pasted ?? {}, where) });
    if (!done.ok) throw new Error(done.error);
    await settle();
    return Object.fromEntries(Object.entries(r.roots).map(([path, id]) => [path, done.pasted![id]!]));
  };
  return { m, view, paste, settle };
}

const top = (v: View) => v.nodes.filter((n) => !n.parent && n.element).map((n) => n.element!);
const lines = (v: View) => Object.fromEntries(v.edges.map((e) => [e.id, [e.points, e.labelBox, e.sourceAnchor, e.targetAnchor, e.bends]]));
const boxes = (v: View) => Object.fromEntries(v.nodes.map((n) => [n.id, [n.x, n.y, n.width, n.height, n.ports.map((p) => [p.x, p.y, p.side])]]));

/** Every copied box and line is where its original is, moved by the same amount. */
function sameDrawing(before: View, after: View, to: Record<string, string>) {
  const name = (id: string) => {
    const r = Object.keys(to).find((k) => id === k || id.startsWith(k + '.'));
    return r === undefined ? undefined : to[r] + id.slice(r.length);
  };
  const box = (id: string) => after.nodes.find((n) => n.id === id)!;
  const [first] = Object.keys(to);
  const o = before.nodes.find((n) => n.id === first)!;
  const [dx, dy] = [box(to[first!]!).x - o.x, box(to[first!]!).y - o.y];
  for (const n of before.nodes) {
    const id = name(n.id);
    if (!id) continue;
    expect([id, box(id).x - dx, box(id).y - dy, box(id).width, box(id).height]).toEqual([id, n.x, n.y, n.width, n.height]);
  }
  const shape = (e: ViewEdge, x: number, y: number) => JSON.stringify([e.label, e.points.map((p) => [p.x - x, p.y - y]), e.labelBox && [e.labelBox.x - x, e.labelBox.y - y]]);
  const copies = after.edges.filter((e) => Object.values(to).some((t) => e.source === t || e.source.startsWith(t + '.'))).map((e) => shape(e, dx, dy));
  const originals = before.edges.filter((e) => name(e.source) && name(e.target)).map((e) => shape(e, 0, 0));
  expect(copies.sort()).toEqual(originals.sort());
  return { dx, dy };
}

describe('a pasted copy', () => {
  for (const [what, text] of [['a page with open and closed boxes', TEXT], ['a flowchart', FLOW]] as const)
    for (const [how, where] of [['beside the originals', { offset: 20 }], ['at the pointer', { at: { x: 2000, y: 400 } }]] as const)
      it(`of ${what}, ${how}, is drawn like the original, which stays as it was`, async () => {
        const p = await open(text);
        const before = p.view();
        const to = await p.paste(top(before), where);
        const after = p.view();
        const { dx, dy } = sameDrawing(before, after, to);
        if ('offset' in where) expect([dx, dy]).toEqual([20, 20]);
        expect(boxes(after)).toMatchObject(boxes(before));
        expect(lines(after)).toMatchObject(lines(before));
      });

  it('duplicated and then dragged to a free place still looks like the original, which has not changed', async () => {
    const p = await open(TEXT);
    const before = p.view();
    const to = await p.paste(top(before), { offset: 20 });
    const now = p.view();
    p.m.move('main.abs', '', Object.values(to).map((id) => { const n = now.nodes.find((x) => x.id === id)!; return { id, x: n.x + 1500, y: n.y + 40 }; }));
    await p.settle();
    sameDrawing(before, p.view(), to);
    expect(boxes(p.view())).toMatchObject(boxes(before));
    expect(lines(p.view())).toMatchObject(lines(before));
  });

  it('of whole lanes goes after the last lane, and the others stay', async () => {
    const p = await open('page: flowchart\none = lane "One" {\n  a = rectangle "A"\n  b = rectangle "B"\n  a -> b "next"\n}\ntwo = lane "Two" {\n  c = rectangle "C"\n}\none.b -> two.c "over"\n');
    const before = p.view();
    const to = await p.paste(['one', 'two'], { offset: 20 });
    const after = p.view();
    sameDrawing(before, after, to);
    expect(boxes(after)).toMatchObject(boxes(before));
    expect(lines(after)).toMatchObject(lines(before));
  });

  it('of some boxes has the lines between them, and the inside of a closed one as it was', async () => {
    const p = await open(TEXT);
    p.m.move('main.abs', 'web', [{ id: 'web.store', x: 400, y: 300 }]);
    await p.settle();
    const [before, inside] = [p.view(), p.view('web')];
    const to = await p.paste(['web', 'api'], { offset: 20 });
    sameDrawing(before, p.view(), to);
    const at = (v: View, id: string) => v.nodes.find((n) => n.id === id)!;
    const copy = p.view(to.web);
    expect(at(copy, `${to.web}.store`).x - at(copy, `${to.web}.page`).x).toBe(at(inside, 'web.store').x - at(inside, 'web.page').x);
    expect(at(copy, `${to.web}.store`).y - at(copy, `${to.web}.page`).y).toBe(at(inside, 'web.store').y - at(inside, 'web.page').y);
  });

  it('keeps a size and a line shape made by hand, and stays put at the next edit', async () => {
    const p = await open(TEXT);
    p.m.resize('main.abs', '', 'db', { ...p.view().nodes.find((n) => n.id === 'db')!, width: 260, height: 120 });
    await p.settle();
    const e = p.view().edges.find((x) => x.label === 'reports')!;
    p.m.bend('main.abs', '', e.id, [{ x: 900, y: 500 }, { x: 900, y: 40 }]);
    await p.settle();
    const before = p.view();
    const to = await p.paste(top(before), { at: { x: 2500, y: 400 } });
    sameDrawing(before, p.view(), to);
    p.m.edit('main.abs', [{ op: 'paste', parent: '', text: 'extra = rectangle "Extra"' }]);
    await p.settle();
    sameDrawing(before, p.view(), to);
  });

  it('inside a frame makes it grow, and undo takes all of it back', async () => {
    const p = await open(TEXT);
    const before = p.view('api');
    const to = await p.paste(['api.orders', 'api.users'], { offset: 20 }, 'api');
    sameDrawing(before, p.view('api'), to);
    p.m.undo();
    await p.settle();
    expect(boxes(p.view('api'))).toEqual(boxes(before));
    expect(lines(p.view('api'))).toEqual(lines(before));
  });

  it('twice, and a copy of a copy, keep the drawing too', async () => {
    const p = await open(TEXT);
    const before = p.view();
    const one = await p.paste(top(before), { offset: 20 });
    const two = await p.paste(Object.values(one), { offset: 40 });
    const chain = Object.fromEntries(Object.entries(one).map(([k, v]) => [k, two[v]!]));
    sameDrawing(before, p.view(), chain);
  });
});
