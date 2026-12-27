// What 200 kept undo steps of moving one part hold: node --expose-gc spikes/performance/undo-memory.mjs <layout.json>
// Each step keeps the layout as it was (ADR-0023). `shared` keeps the untouched nodes of the step before instead of copies.
import { readFileSync } from 'node:fs';
const { moveNodes } = await import('../../packages/layout/dist/index.js');
const heap = () => (gc(), gc(), process.memoryUsage().heapUsed / 1048576);
const start = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const shared of [false, true]) {
  const steps = [];
  const before = heap();
  let sc = start;
  for (let i = 0; i < 200; i++) {
    steps.push(sc);
    const n = sc.views[''].view.nodes.find((x) => x.id === (process.argv[3] ?? 'g1.p3'));
    let next = moveNodes(sc, '', [{ id: n.id, x: n.x + (i % 2 ? 3 : -3), y: n.y }]);
    if (shared) {
      const was = new Map(sc.views[''].view.nodes.map((x) => [x.id, x]));
      const nodes = next.views[''].view.nodes.map((x) => (JSON.stringify(x) === JSON.stringify(was.get(x.id)) ? was.get(x.id) : x));
      next = { ...next, views: { ...next.views, '': { ...next.views[''], view: { ...next.views[''].view, nodes } } } };
    }
    sc = next;
  }
  console.log(`${shared ? 'untouched nodes shared' : 'as it is'}: ${(heap() - before).toFixed(1)} MB for ${steps.length} steps, ${start.views[''].view.nodes.length} nodes`);
}
