import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdit, buildProject, type Diagram, type EditOp, type ProjectInput } from '@abstractify/core';
import { builtinLibraries, readConfig } from '@abstractify/core/node';
import { applyIdDeltas, buildViewGraph, layoutDiagram, moveNodes, relayoutView, viewIds, type Sidecar, type View } from '../src/index.js';
import { layoutGraph } from '../src/elk.js';
import { measureView } from '../src/measure-view.js';
import { reconcile, type ReconcileResult } from '../src/reconcile.js';

const CORPUS = join(import.meta.dirname, '../../../corpus');

/** A corpus diagram that edits can be applied to. */
function fixture(name: string, file: string) {
  const dir = join(CORPUS, name);
  const cfg = readConfig(dir);
  const modules = readFileSync(join(dir, 'modules.abs'), 'utf8');
  const project = (text: string): ProjectInput => ({
    name: cfg.name,
    root: file,
    files: [{ file, text }, { file: 'modules.abs', text: modules }],
    libraries: cfg.libraries,
    builtinLibraries: builtinLibraries(),
  });
  const diagram = (text: string): Diagram => {
    const p = buildProject(project(text));
    expect(p.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    return p.diagrams.find((d) => d.file === file)!;
  };
  /** Applies an edit; undefined when core refuses it. */
  const edit = (text: string, op: EditOp) => {
    const r = applyEdit(project(text), file, op);
    return r.ok ? r : undefined;
  };
  return { text: readFileSync(join(dir, file), 'utf8'), diagram, edit };
}

const irrigation = () => fixture('irrigation', 'system.abs');
const pipeline = () => fixture('camera-pipeline', 'pipeline.abs');

type R = { x: number; y: number; width: number; height: number };
const hit = (a: R, b: R) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function segmentHits(a: { x: number; y: number }, b: { x: number; y: number }, r: R): boolean {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return x1 > r.x + 0.5 && x0 < r.x + r.width - 0.5 && y1 > r.y + 0.5 && y0 < r.y + r.height - 0.5;
}

/** The layout invariants (docs/design.md "Testing decisions"), plus: new routes cross no node. */
function checkView(prev: View, next: View, pinned: Set<string>, r: ReconcileResult, ctx: string) {
  const before = new Map(prev.nodes.map((n) => [n.id, n]));
  const after = new Map(next.nodes.map((n) => [n.id, n]));
  for (const n of next.nodes) {
    const o = before.get(n.id);
    if (!o || o.parent !== n.parent) continue;
    // Kept nodes stay where they were, except that a node moves with its
    // nearest pushed ancestor frame (pins are relative to their frame).
    if (r.pushed.includes(n.id) && !pinned.has(n.id)) continue;
    let anc = n.parent;
    while (anc && !r.pushed.includes(anc)) anc = after.get(anc)?.parent;
    const shift = anc ? { x: after.get(anc)!.x - before.get(anc)!.x, y: after.get(anc)!.y - before.get(anc)!.y } : { x: 0, y: 0 };
    expect({ id: n.id, x: Math.round(n.x - shift.x), y: Math.round(n.y - shift.y) }, ctx).toEqual({ id: n.id, x: Math.round(o.x), y: Math.round(o.y) });
  }
  const conflict = new Set(r.conflicts.map(([a, b]) => `${a}|${b}`));
  const byParent = new Map<string | undefined, View['nodes']>();
  for (const n of next.nodes) byParent.set(n.parent, [...(byParent.get(n.parent) ?? []), n]);
  for (const [parent, kids] of byParent) {
    for (const a of kids) {
      for (const b of kids) if (a.id < b.id && !conflict.has(`${a.id}|${b.id}`)) expect(hit(a, b), `${a.id} overlaps ${b.id}\n${ctx}`).toBe(false);
      if (parent) {
        const f = after.get(parent)!;
        expect(a.x >= f.x && a.y >= f.y && a.x + a.width <= f.x + f.width && a.y + a.height <= f.y + f.height, `${a.id} outside ${parent}\n${ctx}`).toBe(true);
      }
      expect(a.x >= 0 && a.y >= 0, `${a.id} has negative coordinates\n${ctx}`).toBe(true);
      expect(a.x + a.width <= next.width && a.y + a.height <= next.height, `${a.id} outside the view size\n${ctx}`).toBe(true);
    }
  }
  // Routes that were drawn again avoid every node that is not an end or around an end.
  const old = new Map(prev.edges.map((e) => [e.id, e]));
  for (const e of next.edges) {
    if (JSON.stringify(old.get(e.id)?.points) === JSON.stringify(e.points)) continue;
    const around = new Set<string>([e.source, e.target]);
    for (const end of [e.source, e.target]) for (let p = after.get(end)?.parent; p; p = after.get(p)?.parent) around.add(p);
    const inside = (n: View['nodes'][number]) => {
      for (let p = n.parent; p; p = after.get(p)?.parent) if (p === e.source || p === e.target) return true;
      return false;
    };
    for (const n of next.nodes) {
      if (around.has(n.id) || inside(n)) continue;
      for (let i = 1; i < e.points.length; i++) expect(segmentHits(e.points[i - 1]!, e.points[i]!, n), `${e.id} crosses ${n.id}\n${ctx}`).toBe(false);
    }
  }
}

async function layoutAll(d: Diagram): Promise<Map<string, View>> {
  const out = new Map<string, View>();
  for (const id of viewIds(d)) out.set(id, await layoutGraph(buildViewGraph(d, id), d.file));
  return out;
}

async function reconcileAll(prevViews: Map<string, View>, d: Diagram, pins: (v: View) => Set<string>, ctx = '') {
  const out = new Map<string, { prev?: View; r: ReconcileResult }>();
  for (const id of viewIds(d)) {
    const prev = prevViews.get(id);
    const g = buildViewGraph(d, id);
    const fresh = (prev && measureView(g, d.file, prev)) || (await layoutGraph(g, d.file));
    if (!prev) {
      out.set(id, { r: { view: fresh, placed: [], pushed: [], conflicts: [] } });
      continue;
    }
    const pinned = pins(prev);
    const r = reconcile(prev, pinned, g, fresh);
    checkView(prev, r.view, pinned, r, `${ctx} view ${id}`);
    out.set(id, { prev, r });
  }
  return out;
}

const all = (v: View) => new Set(v.nodes.map((n) => n.id));
const node = (v: View, id: string) => v.nodes.find((n) => n.id === id)!;

describe('reconcile', () => {
  it('adding an element moves nothing and places it next to what it connects to', async () => {
    const F = irrigation();
    const views = await layoutAll(F.diagram(F.text));
    let t = F.edit(F.text, { op: 'addElement', parent: 'node', id: 'temp', kind: 'sensor', label: 'Air temperature' })!.text;
    t = F.edit(t, { op: 'connect', from: { path: 'node.temp' }, to: { path: 'node.mcu' }, label: 'I2C' })!.text;
    const res = await reconcileAll(views, F.diagram(t), all);
    for (const id of ['', 'node']) {
      const { r } = res.get(id)!;
      expect(r.placed).toEqual(['node.temp']);
      const temp = node(r.view, 'node.temp');
      const mcu = node(r.view, 'node.mcu');
      expect(Math.hypot(temp.x - mcu.x, temp.y - mcu.y)).toBeLessThan(300);
    }
  });

  it('no edit, everything pinned: nothing moves, grows or is routed again', async () => {
    const F = irrigation();
    const d = F.diagram(F.text);
    const views = await layoutAll(d);
    // ELK's fractional coordinates are rounded once, by the first reconcile.
    const once = new Map([...(await reconcileAll(views, d, all))].map(([k, v]) => [k, v.r.view]));
    for (const [id, { r }] of await reconcileAll(once, d, all)) {
      expect(r.placed).toEqual([]);
      expect(r.pushed).toEqual([]);
      expect(r.view, `view ${id}`).toEqual(once.get(id));
    }
  });

  it('new top-level nodes never get negative coordinates', async () => {
    const F = irrigation();
    const views = await layoutAll(F.diagram(F.text));
    const top = views.get('')!;
    const first = top.nodes.filter((n) => !n.parent).sort((a, b) => a.y + a.x - (b.y + b.x))[0]!;
    let t = F.text;
    for (let i = 0; i < 4; i++) t = F.edit(t, { op: 'addElement', parent: '', id: `src${i}`, kind: 'person', label: `Source ${i}` })!.text;
    // Incoming neighbours prefer "above" and "left" of the top-left node.
    for (let i = 0; i < 4; i++) t = F.edit(t, { op: 'connect', from: { path: `src${i}` }, to: { path: first.id } })!.text;
    await reconcileAll(views, F.diagram(t), all); // checkView asserts non-negative and inside the view size
  });

  it('ports of a kept node stay on their side', async () => {
    const F = irrigation();
    const views = await layoutAll(F.diagram(F.text));
    let t = F.text;
    for (const op of [
      { op: 'addElement', parent: '', id: 'm1', kind: 'rectangle', label: 'M1' },
      { op: 'addElement', parent: '', id: 'm2', kind: 'rectangle', label: 'M2' },
      { op: 'connect', from: { path: 'm1' }, to: { path: 'node.mcu' } },
      { op: 'connect', from: { path: 'backend.gateway' }, to: { path: 'm2' } },
      { op: 'connect', from: { path: 'm2' }, to: { path: 'farmer' } },
    ] as EditOp[]) t = F.edit(t, op)!.text;
    for (const { prev, r } of (await reconcileAll(views, F.diagram(t), all)).values()) {
      const before = new Map(prev!.nodes.map((n) => [n.id, n]));
      for (const n of r.view.nodes) for (const p of n.ports) {
        const q = before.get(n.id)?.ports.find((x) => x.id === p.id);
        if (q) expect(`${n.id}.${p.id} ${p.side}`).toBe(`${n.id}.${p.id} ${q.side}`);
      }
    }
  });

  it('growing a pinned frame pushes unpinned siblings, never pinned ones', async () => {
    const F = irrigation();
    const views = await layoutAll(F.diagram(F.text));
    let t = F.text;
    for (let i = 0; i < 6; i++) t = F.edit(t, { op: 'addElement', parent: 'backend', id: `w${i}`, kind: 'service', label: `Worker ${i}` })!.text;
    for (let i = 0; i < 6; i++) t = F.edit(t, { op: 'connect', from: { path: 'backend.queue' }, to: { path: `backend.w${i}` } })!.text;
    const res = await reconcileAll(views, F.diagram(t), () => new Set(['backend', 'node']));
    const { prev, r } = res.get('')!;
    const b0 = node(prev!, 'backend');
    const b1 = node(r.view, 'backend');
    expect(b1.width * b1.height).toBeGreaterThan(b0.width * b0.height);
    expect(r.pushed).not.toContain('node');
  });

  for (const [name, F] of [['irrigation', irrigation], ['camera-pipeline', pipeline]] as const) {
    it(`random edits with random pins keep every invariant (${name})`, async () => {
      const L = F();
      let seed = 7;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
      const pick = <T,>(xs: T[]) => xs[rnd(xs.length)]!;
      let text = L.text;
      let d = L.diagram(text);
      let views = await layoutAll(d);
      let applied = 0;
      for (let step = 0; step < 30; step++) {
        const frames = viewIds(d).filter(Boolean);
        const flat = d.elements.flatMap(function f(e): string[] {
          return e.instanceOf ? [e.path] : [e.path, ...e.children.flatMap(f)];
        });
        const k = rnd(6);
        const op: EditOp =
          k < 2 ? { op: 'addElement', parent: rnd(4) && frames.length ? pick(frames) : '', id: `z${step}`, kind: rnd(3) ? 'rectangle' : 'container', label: `Z ${step}` }
          : k === 2 ? { op: 'connect', from: { path: pick(flat) }, to: { path: pick(flat) } }
          : k === 3 ? { op: 'move', path: pick(flat), parent: rnd(2) && frames.length ? pick(frames) : '' }
          : k === 4 ? { op: 'deleteElement', path: pick(flat) }
          : { op: 'setAttribute', path: pick(flat), key: 'collapsed', value: rnd(2) === 0 };
        const r = L.edit(text, op);
        if (!r || !r.changed) continue;
        text = r.text;
        d = L.diagram(text);
        applied++;
        const res = await reconcileAll(views, d, (v) => new Set(v.nodes.filter(() => rnd(3) > 0).map((n) => n.id)), `${name} step ${step} ${JSON.stringify(op)}`);
        views = new Map([...res].map(([id, x]) => [id, x.r.view]));
      }
      expect(applied).toBeGreaterThan(15);
    }, 240000);
  }
});

describe('sizes without ELK', () => {
  it('measured sizes match what ELK gives, for every node', async () => {
    for (const F of [irrigation, pipeline]) {
      const L = F();
      const d = L.diagram(L.text);
      for (const id of viewIds(d)) {
        const g = buildViewGraph(d, id);
        const elk = await layoutGraph(g, d.file);
        const m = measureView(g, d.file, elk)!;
        expect(m, `view ${id}`).toBeDefined();
        const sizes = (v: View) => v.nodes.filter((n) => n.role !== 'frame').map((n) => [n.id, n.width, n.height, n.ports.map((p) => p.id)]);
        expect(sizes(m), `view ${id}`).toEqual(sizes(elk));
        expect(m.edges.map((e) => [e.id, e.labelBox?.width]), `view ${id}`).toEqual(elk.edges.map((e) => [e.id, e.labelBox?.width]));
      }
    }
  });

  it('adding an element, a connection or a label needs no ELK; a new container with children does', async () => {
    const F = irrigation();
    const d0 = F.diagram(F.text);
    const prev = await layoutGraph(buildViewGraph(d0, ''), d0.file);
    let t = F.edit(F.text, { op: 'addElement', parent: 'node', id: 'temp', kind: 'sensor', label: 'Air temperature' })!.text;
    t = F.edit(t, { op: 'connect', from: { path: 'node.temp' }, to: { path: 'farmer' }, label: 'alerts' })!.text;
    t = F.edit(t, { op: 'setLabel', path: 'farmer', label: 'Farmer on duty' })!.text;
    expect(measureView(buildViewGraph(F.diagram(t), ''), 'system.abs', prev)).toBeDefined();
    t = F.edit(t, { op: 'addElement', parent: '', id: 'ops', kind: 'container' })!.text;
    t = F.edit(t, { op: 'addElement', parent: 'ops', id: 'pager', kind: 'service' })!.text;
    expect(measureView(buildViewGraph(F.diagram(t), ''), 'system.abs', prev)).toBeUndefined();
  });

  it('an edit is reconciled fast', async () => {
    const F = pipeline();
    let sc = (await layoutDiagram(F.diagram(F.text))).sidecar;
    let t = F.text;
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      t = F.edit(t, { op: 'addElement', parent: 'soc.cpu', id: `w${i}`, kind: 'service', label: `Worker ${i}` })!.text;
      t = F.edit(t, { op: 'connect', from: { path: `soc.cpu.w${i}` }, to: { path: 'hmi' } })!.text;
      const d = F.diagram(t);
      const t0 = performance.now();
      sc = (await layoutDiagram(d, sc)).sidecar;
      times.push(performance.now() - t0);
    }
    console.log(`reconcile per edit (camera-pipeline, all views): ${times.map((x) => x.toFixed(0)).join(', ')} ms`);
    expect(Math.min(...times)).toBeLessThan(100);
  });
});

describe('sidecar', () => {
  it('reads a version 1 sidecar and reconciles from it', async () => {
    const F = irrigation();
    const first = await layoutDiagram(F.diagram(F.text));
    const v1 = { version: 1 as const, views: Object.fromEntries(Object.entries(first.sidecar.views).map(([k, v]) => [k, { hash: v.hash, view: v.view }])) };
    const t = F.edit(F.text, { op: 'addElement', parent: '', id: 'extra', kind: 'rectangle' })!.text;
    const next = await layoutDiagram(F.diagram(t), v1);
    expect(next.sidecar.version).toBe(2);
    const top = next.views.find((v) => v.id === '')!;
    const farmer0 = node(first.views.find((v) => v.id === '')!, 'farmer');
    expect({ x: node(top, 'farmer').x, y: node(top, 'farmer').y }).toEqual({ x: Math.round(farmer0.x), y: Math.round(farmer0.y) });
    expect(top.nodes.some((n) => n.id === 'extra')).toBe(true);
  });

  it('an unchanged structure reuses the stored view as is', async () => {
    const F = irrigation();
    const d = F.diagram(F.text);
    const first = await layoutDiagram(d);
    const again = await layoutDiagram(d, first.sidecar);
    expect(again.relaidOut).toEqual([]);
    expect(again.sidecar).toEqual(first.sidecar);
  });

  it('a dragged node is pinned, stays put after edits, and its edges are routed around nodes', async () => {
    const F = irrigation();
    const d = F.diagram(F.text);
    let sc = (await layoutDiagram(d)).sidecar;
    const top = sc.views['']!.view;
    const farmer = node(top, 'farmer');
    sc = moveNodes(sc, '', [{ id: 'farmer', x: farmer.x + 200, y: farmer.y + 40 }]);
    const moved = node(sc.views['']!.view, 'farmer');
    expect({ x: moved.x, y: moved.y }).toEqual({ x: Math.round(farmer.x + 200), y: Math.round(farmer.y + 40) });
    expect(sc.views['']!.pinned).toEqual(['farmer']);
    const touching = sc.views['']!.view.edges.filter((e) => e.source === 'farmer' || e.target === 'farmer');
    expect(touching.length).toBeGreaterThan(0);
    for (const e of touching) {
      // The route starts or ends on the farmer's new border.
      const end = e.source === 'farmer' ? e.points[0]! : e.points[e.points.length - 1]!;
      const onBorder = (end.x === moved.x || end.x === moved.x + moved.width) && end.y >= moved.y && end.y <= moved.y + moved.height
        || (end.y === moved.y || end.y === moved.y + moved.height) && end.x >= moved.x && end.x <= moved.x + moved.width;
      expect(onBorder, `${e.id} ends at ${JSON.stringify(end)}`).toBe(true);
      for (const n of sc.views['']!.view.nodes) {
        if (n.id === e.source || n.id === e.target || n.role === 'frame') continue;
        for (let i = 1; i < e.points.length; i++) expect(segmentHits(e.points[i - 1]!, e.points[i]!, n), `${e.id} crosses ${n.id}`).toBe(false);
      }
    }
    // An edit elsewhere keeps the dragged position.
    const t = F.edit(F.text, { op: 'addElement', parent: '', id: 'extra', kind: 'rectangle' })!.text;
    const next = await layoutDiagram(F.diagram(t), sc);
    expect({ x: node(next.views[0]!, 'farmer').x, y: node(next.views[0]!, 'farmer').y }).toEqual({ x: moved.x, y: moved.y });
    expect(next.sidecar.views['']!.pinned).toEqual(['farmer']);
  });

  it('dragging a frame moves its children and keeps their routes', async () => {
    const F = irrigation();
    let sc = (await layoutDiagram(F.diagram(F.text))).sidecar;
    const v0 = sc.views['']!.view;
    const frame = v0.nodes.find((n) => n.role === 'frame')!;
    const inner = v0.edges.find((e) => node(v0, e.source).parent === frame.id && node(v0, e.target).parent === frame.id)!;
    sc = moveNodes(sc, '', [{ id: frame.id, x: frame.x + 50, y: frame.y + 30 }]);
    const v1 = sc.views['']!.view;
    for (const k of v0.nodes.filter((n) => n.parent === frame.id)) expect([node(v1, k.id).x, node(v1, k.id).y]).toEqual([k.x + 50, k.y + 30]);
    expect(v1.edges.find((e) => e.id === inner.id)!.points).toEqual(inner.points.map((p) => ({ x: p.x + 50, y: p.y + 30 })));
  });

  it('a node dragged past its frame grows the frame', async () => {
    const F = irrigation();
    let sc = (await layoutDiagram(F.diagram(F.text))).sidecar;
    const v0 = sc.views['']!.view;
    const frame = v0.nodes.find((n) => n.role === 'frame')!;
    const kid = v0.nodes.find((n) => n.parent === frame.id)!;
    sc = moveNodes(sc, '', [{ id: kid.id, x: frame.x + frame.width + 100, y: kid.y }]);
    const f1 = node(sc.views['']!.view, frame.id);
    const k1 = node(sc.views['']!.view, kid.id);
    expect(f1.x + f1.width).toBeGreaterThanOrEqual(k1.x + k1.width);
    expect([f1.x, f1.y]).toEqual([frame.x, frame.y]);
  });

  it('renamed and moved elements keep their place and pins through applyIdDeltas', async () => {
    const F = irrigation();
    let sc = (await layoutDiagram(F.diagram(F.text))).sidecar;
    const backend = node(sc.views['']!.view, 'backend');
    sc = moveNodes(sc, '', [{ id: 'backend', x: backend.x + 60, y: backend.y }]);
    const before = node(sc.views['']!.view, 'backend');
    const kids = sc.views['']!.view.nodes.filter((n) => n.parent === 'backend');
    const r = F.edit(F.text, { op: 'rename', path: 'backend', id: 'cloud' })!;
    sc = applyIdDeltas(sc, r.idDeltas, r.connectionDeltas);
    expect(Object.keys(sc.views)).toContain('cloud');
    const next = await layoutDiagram(F.diagram(r.text), sc);
    const top = next.views.find((v) => v.id === '')!;
    expect({ x: node(top, 'cloud').x, y: node(top, 'cloud').y }).toEqual({ x: before.x, y: before.y });
    for (const k of kids) {
      const n = node(top, 'cloud' + k.id.slice('backend'.length));
      expect([n.x, n.y]).toEqual([k.x, k.y]);
    }
    expect(next.sidecar.views['']!.pinned).toEqual(['cloud']);
    expect(next.relaidOut).toContain('');
  });

  it('re-layout forgets pins', async () => {
    const F = irrigation();
    const d = F.diagram(F.text);
    let sc: Sidecar = (await layoutDiagram(d)).sidecar;
    const farmer = node(sc.views['']!.view, 'farmer');
    sc = moveNodes(sc, '', [{ id: 'farmer', x: farmer.x + 300, y: farmer.y }]);
    sc = await relayoutView(d, sc, '');
    expect(sc.views['']!.pinned).toBeUndefined();
    expect(node(sc.views['']!.view, 'farmer').x).toBe(farmer.x);
  });
});
