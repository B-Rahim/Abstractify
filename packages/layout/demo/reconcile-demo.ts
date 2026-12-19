// Visual check of reconcile layout (ADR-0021): `pnpm --filter @abstractify/layout demo`
// writes demo/out/index.html. Uses only the public APIs the editor will use.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyEdits, buildProject, type EditOp } from '@abstractify/core';
import { builtinLibraries, readConfig } from '@abstractify/core/node';
import { layoutDiagram, moveNodes, type Sidecar, type View } from '../src/index.js';

const here = import.meta.dirname;
const dir = join(here, '../../../corpus/irrigation');
const cfg = readConfig(dir);
const modules = readFileSync(join(dir, 'modules.abs'), 'utf8');
const base = readFileSync(join(dir, 'system.abs'), 'utf8');
const project = (t: string) => ({ name: cfg.name, root: 'system.abs', files: [{ file: 'system.abs', text: t }, { file: 'modules.abs', text: modules }], libraries: cfg.libraries, builtinLibraries: builtinLibraries() });
const diagram = (t: string) => buildProject(project(t)).diagrams[0]!;

function svg(v: View, highlight: Set<string>, pinned: Set<string>, moved: Set<string>): string {
  const pad = 20;
  const xs = v.nodes.flatMap((n) => [n.x, n.x + n.width]);
  const ys = v.nodes.flatMap((n) => [n.y, n.y + n.height]);
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  const w = Math.max(...xs) - x0 + pad;
  const h = Math.max(...ys) - y0 + pad;
  const parts = [`<svg viewBox="${x0} ${y0} ${w} ${h}" width="${Math.min(w, 760)}">`, '<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#555"/></marker></defs>'];
  for (const n of v.nodes) {
    const fill = highlight.has(n.id) ? '#d7f5dc' : moved.has(n.id) ? '#fff1c7' : n.role === 'frame' ? 'rgba(80,100,140,0.06)' : '#fff';
    const stroke = pinned.has(n.id) ? '#1d4ed8' : '#888';
    parts.push(`<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="${pinned.has(n.id) ? 2 : 1}"/>`);
    parts.push(`<text x="${n.x + 8}" y="${n.y + (n.role === 'frame' ? 18 : n.height / 2 + 4)}" font-size="12" font-family="system-ui">${n.label}${pinned.has(n.id) ? ' 📌' : ''}</text>`);
  }
  for (const e of v.edges) parts.push(`<polyline stroke-width="1.4" points="${e.points.map((p) => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="#555" marker-end="url(#a)"/>`);
  parts.push('</svg>');
  return parts.join('\n');
}


interface Scenario {
  title: string;
  /** Nodes the user dragged before the edit: id, dx, dy. */
  drags: [string, number, number][];
  ops: EditOp[];
}

const scenarios: Scenario[] = [
  {
    title: 'The user dragged the farmer to the right; then an agent adds an air-temperature sensor',
    drags: [['farmer', 260, 0]],
    ops: [
      { op: 'addElement', parent: 'node', id: 'temp', kind: 'sensor', label: 'Air temperature' },
      { op: 'connect', from: { path: 'node.temp' }, to: { path: 'node.mcu' }, label: 'I2C' },
    ],
  },
  {
    title: 'The user placed the backend and the field node; an agent adds six workers to the backend',
    drags: [['backend', 0, 0], ['node', 0, 0]],
    ops: [
      ...[0, 1, 2, 3, 4, 5].map((i): EditOp => ({ op: 'addElement', parent: 'backend', id: `w${i}`, kind: 'service', label: `Worker ${i}` })),
      ...[0, 1, 2, 3, 4, 5].map((i): EditOp => ({ op: 'connect', from: { path: 'backend.queue' }, to: { path: `backend.w${i}` } })),
    ],
  },
  {
    title: 'An agent adds a whole Operations container wired to the rules engine',
    drags: [],
    ops: [
      { op: 'addElement', parent: '', id: 'ops', kind: 'container', label: 'Operations' },
      { op: 'addElement', parent: 'ops', id: 'alerts', kind: 'service', label: 'Alerting' },
      { op: 'addElement', parent: 'ops', id: 'pager', kind: 'service', label: 'Pager' },
      { op: 'connect', from: { path: 'ops.alerts' }, to: { path: 'ops.pager' } },
      { op: 'connect', from: { path: 'backend.rules' }, to: { path: 'ops.alerts' }, label: 'alarms' },
    ],
  },
];

const sections: string[] = [];
for (const s of scenarios) {
  let sc: Sidecar = (await layoutDiagram(diagram(base))).sidecar;
  const v0 = sc.views['']!.view;
  if (s.drags.length) sc = moveNodes(sc, '', s.drags.map(([id, dx, dy]) => {
    const n = v0.nodes.find((x) => x.id === id)!;
    return { id, x: n.x + dx, y: n.y + dy };
  }));
  const before = sc.views['']!.view;
  const pinned = new Set(sc.views['']!.pinned ?? []);
  const r = applyEdits(project(base), 'system.abs', s.ops);
  if (!r.ok) throw new Error(r.error);
  const t0 = performance.now();
  const next = await layoutDiagram(diagram(r.text), sc);
  const ms = performance.now() - t0;
  const after = next.views.find((v) => v.id === '')!;
  const old = new Set(before.nodes.map((n) => n.id));
  const added = new Set(after.nodes.filter((n) => !old.has(n.id)).map((n) => n.id));
  const fresh = (await layoutDiagram(diagram(r.text))).views.find((v) => v.id === '')!;
  sections.push(`<h2>${s.title}</h2>
<p>New: ${[...added].join(', ') || 'none'} · conflicts: ${(next.conflicts[''] ?? []).length} · all views reconciled in ${ms.toFixed(0)} ms</p>
<div class="row"><figure>${svg(before, new Set(), pinned, new Set())}<figcaption>Before (blue = pinned by the user)</figcaption></figure>
<figure>${svg(after, added, pinned, new Set())}<figcaption>After reconcile (green = new)</figcaption></figure>
<figure>${svg(fresh, added, new Set(), new Set())}<figcaption>For comparison: full ELK re-layout</figcaption></figure></div>`);
}

mkdirSync(join(here, 'out'), { recursive: true });
writeFileSync(
  join(here, 'out/index.html'),
  `<!doctype html><meta charset="utf-8"><title>Reconcile layout</title>
<style>body{font-family:system-ui;margin:24px;color:#222}.row{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}figure{margin:0;border:1px solid #ddd;border-radius:8px;padding:8px}figcaption{font-size:12px;color:#555}</style>
<h1>Reconcile layout: pinned + auto-placed</h1>${sections.join('\n')}`,
);
console.log('wrote', join(here, 'out/index.html'));
