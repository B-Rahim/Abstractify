// Renders before/after SVGs of the reconcile scenarios into out/index.html.
// Run: npx tsx --conditions=source spikes/pinned-layout/demo.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildProject } from '@abstractify/core';
import { builtinLibraries, readConfig } from '@abstractify/core/node';
import { buildViewGraph, type View } from '@abstractify/layout';
import { layoutGraph } from '../../packages/layout/src/elk.js';
import { applyEdit, type Op } from '../dsl-sync/src/edit.js';
import { reconcile } from './src/reconcile.js';

const here = import.meta.dirname;
const dir = join(here, '../../corpus/irrigation');
const cfg = readConfig(dir);
const modules = readFileSync(join(dir, 'modules.abs'), 'utf8');
const base = readFileSync(join(dir, 'system.abs'), 'utf8');
const diagram = (t: string) =>
  buildProject({ name: cfg.name, root: 'system.abs', files: [{ file: 'system.abs', text: t }, { file: 'modules.abs', text: modules }], libraries: cfg.libraries, builtinLibraries: builtinLibraries() }).diagrams[0]!;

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
  for (const e of v.edges) parts.push(`<polyline points="${e.points.map((p) => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="#555" marker-end="url(#a)"/>`);
  parts.push('</svg>');
  return parts.join('\n');
}

const scenarios: { title: string; ops: Op[]; pin: (v: View) => Set<string>; view: string }[] = [
  {
    title: 'Agent adds an air-temperature sensor to the field node (everything pinned)',
    ops: [
      { op: 'add', parent: 'node', id: 'temp', kind: 'sensor', label: 'Air temperature' },
      { op: 'connect', from: 'node.temp', to: 'node.mcu', label: 'I2C' },
    ],
    pin: (v) => new Set(v.nodes.map((n) => n.id)),
    view: '',
  },
  {
    title: 'Agent adds six workers to the backend (only the two big frames pinned)',
    ops: [
      ...[0, 1, 2, 3, 4, 5].map((i): Op => ({ op: 'add', parent: 'backend', id: `w${i}`, kind: 'service', label: `Worker ${i}` })),
      ...[0, 1, 2, 3, 4, 5].map((i): Op => ({ op: 'connect', from: 'backend.queue', to: `backend.w${i}` })),
    ],
    pin: () => new Set(['backend', 'node']),
    view: '',
  },
  {
    title: 'Agent adds a whole Operations container wired to the rules engine (top level pinned)',
    ops: [
      { op: 'add', parent: '', id: 'ops', kind: 'container', label: 'Operations' },
      { op: 'add', parent: 'ops', id: 'alerts', kind: 'service', label: 'Alerting' },
      { op: 'add', parent: 'ops', id: 'pager', kind: 'service', label: 'Pager' },
      { op: 'connect', from: 'ops.alerts', to: 'ops.pager' },
      { op: 'connect', from: 'backend.rules', to: 'ops.alerts', label: 'alarms' },
    ],
    pin: (v) => new Set(v.nodes.filter((n) => !n.parent).map((n) => n.id)),
    view: '',
  },
];

const sections: string[] = [];
const d0 = diagram(base);
for (const s of scenarios) {
  const prev = await layoutGraph(buildViewGraph(d0, s.view), 'system.abs');
  let t = base;
  for (const op of s.ops) t = applyEdit('system.abs', t, op, { modules: ['RadioLink'] }).text!;
  const d1 = diagram(t);
  const pinned = s.pin(prev);
  const r = await reconcile(prev, pinned, buildViewGraph(d1, s.view), 'system.abs');
  const fullRelayout = await layoutGraph(buildViewGraph(d1, s.view), 'system.abs');
  sections.push(`<h2>${s.title}</h2>
<p>Placed: ${r.placed.join(', ') || 'none'} · pushed: ${r.pushed.join(', ') || 'none'} · conflicts: ${r.conflicts.length}</p>
<div class="row"><figure>${svg(prev, new Set(), pinned, new Set())}<figcaption>Before</figcaption></figure>
<figure>${svg(r.view, new Set(r.placed), pinned, new Set(r.pushed))}<figcaption>After reconcile (green = placed, yellow = pushed, blue = pinned)</figcaption></figure>
<figure>${svg(fullRelayout, new Set(r.placed), new Set(), new Set())}<figcaption>For comparison: full ELK re-layout (what D2/Mermaid do)</figcaption></figure></div>`);
}

mkdirSync(join(here, 'out'), { recursive: true });
writeFileSync(
  join(here, 'out/index.html'),
  `<!doctype html><meta charset="utf-8"><title>Pinned layout spike</title>
<style>body{font-family:system-ui;margin:24px;color:#222}.row{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}figure{margin:0;border:1px solid #ddd;border-radius:8px;padding:8px}figcaption{font-size:12px;color:#555}</style>
<h1>Spike: pinned + auto-placed layout</h1>${sections.join('\n')}`,
);
console.log('wrote', join(here, 'out/index.html'));
