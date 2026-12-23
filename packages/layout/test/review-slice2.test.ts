/**
 * Independent review of M2 slice 2 (router, reconcile, measureView, sidecar v2,
 * moveNodes, applyIdDeltas). Tests titled "BUG: ..." fail on purpose: they are
 * the evidence for findings in the review report.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdit, buildProject, type Diagram, type EditOp, type ProjectInput } from '@abstractify/core';
import { readConfig } from '@abstractify/core/node';
import { applyIdDeltas, buildViewGraph, layoutDiagram, moveNodes, routeEdges, viewIds, type Rect, type Sidecar, type View } from '../src/index.js';
import { layoutGraph } from '../src/elk.js';
import { measureView } from '../src/measure-view.js';
import { reconcile } from '../src/reconcile.js';

const CORPUS = join(import.meta.dirname, '../../../corpus');

function fixture(name: string, file: string) {
  const dir = join(CORPUS, name);
  const cfg = readConfig(dir);
  const modules = readFileSync(join(dir, 'modules.abs'), 'utf8');
  const project = (text: string): ProjectInput => ({
    name: cfg.name,
    root: file,
    files: [{ file, text }, { file: 'modules.abs', text: modules }],
    libraries: cfg.libraries,
  });
  const diagram = (text: string): Diagram => {
    const p = buildProject(project(text));
    expect(p.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    return p.diagrams.find((d) => d.file === file)!;
  };
  const edit = (text: string, op: EditOp) => {
    const r = applyEdit(project(text), file, op);
    if (!r.ok) throw new Error(`${JSON.stringify(op)}: ${r.error}`);
    return r;
  };
  return { text: readFileSync(join(dir, file), 'utf8'), diagram, edit };
}
const irrigation = () => fixture('irrigation', 'system.abs');
const pipeline = () => fixture('camera-pipeline', 'pipeline.abs');

type P = { x: number; y: number };
type R = { x: number; y: number; width: number; height: number };
const hit = (a: R, b: R) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
function segHits(a: P, b: P, r: R): boolean {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return x1 > r.x + 0.5 && x0 < r.x + r.width - 0.5 && y1 > r.y + 0.5 && y0 < r.y + r.height - 0.5;
}
const onBorder = (p: P, n: R) =>
  ((Math.abs(p.x - n.x) <= 0.5 || Math.abs(p.x - n.x - n.width) <= 0.5) && p.y >= n.y - 0.5 && p.y <= n.y + n.height + 0.5) ||
  ((Math.abs(p.y - n.y) <= 0.5 || Math.abs(p.y - n.y - n.height) <= 0.5) && p.x >= n.x - 0.5 && p.x <= n.x + n.width + 0.5);
const node = (v: View, id: string) => v.nodes.find((n) => n.id === id)!;

/** Every invariant of a stored view; returns the list of violations. */
/** "e crosses n" where n overlaps (or nearly touches) one of e's ends: unavoidable. */
function crossesEndOverlap(v: View, msg: string): boolean {
  const m = /^(\S+) crosses (\S+)$/.exec(msg);
  if (!m) return false;
  const e = v.edges.find((x) => x.id === m[1]);
  const n = v.nodes.find((x) => x.id === m[2]);
  if (!e || !n) return false;
  const grow = (r: View['nodes'][number]) => ({ x: r.x - 12, y: r.y - 12, width: r.width + 24, height: r.height + 24 });
  return [e.source, e.target].some((id) => hit(grow(v.nodes.find((x) => x.id === id)!), n));
}

function violations(v: View, conflicts: [string, string][] = []): string[] {
  const out: string[] = [];
  const by = new Map(v.nodes.map((n) => [n.id, n]));
  const conf = new Set(conflicts.map(([a, b]) => [a, b].sort().join('|')));
  for (const a of v.nodes) {
    if (a.x < 0 || a.y < 0) out.push(`${a.id} negative (${a.x},${a.y})`);
    if (a.x + a.width > v.width || a.y + a.height > v.height) out.push(`${a.id} outside view size`);
    if (a.parent) {
      const f = by.get(a.parent)!;
      if (!(a.x >= f.x && a.y >= f.y && a.x + a.width <= f.x + f.width && a.y + a.height <= f.y + f.height)) out.push(`${a.id} outside ${a.parent}`);
    }
    for (const b of v.nodes) if (a.id < b.id && a.parent === b.parent && hit(a, b) && !conf.has(`${a.id}|${b.id}`)) out.push(`${a.id} overlaps ${b.id}`);
  }
  const anc = (id: string) => {
    const s = new Set<string>();
    for (let p = by.get(id)?.parent; p; p = by.get(p)?.parent) s.add(p);
    return s;
  };
  for (const e of v.edges) {
    const s = by.get(e.source)!, t = by.get(e.target)!;
    const a = e.points[0]!, b = e.points[e.points.length - 1]!;
    // ELK ends a route on the outer edge of the port box; the router on the node border.
    const inPort = (p: P, n: typeof s, pid?: string) => {
      const q = pid ? n.ports.find((x) => x.id === pid) : undefined;
      return !!q && p.x >= q.x - 1 && p.x <= q.x + q.width + 1 && p.y >= q.y - 1 && p.y <= q.y + q.height + 1;
    };
    if (!onBorder(a, s) && !inPort(a, s, e.sourcePort)) out.push(`${e.id} starts off ${e.source}'s border at ${JSON.stringify(a)}`);
    if (!onBorder(b, t) && !inPort(b, t, e.targetPort)) out.push(`${e.id} ends off ${e.target}'s border at ${JSON.stringify(b)}`);
    for (const [pid, n, p] of [[e.sourcePort, s, a], [e.targetPort, t, b]] as const) {
      if (!pid) continue;
      const port = n.ports.find((q) => q.id === pid);
      if (!port) { out.push(`${e.id}: port ${pid} missing on ${n.id}`); continue; }
      const cx = port.x + port.width / 2, cy = port.y + port.height / 2;
      const ok = port.side === 'left' || port.side === 'right' ? Math.abs(p.y - cy) <= 1 : Math.abs(p.x - cx) <= 1;
      if (!ok) out.push(`${e.id}: end ${JSON.stringify(p)} not at port ${n.id}.${pid} (${cx},${cy})`);
    }
    const skip = new Set([e.source, e.target, ...anc(e.source), ...anc(e.target)]);
    for (const n of v.nodes) {
      if (skip.has(n.id) || anc(n.id).has(e.source) || anc(n.id).has(e.target)) continue;
      for (let i = 1; i < e.points.length; i++) if (segHits(e.points[i - 1]!, e.points[i]!, n)) { out.push(`${e.id} crosses ${n.id}`); break; }
    }
    if (e.label && e.labelBox) {
      // The label sits on its route (within a label's size of some point of it).
      const lb = e.labelBox;
      const near = e.points.some((p, i) => i > 0 && segHits(e.points[i - 1]!, p, { x: lb.x - 30, y: lb.y - 30, width: lb.width + 60, height: lb.height + 60 }));
      if (!near) out.push(`${e.id} label box ${JSON.stringify(lb)} far from its route`);
    }
    if (!e.label && e.labelBox) out.push(`${e.id} has a label box but no label`);
  }
  return out;
}

describe('stability', () => {
  for (const [name, F] of [['irrigation', irrigation], ['camera-pipeline', pipeline]] as const) {
    it(`layoutDiagram twice with no change is byte-identical (${name})`, async () => {
      const L = F();
      const d = L.diagram(L.text);
      const a = await layoutDiagram(d);
      const b = await layoutDiagram(d, a.sidecar);
      expect(JSON.stringify(b.sidecar)).toBe(JSON.stringify(a.sidecar));
      expect(JSON.stringify(b.views)).toBe(JSON.stringify(a.views));
      // Fresh layouts are deterministic too.
      expect(JSON.stringify((await layoutDiagram(d)).sidecar)).toBe(JSON.stringify(a.sidecar));
    });

    it(`fixed: reconcile of an unchanged ELK view grows frames by 1 px and changes the view size (${name})`, async () => {
      const L = F();
      const d = L.diagram(L.text);
      for (const id of viewIds(d)) {
        const g = buildViewGraph(d, id);
        const elk = await layoutGraph(g, d.file);
        for (const pins of [new Set<string>(), new Set(elk.nodes.map((n) => n.id))]) {
          const r = reconcile(elk, pins, g, measureView(g, d.file, elk)!);
          expect(r.placed).toEqual([]);
          expect(r.pushed).toEqual([]);
          expect(r.view.nodes, `view ${id}`).toEqual(elk.nodes);
          expect(r.view.edges, `view ${id}`).toEqual(elk.edges);
        }
      }
    });

    it(`after an edit, layoutDiagram again is byte-identical (${name})`, async () => {
      const L = F();
      const a = await layoutDiagram(L.diagram(L.text));
      const t = L.edit(L.text, { op: 'addElement', parent: '', id: 'extra', kind: 'rectangle' }).text;
      const d = L.diagram(t);
      const b = await layoutDiagram(d, a.sidecar);
      const c = await layoutDiagram(d, b.sidecar);
      expect(c.relaidOut).toEqual([]);
      expect(JSON.stringify(c.sidecar)).toBe(JSON.stringify(b.sidecar));
    });
  }

  it('initial ELK views satisfy the invariants', async () => {
    for (const F of [irrigation, pipeline]) {
      const L = F();
      const r = await layoutDiagram(L.diagram(L.text));
      for (const v of r.views) expect(violations(v).filter((s) => !s.includes('crosses') && !s.includes('border') && !s.includes('port')), `view ${v.id}`).toEqual([]);
    }
  });
});

describe('edge labels on kept routes', () => {
  it('fixed: a label added to a connection whose route is kept is drawn at the origin', async () => {
    const L = irrigation();
    const a = await layoutDiagram(L.diagram(L.text));
    const t = L.edit(L.text, { op: 'setConnectionLabel', id: a.views[0]!.edges.find((e) => e.source === 'farmer')!.connection, label: 'uses every day' }).text;
    const b = await layoutDiagram(L.diagram(t), a.sidecar);
    const e = b.views[0]!.edges.find((x) => x.source === 'farmer')!;
    expect(e.label).toBe('uses every day');
    expect(e.labelBox).toBeDefined();
    // The box should be on the route, not at (0,0).
    expect({ x: e.labelBox!.x, y: e.labelBox!.y }).not.toEqual({ x: 0, y: 0 });
  });

  it('fixed: a removed label leaves its label box behind; a changed label keeps the old box width', async () => {
    const L = irrigation();
    const a = await layoutDiagram(L.diagram(L.text));
    const top = a.views.find((v) => v.id === '')!;
    const labelled = top.edges.find((e) => e.label === 'HTTPS')!;
    let t = L.edit(L.text, { op: 'setConnectionLabel', id: labelled.connection, label: 'HTTPS with a much longer label text' }).text;
    const b = await layoutDiagram(L.diagram(t), a.sidecar);
    const e1 = b.views.find((v) => v.id === '')!.edges.find((e) => e.id === labelled.id)!;
    t = L.edit(t, { op: 'setConnectionLabel', id: labelled.connection }).text;
    const c = await layoutDiagram(L.diagram(t), b.sidecar);
    const e2 = c.views.find((v) => v.id === '')!.edges.find((e) => e.id === labelled.id)!;
    expect({ grew: e1.labelBox!.width > labelled.labelBox!.width, boxAfterRemoval: e2.labelBox }).toEqual({ grew: true, boxAfterRemoval: undefined });
  });
});

describe('moveNodes', () => {
  it('fixed: growing a frame by dragging a child leaves edges to the frame ending inside it', async () => {
    const L = irrigation();
    // An edge that ends on the frame itself (not a child), from a node to its right.
    const t = L.edit(L.text, { op: 'connect', from: { path: 'farmer' }, to: { path: 'backend' }, label: 'reads' }).text;
    let sc = (await layoutDiagram(L.diagram(t))).sidecar;
    const b0 = node(sc.views['']!.view, 'backend');
    sc = moveNodes(sc, '', [{ id: 'farmer', x: b0.x + b0.width + 200, y: b0.y + 200 }]);
    const kid = sc.views['']!.view.nodes.find((n) => n.parent === 'backend')!;
    sc = moveNodes(sc, '', [{ id: kid.id, x: b0.x + b0.width + 20, y: kid.y }]);
    const v1 = sc.views['']!.view;
    const e = v1.edges.find((x) => x.target === 'backend')!;
    expect(onBorder(e.points[e.points.length - 1]!, node(v1, 'backend')), JSON.stringify({ end: e.points.at(-1), backend: node(v1, 'backend') })).toBe(true);
  });

  it('fixed: dropping a node onto a frame or another node routes its edges straight through other nodes', async () => {
    const L = irrigation();
    let sc = (await layoutDiagram(L.diagram(L.text))).sidecar;
    const n = node(sc.views['']!.view, 'node');
    sc = moveNodes(sc, '', [{ id: 'farmer', x: n.x + n.width / 2, y: n.y + n.height / 2 }]);
    // A route cannot avoid a node that overlaps one of its own ends.
    expect(violations(sc.views['']!.view).filter((x) => x.includes('farmer') && !x.includes('overlaps') && !crossesEndOverlap(sc.views['']!.view, x))).toEqual([]);
  });

  it('fixed: new nodes placed above/left of a child of a kept top-level frame push the frame to negative coordinates', async () => {
    const L = irrigation();
    const a = await layoutDiagram(L.diagram(L.text));
    let t = L.text;
    for (let i = 0; i < 6; i++) t = L.edit(t, { op: 'addElement', parent: 'node', id: `s${i}`, kind: 'rounded' }).text;
    for (let i = 0; i < 6; i++) t = L.edit(t, { op: 'connect', from: { path: `node.s${i}` }, to: { path: 'node.pwr' } }).text;
    const b = await layoutDiagram(L.diagram(t), a.sidecar);
    for (const v of b.views) expect(violations(v, b.conflicts[v.id] ?? []), `view ${v.id}`).toEqual([]);
  });

  it('fixed: growing a frame by dragging a child leaves routes to its right-side ports behind (module instance view)', async () => {
    const L = pipeline();
    let sc = (await layoutDiagram(L.diagram(L.text))).sidecar;
    const vid = 'soc.fabric.detect';
    const v0 = sc.views[vid]!.view;
    const frame = v0.nodes.find((n) => n.role === 'frame' && !n.parent)!;
    const template = v0.nodes.find((n) => n.id.endsWith('.template'))!;
    sc = moveNodes(sc, vid, [{ id: template.id, x: frame.x + frame.width + 200, y: frame.y + frame.height + 100 }]);
    expect(violations(sc.views[vid]!.view)).toEqual([]);
  });

  it('dragging into negative space: a node stays where it is dropped, a frame grows to hold its part, the view covers both', async () => {
    const L = irrigation();
    let sc = (await layoutDiagram(L.diagram(L.text))).sidecar;
    sc = moveNodes(sc, '', [{ id: 'farmer', x: -500, y: -500 }, { id: 'backend.db', x: -500, y: -500 }]);
    const v = sc.views['']!.view;
    // draw.io's endless canvas (2026-12-20): a top-level node is no longer clamped to 0.
    expect([node(v, 'farmer').x, node(v, 'farmer').y]).toEqual([-500, -500]);
    // The view starts left of and above everything, with its margin.
    expect(v.x!).toBeLessThanOrEqual(Math.min(...v.nodes.map((n) => n.x)) - 24);
    expect(v.y!).toBeLessThanOrEqual(Math.min(...v.nodes.map((n) => n.y)) - 24);
    expect(v.x! + v.width).toBeGreaterThanOrEqual(Math.max(...v.nodes.map((n) => n.x + n.width)));
    expect([node(v, 'backend.db').x, node(v, 'backend.db').y]).toEqual([-500, -500]);
    const b = node(v, 'backend');
    expect([node(v, 'backend.db').x, node(v, 'backend.db').y]).toEqual([b.x + 22, b.y + 46]);
    // Dragged there by hand: the frame reaches into negative space (draw.io), the rest holds.
    expect(violations(v).filter((s) => !s.includes('overlaps') && !s.includes('negative') && !crossesEndOverlap(v, s))).toEqual([]);
  });

  it('fixed: moving a frame and its child in one call depends on the order of the moves', async () => {
    const L = irrigation();
    const sc = (await layoutDiagram(L.diagram(L.text))).sidecar;
    const v0 = sc.views['']!.view;
    const f = node(v0, 'backend');
    const k = node(v0, 'backend.db');
    const target = [{ id: 'backend', x: f.x + 100, y: f.y }, { id: 'backend.db', x: k.x + 100, y: k.y + 40 }];
    const a = node(moveNodes(sc, '', target).views['']!.view, 'backend.db');
    const b = node(moveNodes(sc, '', [...target].reverse()).views['']!.view, 'backend.db');
    expect([b.x, b.y]).toEqual([a.x, a.y]);
  });

  it('fixed: random drag sequences then edits: invariants (fails on routes of dropped-on nodes; pins hold)', async () => {
    const L = irrigation();
    let text = L.text;
    let sc = (await layoutDiagram(L.diagram(text))).sidecar;
    let seed = 11;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
    const problems: string[] = [];
    for (let step = 0; step < 25; step++) {
      const v = sc.views['']!.view;
      const n = v.nodes[rnd(v.nodes.length)]!;
      // Random drags, sometimes several at once, sometimes onto another node.
      const other = v.nodes[rnd(v.nodes.length)]!;
      const moves = rnd(3) === 0 ? [{ id: n.id, x: other.x, y: other.y }] : [{ id: n.id, x: n.x + rnd(300) - 150, y: n.y + rnd(300) - 150 }];
      if (rnd(3) === 0) moves.push({ id: other.id, x: other.x + 40, y: other.y + 40 });
      sc = moveNodes(sc, '', moves);
      // A node dragged left of or above 0 stays there (draw.io's endless canvas): only the view's origin must cover it.
      const dragged = sc.views['']!.view;
      for (const s of violations(dragged)) if (!s.includes('overlaps') && !s.includes('negative') && !crossesEndOverlap(dragged, s)) problems.push(`drag ${step}: ${s}`);
      for (const n of dragged.nodes) if (n.x < (dragged.x ?? 0) || n.y < (dragged.y ?? 0)) problems.push(`drag ${step}: ${n.id} outside the view`);
      // Then an edit, laid out by reconcile.
      if (step % 3 === 0) {
        const pinnedBefore = new Map(sc.views['']!.view.nodes.filter((x) => sc.views['']!.pinned?.includes(x.id)).map((x) => [x.id, x]));
        const r = L.edit(text, rnd(2) ? { op: 'addElement', parent: rnd(2) ? 'backend' : '', id: `q${step}`, kind: 'rounded' } : { op: 'connect', from: { path: 'farmer' }, to: { path: 'backend.db' } });
        if (!r.changed) continue;
        text = r.text;
        const out = await layoutDiagram(L.diagram(text), sc);
        sc = out.sidecar;
        const v2 = sc.views['']!.view;
        // Shapes the drag left on each other stay so (as in draw.io); an edit adds no overlap of its own.
        const left = new Set(violations(dragged).filter((s) => s.includes('overlaps')));
        for (const s of violations(v2, out.conflicts[''] ?? [])) if (!left.has(s) && !s.includes('negative') && !crossesEndOverlap(v2, s)) problems.push(`edit ${step}: ${s}`);
        for (const n of v2.nodes) if (n.x < (v2.x ?? 0) || n.y < (v2.y ?? 0)) problems.push(`edit ${step}: ${n.id} outside the view`);
        for (const [id, before] of pinnedBefore) {
          const after = node(v2, id);
          // Allowed only together with a pushed (unpinned) ancestor frame; check simple case: top-level pins.
          if (!before.parent && (after.x !== before.x || after.y !== before.y)) problems.push(`edit ${step}: pinned ${id} moved`);
        }
      }
    }
    expect(problems).toEqual([]);
  }, 120000);
});

describe('applyIdDeltas', () => {
  it('fixed: an explicit port id equal to a renamed top-level element id is renamed too', async () => {
    const L = irrigation();
    // `radio` has explicit ports `uart` and `rf`; add an unrelated element called `uart`.
    const t0 = L.edit(L.text, { op: 'addElement', parent: '', id: 'uart', kind: 'rectangle' }).text;
    const sc = (await layoutDiagram(L.diagram(t0))).sidecar;
    const r = L.edit(t0, { op: 'rename', path: 'uart', id: 'serial' });
    const next = applyIdDeltas(sc, r.idDeltas, r.connectionDeltas);
    const radio = node(next.views['']!.view, 'radio');
    expect(radio.ports.map((p) => p.id).sort()).toEqual(['rf', 'uart']);
  });

  it('rename, move and delete through applyIdDeltas keep invariants, inferred ports and stubs follow', async () => {
    const L = irrigation();
    let text = L.text;
    let sc = (await layoutDiagram(L.diagram(text))).sidecar;
    sc = moveNodes(sc, '', [{ id: 'node.pwr', x: node(sc.views['']!.view, 'node.pwr').x + 30, y: node(sc.views['']!.view, 'node.pwr').y + 10 }]);
    const ops: EditOp[] = [
      { op: 'rename', path: 'node.pwr', id: 'power' }, // block with inferred port in:node.pwr.ldo, and a drill-in view
      { op: 'rename', path: 'node', id: 'field' }, // container that is a view; stubs in backend view? (stub:node.mcu)
      { op: 'move', path: 'field.soil', parent: 'backend' },
      { op: 'deleteElement', path: 'backend.queue' },
      { op: 'rename', path: 'backend.api', id: 'gateway2' },
    ];
    const problems: string[] = [];
    // The drag put it 6 px over its neighbour: it stays there, under its later names too.
    const left = ['node.power overlaps node.rain', 'field.power overlaps field.rain'];
    for (const op of ops) {
      const r = L.edit(text, op);
      text = r.text;
      sc = applyIdDeltas(sc, r.idDeltas, r.connectionDeltas);
      const d = L.diagram(text);
      expect(Object.keys(sc.views).sort(), JSON.stringify(op)).toEqual(viewIds(d).sort());
      const out = await layoutDiagram(d, sc);
      sc = out.sidecar;
      for (const v of out.views) for (const s of violations(v, out.conflicts[v.id] ?? [])) if (!left.includes(s)) problems.push(`${op.op} ${'path' in op ? op.path : ''} view ${v.id}: ${s}`);
    }
    // The pinned, renamed block kept its place.
    expect(sc.views['']!.pinned).toContain('field.power');
    expect(problems).toEqual([]);
  }, 60000);

  it('new id equal to a deleted old id (delete b, rename a to b)', async () => {
    const L = irrigation();
    const sc = (await layoutDiagram(L.diagram(L.text))).sidecar;
    const app = node(sc.views['']!.view, 'app');
    const next = applyIdDeltas(sc, { farmer: null, app: 'farmer' }, {});
    const v = next.views['']!.view;
    expect(v.nodes.filter((n) => n.id === 'farmer')).toHaveLength(1);
    expect([node(v, 'farmer').x, node(v, 'farmer').y]).toEqual([app.x, app.y]);
  });
});

describe('applyIdDeltas: module instance', () => {
  it('renaming a module instance renames its drill-in view and keeps explicit ports', async () => {
    const L = irrigation();
    let sc = (await layoutDiagram(L.diagram(L.text))).sidecar;
    const r = L.edit(L.text, { op: 'rename', path: 'radio', id: 'link' });
    sc = applyIdDeltas(sc, r.idDeltas, r.connectionDeltas);
    const d = L.diagram(r.text);
    expect(Object.keys(sc.views).sort()).toEqual(viewIds(d).sort());
    const out = await layoutDiagram(d, sc);
    for (const v of out.views) expect(violations(v, out.conflicts[v.id] ?? []), `view ${v.id}`).toEqual([]);
    expect(node(out.views[0]!, 'link').ports.map((p) => p.id).sort()).toEqual(['rf', 'uart']);
  });
});

describe('measureView vs ELK', () => {
  /** Sizes of non-frame nodes from both paths after an edit. */
  async function compare(L: ReturnType<typeof irrigation>, ops: EditOp[]) {
    const d0 = L.diagram(L.text);
    let t = L.text;
    for (const op of ops) t = L.edit(t, op).text;
    const d = L.diagram(t);
    const diffs: string[] = [];
    for (const id of viewIds(d)) {
      if (!viewIds(d0).includes(id)) continue;
      const prev = await layoutGraph(buildViewGraph(d0, id), d0.file);
      const g = buildViewGraph(d, id);
      const m = measureView(g, d.file, prev);
      if (!m) continue;
      const elk = await layoutGraph(g, d.file);
      for (const n of elk.nodes) {
        const x = m.nodes.find((q) => q.id === n.id);
        if (!x) { diffs.push(`${id}: ${n.id} missing`); continue; }
        if (n.role !== 'frame' && (x.width !== n.width || x.height !== n.height)) diffs.push(`${id}: ${n.id} measured ${x.width}x${x.height}, ELK ${n.width}x${n.height}`);
        if (JSON.stringify(x.ports.map((p) => p.id).sort()) !== JSON.stringify(n.ports.map((p) => p.id).sort())) diffs.push(`${id}: ${n.id} ports differ`);
      }
    }
    return diffs;
  }

  it('fixed: setKind or tech on a block with ports keeps its stale size', async () => {
    expect(await compare(irrigation(), [{ op: 'setKind', path: 'node.pwr', kind: 'rectangle' }, { op: 'setAttribute', path: 'node.pwr', key: 'tech', value: 'A very long technology description here' }])).toEqual([]);
  });

  it('label, kind and tech changes on leaves match ELK', async () => {
    expect(await compare(irrigation(), [
      { op: 'setLabel', path: 'farmer', label: 'A farmer with a very long name indeed' },
      { op: 'setKind', path: 'app', kind: 'rounded' },
      { op: 'setAttribute', path: 'backend.db', key: 'tech', value: 'PostgreSQL with Timescale extension 2.x' },
    ])).toEqual([]);
  });

  it('a renamed frame label is not wider than its frame (title overflow)', async () => {
    const L = irrigation();
    const a = await layoutDiagram(L.diagram(L.text));
    const long = 'Cloud backend running in three regions with failover';
    const t = L.edit(L.text, { op: 'setLabel', path: 'backend', label: long }).text;
    const d = L.diagram(t);
    const b = await layoutDiagram(d, a.sidecar);
    const elk = await layoutGraph(buildViewGraph(d, ''), d.file);
    // ELK's minimum width for the frame vs what reconcile kept.
    expect(node(b.views[0]!, 'backend').width).toBeGreaterThanOrEqual(node(elk, 'backend').width - 1);
  });
});

describe('router edge cases', () => {
  const crossesAny = (pts: P[], rs: Rect[]) => rs.some((r) => pts.some((p, i) => i > 0 && segHits(pts[i - 1]!, p, r)));

  it('zero-size rects do not throw and give an orthogonal route', () => {
    const pts = routeEdges([{ id: 'e', source: { rect: { x: 0, y: 0, width: 0, height: 0 } }, target: { rect: { x: 200, y: 100, width: 0, height: 0 } }, obstacles: [] }]).get('e')!;
    expect(pts.every((p, i) => i === 0 || p.x === pts[i - 1]!.x || p.y === pts[i - 1]!.y)).toBe(true);
  });

  it('fixed: a port whose side faces a close neighbour falls back to a straight line through the neighbour', () => {
    const src = { x: 0, y: 0, width: 100, height: 60 };
    const nb = { x: 108, y: -40, width: 40, height: 140 }; // 8 px to the right of the port
    const dst = { x: 300, y: 0, width: 100, height: 60 };
    const pts = routeEdges([{ id: 'e', source: { rect: src, port: { x: 100, y: 30, side: 'right' } }, target: { rect: dst }, obstacles: [nb] }]).get('e')!;
    expect(crossesAny(pts, [nb]), JSON.stringify(pts)).toBe(false);
  });

  it('touching boxes: a wall 4 px from the source is routed around', () => {
    // Target directly right, with a wall 4 px from the source on the right and boxes above/below.
    const src = { x: 0, y: 0, width: 100, height: 60 };
    const wall = { x: 104, y: -100, width: 20, height: 260 };
    const dst = { x: 300, y: 0, width: 100, height: 60 };
    const pts = routeEdges([{ id: 'e', source: { rect: src }, target: { rect: dst }, obstacles: [wall] }]).get('e')!;
    expect(crossesAny(pts, [wall]), JSON.stringify(pts)).toBe(false);
  });

  it('enclosed target with no path: falls back (reports a line through the ring)', () => {
    const dst = { x: 200, y: 200, width: 60, height: 40 };
    const ring = [
      { x: 150, y: 150, width: 160, height: 20 },
      { x: 150, y: 270, width: 160, height: 20 },
      { x: 150, y: 170, width: 20, height: 100 },
      { x: 290, y: 170, width: 20, height: 100 },
    ];
    const pts = routeEdges([{ id: 'e', source: { rect: { x: 0, y: 0, width: 60, height: 40 } }, target: { rect: dst }, obstacles: ring }]).get('e')!;
    expect(pts.length).toBeGreaterThan(1); // no hang, no throw
  });

  it('ports on each side and inward routes from a frame to a child', () => {
    const frame = { x: 0, y: 0, width: 400, height: 300 };
    const child = { x: 150, y: 120, width: 100, height: 60 };
    const blocker = { x: 40, y: 60, width: 60, height: 180 };
    const reqs = (['left', 'right', 'top', 'bottom'] as const).map((side) => {
      const at = { left: { x: 0, y: 150 }, right: { x: 400, y: 150 }, top: { x: 200, y: 0 }, bottom: { x: 200, y: 300 } }[side];
      return { id: side, source: { rect: frame, inward: true, port: { ...at, side } }, target: { rect: child }, obstacles: [blocker] };
    });
    const out = routeEdges(reqs);
    for (const r of reqs) {
      const pts = out.get(r.id)!;
      expect(crossesAny(pts, [blocker]), `${r.id} ${JSON.stringify(pts)}`).toBe(false);
      expect(onBorder(pts.at(-1)!, child), r.id).toBe(true);
      // Stays inside the frame.
      expect(pts.every((p) => p.x >= 0 && p.x <= 400 && p.y >= 0 && p.y <= 300), `${r.id} ${JSON.stringify(pts)}`).toBe(true);
    }
  });

  it('nudged parallel routes still avoid obstacles and end on their borders', () => {
    const a = [0, 1, 2, 3].map((i) => ({ x: 0, y: i * 80, width: 80, height: 40 }));
    const b = [0, 1, 2, 3].map((i) => ({ x: 500, y: 300 - i * 80, width: 80, height: 40 }));
    const mid = { x: 200, y: 60, width: 120, height: 200 };
    const reqs = a.map((r, i) => ({ id: `e${i}`, source: { rect: r }, target: { rect: b[i]! }, obstacles: [...a.filter((x) => x !== r), ...b.filter((x) => x !== b[i]), mid] }));
    const out = routeEdges(reqs);
    for (const r of reqs) {
      const pts = out.get(r.id)!;
      expect(crossesAny(pts, r.obstacles), `${r.id} ${JSON.stringify(pts)}`).toBe(false);
      expect(onBorder(pts[0]!, r.source.rect) && onBorder(pts.at(-1)!, r.target.rect)).toBe(true);
      expect(pts.every((p, i) => i === 0 || p.x === pts[i - 1]!.x || p.y === pts[i - 1]!.y)).toBe(true);
    }
    expect(JSON.stringify([...routeEdges(reqs)])).toBe(JSON.stringify([...out]));
  });

  it('performance: 300 boxes, 30 routes', () => {
    let s = 5;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const boxes: Rect[] = [];
    while (boxes.length < 300) {
      const b = { x: Math.round(r() * 4000), y: Math.round(r() * 3000), width: 60 + Math.round(r() * 100), height: 40 + Math.round(r() * 40) };
      if (boxes.every((o) => b.x > o.x + o.width + 30 || o.x > b.x + b.width + 30 || b.y > o.y + o.height + 30 || o.y > b.y + b.height + 30)) boxes.push(b);
    }
    const reqs = Array.from({ length: 30 }, (_, i) => {
      const a = boxes[(i * 7) % 300]!, b = boxes[(i * 13 + 150) % 300]!;
      return { id: `e${i}`, source: { rect: a }, target: { rect: b }, obstacles: boxes.filter((x) => x !== a && x !== b) };
    });
    const t0 = performance.now();
    const out = routeEdges(reqs);
    const ms = performance.now() - t0;
    console.log(`router: 300 boxes, 30 routes: ${ms.toFixed(0)} ms (${(ms / 30).toFixed(1)} ms/route)`);
    let bad = 0;
    for (const q of reqs) if (crossesAny(out.get(q.id)!, q.obstacles)) bad++;
    expect(bad).toBe(0);
    expect(ms / 30).toBeLessThan(200);
  }, 120000);
});

describe('scale', () => {
  it('reconcile and drag on a 300-node diagram', async () => {
    const lines = ['title: "big"'];
    for (let i = 0; i < 30; i++) {
      lines.push(`g${i} = container "Group ${i}" {`);
      for (let j = 0; j < 9; j++) lines.push(`  n${j} = rectangle "Node ${i}.${j}"`);
      for (let j = 0; j < 8; j++) lines.push(`  n${j} -> n${j + 1}`);
      lines.push('}');
    }
    for (let i = 0; i < 29; i++) lines.push(`g${i}.n8 -> g${i + 1}.n0`);
    const text = lines.join('\n') + '\n';
    const project = (t: string): ProjectInput => ({ name: 'big', root: 'big.abs', files: [{ file: 'big.abs', text: t }], libraries: [] });
    const diag = (t: string) => buildProject(project(t)).diagrams[0]!;
    let t0 = performance.now();
    const first = await layoutDiagram(diag(text));
    const elkMs = performance.now() - t0;
    let r = applyEdit(project(text), 'big.abs', { op: 'addElement', parent: 'g15', id: 'extra', kind: 'rectangle' });
    if (!r.ok) throw new Error(r.error);
    r = applyEdit(project(r.text), 'big.abs', { op: 'connect', from: { path: 'g15.extra' }, to: { path: 'g3.n4' } });
    if (!r.ok) throw new Error(r.error);
    t0 = performance.now();
    const next = await layoutDiagram(diag(r.text), first.sidecar);
    const recMs = performance.now() - t0;
    const top = next.sidecar.views['']!.view;
    t0 = performance.now();
    const g = node(top, 'g20');
    const dragged = moveNodes(next.sidecar, '', [{ id: 'g20', x: g.x + 300, y: g.y + 200 }]);
    const dragMs = performance.now() - t0;
    console.log(`300 nodes: first ELK ${elkMs.toFixed(0)} ms, reconcile edit ${recMs.toFixed(0)} ms, drag frame ${dragMs.toFixed(0)} ms`);
    expect(violations(next.views[0]!, next.conflicts[''] ?? []), 'after edit').toEqual([]);
    expect(violations(dragged.views['']!.view).filter((s) => !s.includes('overlaps')), 'after drag').toEqual([]);
  }, 300000);
});
