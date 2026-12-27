// Benchmark behind docs/research/performance-study.md. Uses the built packages: run `pnpm build` first.
// node --expose-gc spikes/performance/bench.mjs [sizes, e.g. 60,250,500,1000]
import { performance } from 'node:perf_hooks';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const core = await import('../../packages/core/dist/index.js');
const layout = await import('../../packages/layout/dist/index.js');

/** One page: frames of 10 parts, a chain in each, and lines between frames. All open, so the whole page is one view. */
export function page(n, seed = 1) {
  let s = seed;
  const rnd = (k) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >> 8) % k;
  const groups = Math.max(1, Math.round(n / 11));
  const out = [`title: "Generated ${n}"`, ''];
  for (let g = 0; g < groups; g++) {
    out.push(`g${g} = container "Group ${g}" {`);
    for (let i = 0; i < 10; i++) out.push(`  p${i} = rounded "Part ${g} ${i}" { tech: "Tech ${i}" }`);
    for (let i = 1; i < 10; i++) out.push(`  p${rnd(i)} -> p${i} "step ${i}"`);
    out.push('}', '');
  }
  for (let g = 1; g < groups; g++) for (let k = 0; k < 2; k++) out.push(`g${rnd(g)}.p${rnd(10)} -> g${g}.p${rnd(10)} "link"`);
  return out.join('\n') + '\n';
}

const input = (files) => ({ name: 'bench', root: files[0].file, libraries: [], files });
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const p95 = (a) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * 0.95))];
async function time(runs, f) {
  const t = [];
  for (let i = 0; i < runs; i++) {
    const a = performance.now();
    await f(i);
    t.push(performance.now() - a);
  }
  return t;
}
const show = (t) => (t.length > 2 ? `${median(t).toFixed(1)} (p95 ${p95(t).toFixed(1)})` : t.map((x) => x.toFixed(1)).join(', '));
const heap = () => (globalThis.gc?.(), globalThis.gc?.(), process.memoryUsage().heapUsed / 1048576);

async function scenario(label, files, target) {
  const row = { label };
  const h0 = heap();
  const first = await time(1, () => core.buildProject(input(files)));
  row['build, cold'] = show(first);
  const file = files[0].file;
  // A new text each time, so the parse cache can't answer.
  row['parse one file'] = show(await time(9, (i) => core.parseFile(file, files[0].text + `\n# ${label} ${i}\n`)));
  let project = core.buildProject(input(files));
  row['build, parsed already'] = show(await time(9, () => core.buildProject(input(files))));
  let laid;
  row['first layout (ELK)'] = show(await time(1, async () => (laid = await layout.buildBundle(project, {}))));
  row['bundle, nothing changed'] = show(await time(9, () => layout.buildBundle(project, laid.sidecars)));
  row['stringify layouts'] = show(await time(9, () => JSON.stringify(laid.sidecars)));
  const view = laid.sidecars[file].views[''].view;
  row.nodes = view.nodes.length;
  row.edges = view.edges.length;
  row['text kB'] = Math.round(files.reduce((a, f) => a + f.text.length, 0) / 1024);
  row['layout kB'] = Math.round(JSON.stringify(laid.sidecars).length / 1024);
  row['heap MB'] = (heap() - h0).toFixed(1);

  // A canvas edit from start to end: change the text, build, lay out.
  const edit = async (ops) => {
    const a = performance.now();
    const r = core.applyEdits(input(files), file, ops);
    if (!r.ok) throw new Error(r.error);
    const b = performance.now();
    const p = core.buildProject(input(files.map((f) => (f.file === file ? { ...f, text: r.text } : f))));
    const c = performance.now();
    const sc = { ...laid.sidecars, [file]: layout.applyIdDeltas(laid.sidecars[file], r.idDeltas, r.connectionDeltas) };
    await layout.buildBundle(p, sc);
    return [b - a, c - b, performance.now() - c];
  };
  const parts = async (name, make) => {
    const all = [];
    for (let i = 0; i < 7; i++) all.push(await edit(make(i)));
    const col = (k) => median(all.map((x) => x[k])).toFixed(0);
    row[name] = `${median(all.map((x) => x[0] + x[1] + x[2])).toFixed(0)} = text ${col(0)} + build ${col(1)} + layout ${col(2)}`;
  };
  await parts('edit: rename a label', (i) => [{ op: 'setLabel', path: target.a, label: `New ${i}` }]);
  await parts('edit: connect two parts', (i) => [{ op: 'connect', from: { path: target.a }, to: { path: target.b }, direction: 'forward', label: `c${i}` }]);

  const sc = laid.sidecars[file];
  const part = view.nodes.find((n) => n.id === target.a);
  const frame = view.nodes.find((n) => n.role === 'frame');
  if (part) row['drag frame: a part'] = show(await time(60, (i) => layout.moveNodes(sc, '', [{ id: part.id, x: part.x + i * 5, y: part.y + i * 3 }], true)));
  if (frame) row['drag frame: a container'] = show(await time(60, (i) => layout.moveNodes(sc, '', [{ id: frame.id, x: frame.x + i * 5, y: frame.y + i * 3 }], true)));
  if (part) row['drop a part'] = show(await time(15, (i) => layout.moveNodes(sc, '', [{ id: part.id, x: part.x + i * 5, y: part.y + 40 }])));
  return row;
}

if (process.argv[1]?.endsWith('bench.mjs')) {
  const rows = [];
  // Warm up the engine, as in an editor that has been open for a moment.
  await scenario('warm-up', [{ file: 'main.abs', text: page(60, 7) }], { a: 'g1.p3', b: 'g2.p4' });
  const dir = new URL('../../docs/showcase/', import.meta.url);
  const show_ = readdirSync(dir).filter((f) => f.endsWith('.abs')).map((f) => ({ file: f, text: readFileSync(new URL(f, dir), 'utf8') }));
  show_.sort((a, b) => Number(b.file === 'system.abs') - Number(a.file === 'system.abs'));
  if (existsSync(dir)) rows.push(await scenario('showcase', show_, { a: 'cloud.api', b: 'cloud.planner' }).catch((e) => ({ label: `showcase: ${e.message}` })));
  for (const n of (process.argv[2] ?? '60,250,500,1000').split(',').map(Number)) rows.push(await scenario(`${n} parts`, [{ file: 'main.abs', text: page(n) }], { a: 'g1.p3', b: 'g2.p4' }));
  const twenty = Array.from({ length: 20 }, (_, i) => ({ file: `page${i}.abs`, text: page(60, i + 1) }));
  rows.push(await scenario('20 pages of 60', twenty, { a: 'g1.p3', b: 'g2.p4' }));
  for (const r of rows) {
    console.log(`\n## ${r.label}`);
    for (const [k, v] of Object.entries(r)) if (k !== 'label') console.log(`  ${k.padEnd(26)} ${v}`);
  }
}
