// Adversarial cases from the independent review of the M2 prototypes (2026-12-19).
// `it.fails` marks confirmed findings kept as evidence: BUG = fix in the real
// implementation (M2 slices 1 and 2), LIMIT = accepted prototype gap. When a fix
// lands, the test starts passing, `it.fails` then fails, and the marker is removed.
// Independent review: adversarial cases for the pinned + auto layout spike.
// "BUG:" tests are expected to fail and document a real defect; "LIMIT:" fail
// but are acceptable spike limitations; the rest should pass.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProject, type Diagram } from '@abstractify/core';
import { builtinLibraries, readConfig } from '@abstractify/core/node';
import { buildViewGraph, viewIds, type View } from '@abstractify/layout';
import { layoutGraph } from '../../../packages/layout/src/elk.js';
import { applyEdit, type Op } from '../../dsl-sync/src/edit.js';
import { reconcile } from '../src/reconcile.js';

const CORPUS = join(__dirname, '../../../corpus');

function loader(name: string, file: string) {
  const dir = join(CORPUS, name);
  const cfg = readConfig(dir);
  const modules = readFileSync(join(dir, 'modules.abs'), 'utf8');
  const text = readFileSync(join(dir, file), 'utf8');
  const diagram = (t: string): Diagram => {
    const p = buildProject({ name: cfg.name, root: file, files: [{ file, text: t }, { file: 'modules.abs', text: modules }], libraries: cfg.libraries, builtinLibraries: builtinLibraries() });
    expect(p.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    return p.diagrams.find((d) => d.file === file)!;
  };
  const modules_ = [...modules.matchAll(/^module\s+(\w+)/gm)].map((m) => m[1]!);
  return { file, text, diagram, modules: modules_ };
}

type Rect = { x: number; y: number; width: number; height: number };
const hit = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function checkView(prev: View, next: View, pinned: Set<string>, r: Awaited<ReturnType<typeof reconcile>>, ctx: string) {
  const before = new Map(prev.nodes.map((n) => [n.id, n]));
  const after = new Map(next.nodes.map((n) => [n.id, n]));
  for (const n of next.nodes) {
    const o = before.get(n.id);
    if (!o || o.parent !== n.parent) continue;
    if (r.pushed.includes(n.id) && !pinned.has(n.id)) continue;
    let anc = n.parent;
    while (anc && !r.pushed.includes(anc)) anc = after.get(anc)?.parent;
    const shift = anc ? { x: after.get(anc)!.x - before.get(anc)!.x, y: after.get(anc)!.y - before.get(anc)!.y } : { x: 0, y: 0 };
    const near = (v: number) => Math.round(v * 10) / 10;
    expect({ id: n.id, x: near(n.x - shift.x), y: near(n.y - shift.y) }, ctx).toEqual({ id: n.id, x: near(o.x), y: near(o.y) });
    if (n.role === 'frame' && o.role === 'frame') expect(n.width >= o.width && n.height >= o.height, `${n.id} shrank\n${ctx}`).toBe(true);
  }
  const conflict = new Set(r.conflicts.map(([a, b]) => `${a}|${b}`));
  const byParent = new Map<string | undefined, typeof next.nodes>();
  for (const n of next.nodes) byParent.set(n.parent, [...(byParent.get(n.parent) ?? []), n]);
  for (const [parent, kids] of byParent) {
    for (const a of kids) {
      for (const b of kids) {
        if (a.id < b.id && !conflict.has(`${a.id}|${b.id}`)) expect(hit(a, b), `${a.id} overlaps ${b.id}\n${ctx}`).toBe(false);
      }
      if (parent) {
        const f = after.get(parent)!;
        expect(a.x >= f.x && a.y >= f.y && a.x + a.width <= f.x + f.width && a.y + a.height <= f.y + f.height, `${a.id} outside ${parent}\n${ctx}`).toBe(true);
      }
    }
  }
}

async function layoutAll(d: Diagram): Promise<Map<string, View>> {
  const out = new Map<string, View>();
  for (const id of viewIds(d)) out.set(id, await layoutGraph(buildViewGraph(d, id), d.file));
  return out;
}

const L = loader('irrigation', 'system.abs');

/** Apply ops, reconcile every view with the given pin policy, check invariants. */
async function scenario(ops: Op[], pin: (v: View) => Set<string>, start = L.text) {
  const views = await layoutAll(L.diagram(start));
  let t = start;
  for (const op of ops) {
    const r = applyEdit(L.file, t, op, { modules: L.modules });
    expect(r.error, JSON.stringify(op)).toBeUndefined();
    t = r.text!;
  }
  const d = L.diagram(t);
  const results = new Map<string, { prev?: View; r: Awaited<ReturnType<typeof reconcile>>; pinned: Set<string> }>();
  for (const id of viewIds(d)) {
    const prev = views.get(id);
    const pinned = prev ? pin(prev) : new Set<string>();
    const r = await reconcile(prev, pinned, buildViewGraph(d, id), d.file);
    if (prev) checkView(prev, r.view, pinned, r, `view ${id}`);
    results.set(id, { prev, r, pinned });
  }
  return results;
}

const all = (v: View) => new Set(v.nodes.map((n) => n.id));

describe('review: reconcile', () => {
  it.fails('BUG (minor): no edit, everything pinned: a frame still grows by 0.1px (rounded child positions vs exact padding); routes are kept', async () => {
    const res = await scenario([], all);
    for (const { prev, r } of res.values()) {
      expect(r.placed).toEqual([]);
      expect(r.pushed).toEqual([]);
      const rerouted = r.view.edges.filter((e, i) => JSON.stringify(e.points) !== JSON.stringify(prev!.edges[i]!.points)).map((e) => e.id);
      const grown = r.view.nodes.filter((n, i) => n.width !== prev!.nodes[i]!.width || n.height !== prev!.nodes[i]!.height).map((n) => n.id);
      expect({ view: r.view.id, grown, rerouted }).toEqual({ view: r.view.id, grown: [], rerouted: [] });
    }
  });

  it('passes: deterministic', async () => {
    const ops: Op[] = [{ op: 'add', parent: 'backend', id: 'w', kind: 'service' }, { op: 'connect', from: 'backend.w', to: 'backend.db' }];
    const a = await scenario(ops, all);
    const b = await scenario(ops, all);
    expect(JSON.stringify(a.get('')!.r.view)).toBe(JSON.stringify(b.get('')!.r.view));
  });

  it('passes: leaf turns into a frame while pinned (child added into pinned farmer and node.mcu)', async () => {
    await scenario(
      [
        { op: 'add', parent: 'farmer', id: 'phone', kind: 'rectangle', label: 'Phone' },
        { op: 'add', parent: 'node.mcu', id: 'core', kind: 'rectangle', label: 'Core' },
        { op: 'connect', from: 'node.mcu.core', to: 'node.valve' },
      ],
      all,
    );
  });

  it('passes: expanding a pinned collapsed container (node.pwr)', async () => {
    await scenario([{ op: 'unset', path: 'node.pwr', key: 'collapsed' }], all);
  });

  it('passes: collapsing a pinned frame (backend)', async () => {
    await scenario([{ op: 'set', path: 'backend', key: 'collapsed', value: 'true' }], all);
  });

  it('passes: removed nodes, including a whole pinned frame', async () => {
    await scenario([{ op: 'delete', path: 'node' }, { op: 'delete', path: 'backend.queue' }, { op: 'delete', path: 'farmer' }], all);
  });

  it('passes: node moved to another frame is placed as new', async () => {
    const res = await scenario([{ op: 'move', path: 'backend.api', parent: 'node' }], all);
    expect(res.get('')!.r.placed).toContain('node.api');
  });

  it('passes: deeply nested new containers connected to pinned nodes', async () => {
    const ops: Op[] = [
      { op: 'add', parent: 'backend', id: 'ops', kind: 'container', label: 'Ops' },
      { op: 'add', parent: 'backend.ops', id: 'l2', kind: 'container', label: 'L2' },
      { op: 'add', parent: 'backend.ops.l2', id: 'l3', kind: 'container', label: 'L3' },
      { op: 'add', parent: 'backend.ops.l2.l3', id: 'leaf', kind: 'service', label: 'Deep leaf' },
      { op: 'add', parent: 'backend.ops.l2.l3', id: 'leaf2', kind: 'service', label: 'Deep leaf 2' },
      { op: 'connect', from: 'backend.ops.l2.l3.leaf', to: 'backend.db' },
      { op: 'connect', from: 'weather', to: 'backend.ops.l2.l3.leaf2' },
      { op: 'connect', from: 'node.mcu', to: 'backend.ops.l2.l3.leaf2' },
    ];
    await scenario(ops, all);
  });

  it('passes: new nodes whose only neighbours are outside their frame, everything pinned', async () => {
    const ops: Op[] = [];
    for (let i = 0; i < 8; i++) ops.push({ op: 'add', parent: 'node', id: `s${i}`, kind: 'sensor', label: `Sensor ${i}` }, { op: 'connect', from: `node.s${i}`, to: 'backend.api' });
    await scenario(ops, all);
  });

  it('passes: drill-in view gains new stubs and inner nodes', async () => {
    const res = await scenario(
      [
        { op: 'add', parent: 'node', id: 'gps', kind: 'sensor', label: 'GPS' },
        { op: 'connect', from: 'node.gps', to: 'backend.db' },
        { op: 'connect', from: 'farmer', to: 'node.valve' },
        { op: 'connect', from: 'node.soil', to: 'weather' },
      ],
      all,
    );
    expect(res.get('node')!.r.placed.some((p) => p.startsWith('stub:'))).toBe(true);
  });

  it('passes: pinned node grows (much longer label) next to pinned neighbours: overlap is reported as a conflict', async () => {
    const src = L.text.replace('"Soil moisture"', '"Soil moisture sensor with a very very very long descriptive label"');
    const res = await scenario([], all, L.text);
    void res;
    const views = await layoutAll(L.diagram(L.text));
    const d = L.diagram(src);
    for (const id of viewIds(d)) {
      const prev = views.get(id)!;
      const r = await reconcile(prev, all(prev), buildViewGraph(d, id), d.file);
      checkView(prev, r.view, all(prev), r, `view ${id}`);
    }
  });

  it.fails('BUG: new top-level nodes may get negative coordinates (view size ignores them)', async () => {
    const ops: Op[] = [];
    for (let i = 0; i < 4; i++) ops.push({ op: 'add', parent: '', id: `src${i}`, kind: 'person', label: `Source ${i}` });
    // Incoming neighbours prefer "above" and "left" of their target: the top-left nodes.
    const top = (await layoutAll(L.diagram(L.text))).get('')!;
    const roots = top.nodes.filter((n) => !n.parent).sort((a, b) => a.y + a.x - (b.y + b.x));
    for (let i = 0; i < 4; i++) ops.push({ op: 'connect', from: `src${i}`, to: roots[0]!.id });
    const res = await scenario(ops, all);
    for (const n of res.get('')!.r.view.nodes) expect({ id: n.id, x: n.x >= 0, y: n.y >= 0 }).toEqual({ id: n.id, x: true, y: true });
  });

  it('passes (none observed here; FREE port constraints make it possible): ports of a pinned node can jump to another side (taken from the fresh ELK layout)', async () => {
    // Edits that change the global flow around the radio module instance.
    const ops: Op[] = [
      { op: 'add', parent: '', id: 'm1', kind: 'rectangle', label: 'M1' },
      { op: 'add', parent: '', id: 'm2', kind: 'rectangle', label: 'M2' },
      { op: 'connect', from: 'm1', to: 'node.mcu' },
      { op: 'connect', from: 'backend.gateway', to: 'm2' },
      { op: 'connect', from: 'm2', to: 'farmer' },
      { op: 'connect', from: 'farmer', to: 'node.valve' },
    ];
    const res = await scenario(ops, all);
    const moved: string[] = [];
    for (const { prev, r, pinned } of res.values()) {
      if (!prev) continue;
      const pb = new Map(prev.nodes.map((n) => [n.id, n]));
      for (const n of r.view.nodes) {
        const o = pb.get(n.id);
        if (!o || !pinned.has(n.id) || r.pushed.includes(n.id)) continue;
        for (const p of n.ports) {
          const q = o.ports.find((x) => x.id === p.id);
          if (q && (q.side !== p.side || Math.abs(q.x - p.x) > 1 || Math.abs(q.y - p.y) > 1)) moved.push(`${r.view.id}:${n.id}.${p.id} ${q.side}->${p.side}`);
        }
      }
    }
    expect(moved).toEqual([]);
  });

  it('random edits with ALL nodes pinned keep every invariant (irrigation + camera-pipeline)', async () => {
    for (const [name, file] of [['irrigation', 'system.abs'], ['camera-pipeline', 'pipeline.abs']] as const) {
      const LL = loader(name, file);
      let seed = 5;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
      let text = LL.text;
      let d = LL.diagram(text);
      let views = await layoutAll(d);
      for (let step = 0; step < 25; step++) {
        const frames = [...viewIds(d)].filter(Boolean);
        const flat = d.elements.flatMap(function f(e): string[] {
          return e.instanceOf ? [e.path] : [e.path, ...e.children.flatMap(f)];
        });
        const pick = <T,>(xs: T[]) => xs[rnd(xs.length)]!;
        const k = rnd(5);
        let op: Op;
        if (k < 2) op = { op: 'add', parent: rnd(4) && frames.length ? pick(frames) : '', id: `z${step}`, kind: rnd(3) ? 'rectangle' : 'container', label: `Z ${step}` };
        else if (k === 2) op = { op: 'connect', from: pick(flat), to: pick(flat) };
        else if (k === 3) op = { op: 'move', path: pick(flat), parent: rnd(2) && frames.length ? pick(frames) : '' };
        else op = { op: 'set', path: pick(flat), key: 'collapsed', value: rnd(2) ? 'true' : 'false' };
        const r = applyEdit(LL.file, text, op, { modules: LL.modules });
        if (!r.text) continue;
        let dd: Diagram;
        try {
          dd = LL.diagram(r.text);
        } catch {
          continue; // the edit made a semantic error (e.g. connect to a module part); skip
        }
        text = r.text;
        d = dd;
        const next = new Map<string, View>();
        for (const vid of viewIds(d)) {
          const prev = views.get(vid);
          const pinned = prev ? all(prev) : new Set<string>();
          const rr = await reconcile(prev, pinned, buildViewGraph(d, vid), d.file);
          if (prev) checkView(prev, rr.view, pinned, rr, `${name} step ${step} ${JSON.stringify(op)} view ${vid}`);
          next.set(vid, rr.view);
        }
        views = next;
      }
    }
  }, 240000);
});
