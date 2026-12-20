import { describe, expect, it } from 'vitest';
import { applyEdit, applyEdits, buildProject, copyElements, walkElements, type EditSuccess } from '../src/index.js';
import { projectFor } from './edit-shim.js';

const FILE = 'system.abs';
const SRC = `title: "API"

# The gateway.
gw = container "Gateway" {
  # Talks to the field.
  radio = rectangle "Radio" { style { fill: "#ffeeee" } }
  cpu   = rectangle "CPU"   { tags: [core] }

  radio -> cpu "SPI" { type: "bus" } # the link
}

cloud = container "Cloud" {
  api = rounded  "API"
  db  = cylinder "DB"

  api -> db
}

radio2 = RadioLink "Uplink"

gw.cpu -> cloud.api "MQTT"
`;

const project = (text = SRC) => projectFor(FILE, text);

function copy(paths: string[], text = SRC) {
  const r = copyElements(project(text), FILE, paths);
  if (!r.ok) throw new Error(r.error);
  return r;
}

function paste(parent: string, clip: string, text = SRC): EditSuccess {
  const r = applyEdit(project(text), FILE, { op: 'paste', parent, text: clip });
  if (!r.ok) throw new Error(r.error);
  return r;
}

function model(text: string) {
  const p = buildProject(project(text));
  expect(p.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const d = p.diagrams.find((x) => x.file === FILE)!;
  return { elements: new Map([...walkElements(d.elements)].map((e) => [e.path, e])), connections: d.connections };
}

describe('copyElements', () => {
  it('copies an element with its parts, inner connections, comments and style', () => {
    const c = copy(['gw']);
    expect(c.roots).toEqual({ gw: 'gw' });
    expect(c.text).toContain('# The gateway.');
    expect(c.text).toContain('# Talks to the field.');
    expect(c.text).toContain('fill: "#ffeeee"');
    expect(c.text).toContain('radio -> cpu "SPI"');
    expect(c.text).not.toContain('MQTT'); // cloud.api is not copied
  });

  it('adds connections between copied elements, written from the top of the text', () => {
    const c = copy(['gw.cpu', 'cloud.api']);
    expect(c.roots).toEqual({ 'gw.cpu': 'cpu', 'cloud.api': 'api' });
    expect(c.text).toMatch(/^cpu -> api "MQTT"$/m);
    expect(c.text).not.toContain('radio');
  });

  it('gives two copied elements with the same id distinct ones', () => {
    const text = SRC.replace('db  = cylinder "DB"', 'cpu = cylinder "DB"').replace('api -> db', 'api -> cpu');
    const c = copy(['gw.cpu', 'cloud.cpu'], text);
    expect(Object.values(c.roots).sort()).toEqual(['cpu', 'cpu_2']);
  });

  it('leaves out parts of a copied element as roots', () => {
    expect(copy(['gw', 'gw.cpu']).roots).toEqual({ gw: 'gw' });
  });

  it('refuses parts of a module instance', () => {
    const r = copyElements(project(), FILE, ['radio2.tx']);
    expect(r.ok).toBe(false);
  });
});

describe('paste', () => {
  it('round-trips a container into the same place with a fresh id, connections and comments kept', () => {
    const r = paste('', copy(['gw']).text);
    expect(r.pasted).toEqual({ gw: 'gw_2' });
    const m = model(r.text);
    expect(m.elements.get('gw_2')!.label).toBe('Gateway');
    expect(m.elements.get('gw_2.radio')!.style).toEqual({ fill: '#ffeeee' });
    expect(m.connections.some((c) => c.from.path === 'gw_2.radio' && c.to.path === 'gw_2.cpu' && c.label === 'SPI' && c.type === 'bus')).toBe(true);
    expect(r.text.match(/# Talks to the field\./g)).toHaveLength(2);
    // The original is untouched.
    expect(m.connections.some((c) => c.from.path === 'gw.cpu' && c.to.path === 'cloud.api')).toBe(true);
    expect(r.created.elements).toEqual(expect.arrayContaining(['gw_2', 'gw_2.radio', 'gw_2.cpu']));
  });

  it('pastes elements from two containers into a third, with the connection between them', () => {
    const r = paste('cloud', copy(['gw.cpu', 'cloud.api']).text);
    expect(r.pasted).toEqual({ cpu: 'cloud.cpu', api: 'cloud.api_2' });
    const m = model(r.text);
    expect(m.connections.some((c) => c.from.path === 'cloud.cpu' && c.to.path === 'cloud.api_2' && c.label === 'MQTT')).toBe(true);
    expect(m.elements.get('cloud.cpu')!.tags).toEqual(['core']);
  });

  it('pastes hand-written text that connects to existing elements', () => {
    const r = paste('gw', 'fan = circle "Fan"\nfan -> cpu "PWM"');
    const m = model(r.text);
    expect(m.elements.get('gw.fan')!.kind).toBe('circle');
    expect(m.connections.some((c) => c.from.path === 'gw.fan' && c.to.path === 'gw.cpu')).toBe(true);
  });

  it('pastes into a container without a body', () => {
    const r = paste('leaf', 'x = rectangle "X"', SRC.replace('radio2 = RadioLink "Uplink"', 'leaf = rectangle "Leaf"'));
    expect(model(r.text).elements.has('leaf.x')).toBe(true);
  });

  it('is undone as one edit with others and keeps its mapping', () => {
    const r = applyEdits(project(), FILE, [
      { op: 'paste', parent: '', text: copy(['gw.cpu']).text },
      { op: 'setLabel', path: 'cpu', label: 'CPU copy' },
    ]);
    if (!r.ok) throw new Error(r.error);
    expect(r.pasted).toEqual({ cpu: 'cpu' });
    expect(model(r.text).elements.get('cpu')!.label).toBe('CPU copy');
  });

  it('refuses text that is not elements and connections, or adds nothing new', () => {
    const bad = (parent: string, text: string) => applyEdit(project(), FILE, { op: 'paste', parent, text });
    expect(bad('', 'title: "x"').ok).toBe(false);
    expect(bad('', 'gw.cpu -> cloud.db').ok).toBe(false);
    expect(bad('', 'x = rectangle "X" {').ok).toBe(false);
    expect(bad('', 'x = nosuchkind "X"').ok).toBe(false);
    expect(bad('radio2', 'x = rectangle "X"').ok).toBe(false); // inside a module instance
    expect(bad('', '').ok).toBe(false);
  });

  it('copies and pastes every element of the corpus-like text back as valid text', () => {
    for (const path of ['gw', 'gw.radio', 'cloud', 'radio2']) {
      const r = paste('', copy([path]).text);
      expect(buildProject(project(r.text)).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    }
  });
});

describe('copy and paste over the corpus', () => {
  for (const name of ['irrigation', 'camera-pipeline']) {
    it(`every element of ${name} pastes back at the top level and into its own parent`, async () => {
      const { readConfig, readSources } = await import('../src/node.js');
      const { join } = await import('node:path');
      const dir = join(__dirname, '..', '..', '..', 'corpus', name);
      const input = { ...readConfig(dir), files: readSources(dir) } as Parameters<typeof copyElements>[0];
      const built = buildProject(input);
      for (const d of built.diagrams) {
        const mirrored = new Set<string>();
        for (const e of walkElements(d.elements)) if (e.instanceOf) for (const x of walkElements(e.children)) mirrored.add(x.path);
        for (const e of walkElements(d.elements)) {
          if (mirrored.has(e.path)) continue;
          const c = copyElements(input, d.file, [e.path]);
          if (!c.ok) throw new Error(`${e.path}: ${c.error}`);
          const parent = e.path.includes('.') ? e.path.slice(0, e.path.lastIndexOf('.')) : '';
          for (const into of new Set(['', parent])) {
            const r = applyEdit(input, d.file, { op: 'paste', parent: into, text: c.text });
            if (!r.ok) throw new Error(`${e.path} into '${into}': ${r.error}`);
          }
        }
      }
    });
  }
});
