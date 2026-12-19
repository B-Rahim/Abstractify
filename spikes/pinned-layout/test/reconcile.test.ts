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

/** The layout invariants from docs/design.md "Testing decisions". */
function checkView(prev: View, next: View, pinned: Set<string>, r: Awaited<ReturnType<typeof reconcile>>, ctx: string) {
  const before = new Map(prev.nodes.map((n) => [n.id, n]));
  const after = new Map(next.nodes.map((n) => [n.id, n]));
  for (const n of next.nodes) {
    const o = before.get(n.id);
    if (!o || o.parent !== n.parent) continue;
    // Pinned and kept nodes stay where they were, except that a node moves with
    // its nearest pushed ancestor frame (pins are relative to their frame).
    if (r.pushed.includes(n.id) && !pinned.has(n.id)) continue;
    let anc = n.parent;
    while (anc && !r.pushed.includes(anc)) anc = after.get(anc)?.parent;
    const shift = anc ? { x: after.get(anc)!.x - before.get(anc)!.x, y: after.get(anc)!.y - before.get(anc)!.y } : { x: 0, y: 0 };
    const near = (v: number) => Math.round(v * 10) / 10;
    expect({ id: n.id, x: near(n.x - shift.x), y: near(n.y - shift.y) }, ctx).toEqual({ id: n.id, x: near(o.x), y: near(o.y) });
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

describe('pinned + auto layout spike', () => {
  it('adding an element moves no pinned element and overlaps nothing (irrigation)', async () => {
    const L = loader('irrigation', 'system.abs');
    const views = await layoutAll(L.diagram(L.text));
    let t = applyEdit(L.file, L.text, { op: 'add', parent: 'node', id: 'temp', kind: 'sensor', label: 'Air temperature' }).text!;
    t = applyEdit(L.file, t, { op: 'connect', from: 'node.temp', to: 'node.mcu', label: 'I2C' }).text!;
    const d = L.diagram(t);
    for (const id of viewIds(d)) {
      const prev = views.get(id)!;
      const pinned = new Set(prev.nodes.map((n) => n.id));
      const r = await reconcile(prev, pinned, buildViewGraph(d, id), d.file);
      checkView(prev, r.view, pinned, r, `view ${id}`);
      if (id === '' || id === 'node') {
        expect(r.placed).toEqual(['node.temp']);
        const temp = r.view.nodes.find((n) => n.id === 'node.temp')!;
        const mcu = r.view.nodes.find((n) => n.id === 'node.mcu')!;
        // Placed next to what it connects to.
        expect(Math.hypot(temp.x - mcu.x, temp.y - mcu.y)).toBeLessThan(300);
      }
    }
  });

  it('a whole new container keeps its ELK arrangement and pushes unpinned siblings away', async () => {
    const L = loader('irrigation', 'system.abs');
    const prev = (await layoutAll(L.diagram(L.text))).get('')!;
    let t = L.text;
    const ops: Op[] = [
      { op: 'add', parent: '', id: 'ops', kind: 'container', label: 'Operations' },
      { op: 'add', parent: 'ops', id: 'alerts', kind: 'service', label: 'Alerting' },
      { op: 'add', parent: 'ops', id: 'pager', kind: 'service', label: 'Pager' },
      { op: 'connect', from: 'ops.alerts', to: 'ops.pager' },
      { op: 'connect', from: 'backend.rules', to: 'ops.alerts', label: 'alarms' },
    ];
    for (const op of ops) t = applyEdit(L.file, t, op).text!;
    const d = L.diagram(t);
    const pinned = new Set(prev.nodes.filter((n) => !n.parent).map((n) => n.id)); // only top level pinned
    const r = await reconcile(prev, pinned, buildViewGraph(d, ''), d.file);
    checkView(prev, r.view, pinned, r, 'top');
    expect(r.placed).toContain('ops');
  });

  it('growing a pinned frame pushes unpinned siblings, never pinned ones', async () => {
    const L = loader('irrigation', 'system.abs');
    const prev = (await layoutAll(L.diagram(L.text))).get('')!;
    let t = L.text;
    for (let i = 0; i < 6; i++) t = applyEdit(L.file, t, { op: 'add', parent: 'backend', id: `w${i}`, kind: 'service', label: `Worker ${i}` }).text!;
    for (let i = 0; i < 6; i++) t = applyEdit(L.file, t, { op: 'connect', from: 'backend.queue', to: `backend.w${i}` }).text!;
    const d = L.diagram(t);
    const pinned = new Set(['backend', 'node']);
    const r = await reconcile(prev, pinned, buildViewGraph(d, ''), d.file);
    checkView(prev, r.view, pinned, r, 'top');
    const b0 = prev.nodes.find((n) => n.id === 'backend')!;
    const b1 = r.view.nodes.find((n) => n.id === 'backend')!;
    expect(b1.width * b1.height).toBeGreaterThan(b0.width * b0.height);
  });

  for (const [name, file] of [['irrigation', 'system.abs'], ['camera-pipeline', 'pipeline.abs']] as const) {
    it(`random add/delete sequences with random pins keep every invariant (${name})`, async () => {
      const L = loader(name, file);
      let seed = 11;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
      let text = L.text;
      let d = L.diagram(text);
      let views = await layoutAll(d);
      let checked = 0;
      for (let step = 0; step < 30; step++) {
        const els = [...viewIds(d)].filter(Boolean);
        const all = d.elements.flatMap(function flat(e): string[] {
          return e.instanceOf ? [e.path] : [e.path, ...e.children.flatMap(flat)];
        });
        const plain = all.filter((p) => !d.elements.find((e) => e.path === p)?.instanceOf);
        const pick = <T,>(xs: T[]) => xs[rnd(xs.length)]!;
        const k = rnd(4);
        const id = `a${step}`;
        const parent = rnd(3) && els.length ? pick(els) : '';
        let ok = false;
        if (k < 3) {
          const r1 = applyEdit(L.file, text, { op: 'add', parent, id, kind: 'rectangle', label: `Added ${step}` }, { modules: L.modules });
          if (r1.text) {
            const r2 = applyEdit(L.file, r1.text, { op: 'connect', from: parent ? `${parent}.${id}` : id, to: pick(plain) });
            text = r2.text ?? r1.text;
            ok = true;
          }
        } else {
          const r = applyEdit(L.file, text, { op: 'delete', path: pick(all) });
          if (r.text) (text = r.text), (ok = true);
        }
        if (!ok) continue;
        d = L.diagram(text);
        const next = new Map<string, View>();
        for (const vid of viewIds(d)) {
          const prev = views.get(vid);
          const pinned = new Set((prev?.nodes ?? []).filter(() => rnd(2) === 0).map((n) => n.id));
          const r = await reconcile(prev, pinned, buildViewGraph(d, vid), d.file);
          if (prev) checkView(prev, r.view, pinned, r, `step ${step} view ${vid}`), checked++;
          next.set(vid, r.view);
        }
        views = next;
      }
      expect(checked).toBeGreaterThan(20);
    });
  }
});
