// Compares two builds of the layout package: same drawings? how fast? For work that should only change speed.
// Copy packages/layout/dist to packages/layout/dist-before, change the code, build, then:
// node spikes/performance/compare.mjs [sizes] [seeds]
import { readdirSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { page } from './bench.mjs';

const core = await import('../../packages/core/dist/index.js');
const before = await import('../../packages/layout/dist-before/index.js');
const after = await import('../../packages/layout/dist/index.js');
const timed = async (f) => {
  const a = performance.now();
  const out = await f();
  return [performance.now() - a, out];
};
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
let pages = 0;
let differ = 0;

async function compare(label, files, root) {
  const project = core.buildProject({ name: 'x', root, libraries: [], files });
  const [t0, a] = await timed(() => before.buildBundle(project, {}));
  const [t1, b] = await timed(() => after.buildBundle(project, {}));
  let same = JSON.stringify(a.sidecars) === JSON.stringify(b.sidecars);
  const say = [`first layout ${t0.toFixed(0)} -> ${t1.toFixed(0)} ms`];
  for (const sc of Object.values(a.sidecars)) {
    const nodes = sc.views['']?.view.sequence ? [] : (sc.views['']?.view.nodes ?? []);
    for (const [what, node] of [['container', nodes.find((x) => x.role === 'frame')], ['part', nodes.find((x) => x.role === 'element')]]) {
      if (!node) continue;
      const times = [[], []];
      for (let i = 1; i <= 25; i++) {
        const moves = [{ id: node.id, x: node.x + i * 9, y: node.y + i * 7 }];
        const dragging = i % 5 > 0; // every fifth is a drop
        const [d0, m0] = await timed(() => before.moveNodes(sc, '', moves, dragging));
        const [d1, m1] = await timed(() => after.moveNodes(sc, '', moves, dragging));
        times[0].push(d0);
        times[1].push(d1);
        same &&= JSON.stringify(m0) === JSON.stringify(m1);
      }
      if (files.length === 1) say.push(`drag ${what} ${median(times[0]).toFixed(1)} -> ${median(times[1]).toFixed(1)} ms`);
    }
  }
  pages++;
  if (!same) differ++;
  console.log(`${label}: ${say.join(', ')}; ${same ? 'same drawing' : 'DIFFERENT DRAWING'}`);
}

for (const dir of ['corpus/camera-pipeline', 'corpus/irrigation', 'corpus/uml-login', 'corpus/uml-shop', 'docs/showcase']) {
  const at = new URL(`../../${dir}/`, import.meta.url);
  const files = readdirSync(at).filter((f) => f.endsWith('.abs')).map((file) => ({ file, text: readFileSync(new URL(file, at), 'utf8') }));
  await compare(dir, files, files.find((f) => f.file !== 'modules.abs').file);
}
const [sizes, seeds] = [(process.argv[2] ?? '60,120').split(',').map(Number), Number(process.argv[3] ?? 3)];
for (const n of sizes) for (let seed = 1; seed <= seeds; seed++) await compare(`${n} parts, seed ${seed}`, [{ file: 'main.abs', text: page(n, seed) }], 'main.abs');
console.log(differ ? `${differ} of ${pages} differ` : `all ${pages} the same`);
process.exitCode = differ ? 1 : 0;
