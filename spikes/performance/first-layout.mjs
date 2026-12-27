// Where the first layout of a page goes: node [--cpu-prof] spikes/performance/first-layout.mjs [parts]
import { performance } from 'node:perf_hooks';
import { page } from './bench.mjs';
const core = await import('../../packages/core/dist/index.js');
const { layoutGraph } = await import('../../packages/layout/dist/elk.js');
const { buildViewGraph } = await import('../../packages/layout/dist/views.js');
const { simplerLines } = await import('../../packages/layout/dist/simpler.js');
const Elk = (await import('../../packages/layout/node_modules/elkjs/lib/elk.bundled.js')).default;
const n = Number(process.argv[2] ?? 250);
const project = core.buildProject({ name: 'x', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: page(n) }] });
const layout = Elk.prototype.layout;
let elk = 0, runs = 0;
Elk.prototype.layout = async function (g, ...rest) {
  const a = performance.now();
  try { return await layout.call(this, g, ...rest); } finally { (elk += performance.now() - a), runs++; }
};
const a = performance.now();
const view = await layoutGraph(buildViewGraph(project.diagrams[0], ''), 'main.abs');
const all = performance.now() - a;
console.log(JSON.stringify({ parts: n, nodes: view.nodes.length, edges: view.edges.length, total: Math.round(all), elk: Math.round(elk), elkRuns: runs, ours: Math.round(all - elk) }));
