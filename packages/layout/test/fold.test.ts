import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdit, buildProject, type Diagram, type EditOp } from '@abstractify/core';
import { readConfig } from '@abstractify/core/node';
import { applyIdDeltas, layoutDiagram, moveNodes, setBends, type Sidecar, type View, type ViewNode } from '../src/index.js';

/**
 * Opening and closing a container in place (ADR-0032): neighbours move aside
 * evenly, closing puts everything back, and the inside is remembered.
 */
const CORPUS = join(import.meta.dirname, '../../../corpus');

class Doc {
  sc!: Sidecar;
  d!: Diagram;
  constructor(public text: string, private file = 'a.abs', private more: { file: string; text: string }[] = [], private libraries: any[] = []) {}
  static corpus(name: string, file: string) {
    const dir = join(CORPUS, name);
    return new Doc(readFileSync(join(dir, file), 'utf8'), file, [{ file: 'modules.abs', text: readFileSync(join(dir, 'modules.abs'), 'utf8') }], readConfig(dir).libraries as any[]);
  }
  private project() {
    return { name: 'p', root: this.file, files: [{ file: this.file, text: this.text }, ...this.more], libraries: this.libraries };
  }
  async lay() {
    this.d = buildProject(this.project()).diagrams.find((d) => d.file === this.file)!;
    this.sc = (await layoutDiagram(this.d, this.sc)).sidecar;
    return this;
  }
  async edit(op: EditOp) {
    const r = applyEdit(this.project(), this.file, op);
    if (!r.ok) throw new Error(JSON.stringify(r));
    this.text = r.text;
    if (this.sc) this.sc = applyIdDeltas(this.sc, r.idDeltas, (r as any).connectionDeltas);
    return this.lay();
  }
  fold(path: string, value: boolean) {
    return this.edit({ op: 'setAttribute', path, key: 'collapsed', value });
  }
  move(id: string, dx: number, dy: number, view = '') {
    const n = this.at(id, view);
    this.sc = moveNodes(this.sc, view, [{ id, x: n.x + dx, y: n.y + dy }]);
  }
  view(id = ''): View {
    return this.sc.views[id]!.view;
  }
  at(id: string, view = ''): ViewNode {
    return this.view(view).nodes.find((n) => n.id === id)!;
  }
}

const rects = (v: View) => Object.fromEntries(v.nodes.map((n) => [n.id, [n.x, n.y, n.width, n.height]]));
const lines = (v: View) => Object.fromEntries(v.edges.map((e) => [e.id, e.points]));
const near = (a: Record<string, number[]>, b: Record<string, number[]>, ctx = '') => {
  expect(Object.keys(a).sort(), ctx).toEqual(Object.keys(b).sort());
  for (const k of Object.keys(a)) a[k]!.forEach((x, i) => expect(Math.abs(x - b[k]![i]!), `${ctx} ${k}[${i}] ${a[k]} vs ${b[k]}`).toBeLessThanOrEqual(1.5));
};
const noOverlaps = (v: View, ctx = '') => {
  for (const a of v.nodes) for (const b of v.nodes) {
    if (a.id >= b.id || a.parent !== b.parent) continue;
    const hit = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(hit, `${ctx}: ${a.id} overlaps ${b.id}`).toBe(false);
  }
  const by = new Map(v.nodes.map((n) => [n.id, n]));
  for (const n of v.nodes) {
    const p = n.parent && by.get(n.parent);
    if (p) expect(n.x >= p.x && n.y >= p.y && n.x + n.width <= p.x + p.width && n.y + n.height <= p.y + p.height, `${ctx}: ${n.id} inside ${p.id}`).toBe(true);
  }
};

/** A box with neighbours placed by hand on every side, inside an outer frame with a neighbour each way. */
const GRID = `outer = container "Outer" {
  box = container "Box" {
    collapsed: true
    a = rectangle "A"
    b = rectangle "B"
    c = rectangle "C"
    a -> b
    b -> c
  }
  above = rectangle "Above"
  right = rectangle "Right"
  right2 = rectangle "Right 2"
  below = rectangle "Below"
  corner = rectangle "Corner"
}
east = rectangle "East"
south = rectangle "South"
outer.above -> outer.box.a "in"
outer.box.c -> outer.below
outer.right -> outer.right2
outer.right -> east
`;
async function grid() {
  const t = await new Doc(GRID).lay();
  const put = (id: string, x: number, y: number) => (t.sc = moveNodes(t.sc, '', [{ id, x, y }]));
  // Far away first, so nothing is dropped onto something else for good.
  put('east', 1200, 100); put('south', 100, 1400);
  put('outer.box', 100, 300); put('outer.above', 100, 120); put('outer.right', 400, 300); put('outer.right2', 640, 340);
  put('outer.below', 100, 520); put('outer.corner', 400, 520);
  return t.edit({ op: 'setLabel', path: 'south', label: 'South!' });
}

describe('opening in place', () => {
  it('keeps the corner, moves what is right by the extra width and what is below by the extra height, evenly', async () => {
    const t = await grid();
    const was = t.view();
    const o = (id: string) => was.nodes.find((n) => n.id === id)!;
    await t.fold('outer.box', false);
    const box = t.at('outer.box');
    expect([box.role, box.x, box.y]).toEqual(['frame', o('outer.box').x, o('outer.box').y]);
    const dw = box.width - o('outer.box').width;
    const dh = box.height - o('outer.box').height;
    expect(dw).toBeGreaterThan(0);
    expect(dh).toBeGreaterThan(0);
    const by = (id: string) => [t.at(id).x - o(id).x, t.at(id).y - o(id).y];
    expect(by('outer.above')).toEqual([0, 0]);
    expect(by('outer.right')).toEqual([dw, 0]);
    expect(by('outer.right2')).toEqual([dw, 0]);
    expect(by('outer.below')).toEqual([0, dh]);
    expect(by('outer.corner')).toEqual([dw, dh]);
    // The frame around it grows by as much as its contents did, and pushes its own neighbours by that.
    const gw = t.at('outer').width - o('outer').width;
    const gh = t.at('outer').height - o('outer').height;
    expect([gw, gh]).toEqual([dw, dh]);
    expect(by('east')).toEqual([t.at('east').x - o('east').x, 0]);
    expect(by('east')[0]).toBe(gw);
    expect(by('south')).toEqual([0, gh]);
    noOverlaps(t.view());
  });

  it('closing puts every shape and line back, and the frames around it shrink back', async () => {
    const t = await grid();
    const was = t.view();
    await t.fold('outer.box', false);
    await t.fold('outer.box', true);
    expect(rects(t.view())).toEqual(rects(was));
    expect(lines(t.view())).toEqual(lines(was));
  });

  it('opening again looks the same, also after its inside was arranged by hand', async () => {
    const t = await grid();
    await t.fold('outer.box', false);
    t.move('outer.box.a', 40, 0);
    t.move('outer.box.c', 0, 60);
    const open = t.view();
    const pins = t.sc.views['']!.pinned;
    await t.fold('outer.box', true);
    await t.fold('outer.box', false);
    expect(rects(t.view())).toEqual(rects(open));
    expect(new Set(t.sc.views['']!.pinned)).toEqual(new Set(pins));
  });

  it('a shape moved while it is open keeps its new place; the others go back', async () => {
    const t = await grid();
    const was = rects(t.view());
    await t.fold('outer.box', false);
    t.move('outer.right2', 0, 30);
    t.move('outer.above', 25, 0);
    await t.fold('outer.box', true);
    const now = rects(t.view());
    expect(now['outer.right2']!.slice(0, 2)).toEqual([was['outer.right2']![0], was['outer.right2']![1]! + 30]);
    expect(now['outer.above']!.slice(0, 2)).toEqual([was['outer.above']![0]! + 25, was['outer.above']![1]]);
    for (const id of ['outer.box', 'outer.right', 'outer.below', 'outer.corner', 'east', 'south']) expect(now[id], id).toEqual(was[id]);
  });

  it('a line shaped by hand comes back with its shape', async () => {
    const t = await grid();
    const e = t.view().edges.find((x) => x.source === 'outer.right' && x.target === 'east')!;
    const [a, z] = [e.points[0]!, e.points.at(-1)!];
    t.sc = setBends(t.sc, '', e.id, [a, { x: a.x, y: 700 }, { x: z.x, y: 700 }, z]);
    const shaped = t.view().edges.find((x) => x.id === e.id)!;
    await t.fold('outer.box', false);
    await t.fold('outer.box', true);
    const back = t.view().edges.find((x) => x.id === e.id)!;
    expect(back.points).toEqual(shaped.points);
    expect(back.bends).toEqual(shaped.bends);
  });

  it('lines go around the opened box', async () => {
    const t = await grid();
    await t.edit({ op: 'connect', from: { path: 'outer.above' }, to: { path: 'outer.below' } });
    await t.fold('outer.box', false);
    const b = t.at('outer.box');
    for (const e of t.view().edges) {
      if (e.source.startsWith('outer.box') || e.target.startsWith('outer.box')) continue;
      e.points.forEach((p, i) => {
        const q = e.points[i - 1];
        if (!q) return;
        const hit = Math.max(p.x, q.x) > b.x + 1 && Math.min(p.x, q.x) < b.x + b.width - 1 && Math.max(p.y, q.y) > b.y + 1 && Math.min(p.y, q.y) < b.y + b.height - 1;
        expect(hit, e.id).toBe(false);
      });
    }
  });

  it('a box that was open from the start closes up evenly and opens again exactly', async () => {
    const t = await new Doc(GRID.replace('    collapsed: true\n', '')).lay();
    const open = t.view();
    await t.fold('outer.box', true);
    noOverlaps(t.view(), 'closed');
    expect(t.at('outer').width * t.at('outer').height).toBeLessThan(open.nodes.find((n) => n.id === 'outer')!.width * open.nodes.find((n) => n.id === 'outer')!.height);
    await t.fold('outer.box', false);
    near(rects(t.view()), rects(open));
  });

  it('follows a rename, and what was added or deleted while it was closed', async () => {
    const t = await grid();
    await t.fold('outer.box', false);
    t.move('outer.box.a', 40, 0);
    const a = [t.at('outer.box.a').x - t.at('outer.box').x, t.at('outer.box.a').y - t.at('outer.box').y];
    await t.fold('outer.box', true);
    await t.edit({ op: 'rename', path: 'outer.box', id: 'crate' } as any);
    await t.edit({ op: 'deleteElement', path: 'outer.crate.b' });
    await t.edit({ op: 'addElement', parent: 'outer.crate', id: 'n', kind: 'rectangle', label: 'N' });
    await t.fold('outer.crate', false);
    expect([t.at('outer.crate.a').x - t.at('outer.crate').x, t.at('outer.crate.a').y - t.at('outer.crate').y]).toEqual(a);
    expect(t.at('outer.crate.n')).toBeDefined();
    expect(t.at('outer.crate.b')).toBeUndefined();
    noOverlaps(t.view());
  });

  for (const [name, file] of [['irrigation', 'system.abs'], ['camera-pipeline', 'pipeline.abs']] as const) {
    it(`any order of opening and closing ends where it began, with nothing on top of anything (${name})`, async () => {
      const t = await Doc.corpus(name, file).lay();
      const all: string[] = [];
      const visit = (es: Diagram['elements']) => es.forEach((e) => { if (e.children.length && e.kind !== 'sequence' && !e.definition) all.push(e.path); if (!e.instanceOf) visit(e.children); });
      visit(t.d.elements);
      const state = new Map(t.view().nodes.filter((n) => n.role === 'frame' || (n.role === 'block' && all.includes(n.id))).map((n) => [n.id, n.role === 'frame']));
      expect(state.size).toBeGreaterThan(2);
      let seed = 11;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), (seed >> 8) % n);
      // Once through everything, so that every box has been laid out both ways.
      for (const [id, open] of state) { await t.fold(id, open); await t.fold(id, !open); }
      // One at a time: every line comes back as it was too.
      for (const [id, open] of state) {
        const was = lines(t.view());
        await t.fold(id, open);
        await t.fold(id, !open);
        expect(lines(t.view()), `${name} ${id}`).toEqual(was);
      }
      const start = rects(t.view());
      const now = new Map(state);
      for (let i = 0; i < 24; i++) {
        const ids = [...now.keys()].filter((id) => t.at(id));
        const id = ids[rnd(ids.length)]!;
        now.set(id, !now.get(id));
        await t.fold(id, !now.get(id));
        noOverlaps(t.view(), `${name} step ${i} ${id}`);
      }
      // Back, inside first.
      for (let round = 0; round < 3; round++) for (const [id, open] of [...state].reverse()) if (t.at(id) && now.get(id) !== open) { now.set(id, open); await t.fold(id, !open); }
      near(rects(t.view()), start, name);
    }, 60000);
  }
});
