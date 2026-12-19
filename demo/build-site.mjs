// Builds demo/site/index.html from template.html and the corpus sources.
// Run after exporting the viewers and rendering the D2/Mermaid SVGs (see demo/README.md).
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../corpus/', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const lines = (t) => t.trimEnd().split('\n').length;

const systems = {
  irrigation: { dir: 'irrigation/', title: 'Smart irrigation system', abs: ['system.abs', 'modules.abs'], d2: 'irrigation.d2', mmd: 'irrigation.mmd', viewer: 'irrigation.html', svg: 'irrigation' },
  camera: { dir: 'camera-pipeline/', title: 'Camera inspection pipeline', abs: ['pipeline.abs', 'modules.abs'], d2: 'pipeline.d2', mmd: 'pipeline.mmd', viewer: 'camera-pipeline.html', svg: 'camera' },
};

const data = {};
for (const [key, s] of Object.entries(systems)) {
  const abs = s.abs.map((f) => `# ${f}\n${read(s.dir + f)}`).join('\n');
  const d2 = read(s.dir + s.d2);
  const mmd = read(s.dir + s.mmd);
  data[key] = {
    title: s.title,
    viewer: s.viewer,
    d2svg: `assets/${s.svg}-d2.svg`,
    mmsvg: `assets/${s.svg}-mermaid.svg`,
    lines: { abs: s.abs.reduce((n, f) => n + lines(read(s.dir + f)), 0), d2: lines(d2), mmd: lines(mmd) },
    src: { abs, d2, mmd },
  };
}

const json = JSON.stringify(data).replace(/</g, '\\u003c');
const template = readFileSync(new URL('template.html', import.meta.url), 'utf8');
writeFileSync(new URL('site/index.html', import.meta.url), template.replace('__SITE_DATA__', () => json));
console.log('wrote demo/site/index.html');
