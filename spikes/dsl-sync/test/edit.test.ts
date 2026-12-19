import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProject, formatText, parseFile, walkElements, type Connection, type Project } from '@abstractify/core';
import { builtinLibraries, readConfig } from '@abstractify/core/node';
import { applyEdit, comments, type Op } from '../src/edit.js';

const CORPUS = join(__dirname, '../../../corpus');

interface Fixture {
  dir: string;
  file: string;
  text: string;
  modules: string;
}

function corpus(name: string, file: string): Fixture {
  const dir = join(CORPUS, name);
  return { dir, file, text: readFileSync(join(dir, file), 'utf8'), modules: readFileSync(join(dir, 'modules.abs'), 'utf8') };
}

function build(f: Fixture, text: string): Project {
  const cfg = readConfig(f.dir);
  return buildProject({
    name: cfg.name,
    root: f.file,
    files: [
      { file: f.file, text },
      { file: 'modules.abs', text: f.modules },
    ],
    libraries: cfg.libraries,
    builtinLibraries: builtinLibraries(),
  });
}

const errors = (p: Project) => p.diagnostics.filter((d) => d.severity === 'error');
const elements = (p: Project, file: string) => [...walkElements(p.diagrams.find((d) => d.file === file)!.elements)];
const conns = (p: Project, file: string) => p.diagrams.find((d) => d.file === file)!.connections;
const endKey = (c: Connection) => `${c.from.path}${c.from.port ? ':' + c.from.port : ''}>${c.to.path}${c.to.port ? ':' + c.to.port : ''}|${c.label ?? ''}`;
const commentTexts = (file: string, text: string) => comments(parseFile(file, text).ast).map((c) => c.text).sort();

/** Applies an op and checks every invariant. Returns the new text, or undefined if the op was refused. */
function editAndVerify(f: Fixture, text: string, op: Op): string | undefined {
  const before = build(f, text);
  const r = applyEdit(f.file, text, op);
  if (r.error) return undefined;
  const out = r.text!;
  const ctx = `${JSON.stringify(op)}\n--- before\n${text}\n--- after\n${out}`;

  expect(parseFile(f.file, out).diagnostics, ctx).toEqual([]);
  expect(formatText(f.file, out).text, `not stable: ${ctx}`).toBe(out);
  const lost = [...commentTexts(f.file, text)];
  for (const d of r.droppedComments ?? []) lost.splice(lost.indexOf(d), 1);
  expect(commentTexts(f.file, out), `comments: ${ctx}`).toEqual(lost.sort());

  const after = build(f, out);
  expect(errors(after).map((d) => d.message), ctx).toEqual(errors(before).map((d) => d.message));
  const paths = new Set(elements(after, f.file).map((e) => e.path));
  const oldConns = conns(before, f.file).map(endKey).sort();
  const newConns = conns(after, f.file).map(endKey).sort();

  switch (op.op) {
    case 'add':
      expect(elements(after, f.file).find((e) => e.path === (op.parent ? `${op.parent}.${op.id}` : op.id))?.kind, ctx).toBe(op.kind);
      expect(newConns).toEqual(oldConns);
      break;
    case 'connect':
      expect(newConns, ctx).toEqual([...oldConns, `${op.from}>${op.to}|${op.label ?? ''}`].sort());
      break;
    case 'rename':
    case 'move': {
      const d = r.idDeltas!;
      for (const [o, n] of Object.entries(d)) {
        expect(paths.has(n), ctx).toBe(true);
        expect(paths.has(o) && !Object.values(d).includes(o), ctx).toBe(false);
      }
      const np = d[op.path] ?? op.path;
      const remap = (p: string) => (p === op.path ? np : p.startsWith(op.path + '.') ? np + p.slice(op.path.length) : p);
      const mapped = conns(before, f.file).map((c) => endKey({ ...c, from: { ...c.from, path: remap(c.from.path) }, to: { ...c.to, path: remap(c.to.path) } })).sort();
      expect(newConns, ctx).toEqual(mapped);
      break;
    }
    case 'delete': {
      const gone = (p: string) => p === op.path || p.startsWith(op.path + '.');
      expect([...paths].some(gone), ctx).toBe(false);
      expect(newConns, ctx).toEqual(conns(before, f.file).filter((c) => !gone(c.from.path) && !gone(c.to.path)).map(endKey).sort());
      break;
    }
    case 'set':
    case 'unset':
      expect(newConns).toEqual(oldConns);
      break;
  }
  return out;
}

const commented: Fixture = {
  ...corpus('irrigation', 'system.abs'),
  text: `title: "Commented"

# The gateway side.
gw = container "Gateway" {
  # radio part
  radio = rectangle "Radio"   # trailing on radio
  cpu   = mcu "CPU"

  # radio feeds the cpu
  radio -> cpu "SPI"
}

# Somewhere else.
cloud = container "Cloud" {
  api = service "API"
  db  = datastore "DB" # the store

  api -> db
}

# The uplink.
gw.cpu -> cloud.api "MQTT"
`,
};

describe('two-way sync spike', () => {
  it('adds an element into a container and into a body-less element', () => {
    const t = editAndVerify(commented, commented.text, { op: 'add', parent: 'gw', id: 'flash', kind: 'datastore', label: 'Flash' })!;
    expect(t).toContain('flash = datastore "Flash"');
    const t2 = editAndVerify(commented, t, { op: 'add', parent: 'gw.cpu', id: 'core0', kind: 'rectangle' })!;
    expect(t2).toMatch(/cpu = mcu "CPU" \{\n\s+core0 = rectangle\n\s+\}/);
  });

  it('connects across containers and lets the formatter place the connection', () => {
    const t = editAndVerify(commented, commented.text, { op: 'connect', from: 'gw.radio', to: 'gw.cpu', label: 'IRQ' })!;
    expect(t).toMatch(/radio -> cpu "IRQ"/);
    const t2 = editAndVerify(commented, t, { op: 'connect', from: 'cloud.db', to: 'gw.radio' })!;
    expect(t2).toMatch(/^cloud\.db -> gw\.radio$/m);
  });

  it('sets, nests and removes attributes', () => {
    let t = editAndVerify(commented, commented.text, { op: 'set', path: 'gw', key: 'collapsed', value: 'true' })!;
    expect(t).toMatch(/collapsed: true/);
    t = editAndVerify(commented, t, { op: 'set', path: 'cloud.db', key: 'style.fill', value: '"#ffeecc"' })!;
    t = editAndVerify(commented, t, { op: 'set', path: 'cloud.db', key: 'style.stroke', value: '"#333"' })!;
    expect(t).toMatch(/fill: "#ffeecc"/);
    expect(t).toMatch(/stroke: "#333"/);
    t = editAndVerify(commented, t, { op: 'unset', path: 'gw', key: 'collapsed' })!;
    expect(t).not.toMatch(/collapsed/);
  });

  it('renames with every reference updated and comments kept', () => {
    const t = editAndVerify(commented, commented.text, { op: 'rename', path: 'gw.cpu', id: 'proc' })!;
    expect(t).toMatch(/radio -> proc "SPI"/);
    expect(t).toMatch(/gw\.proc -> cloud\.api "MQTT"/);
    expect(t).toContain('# radio feeds the cpu');
  });

  it('moves an element into another container; connections follow and re-scope', () => {
    const r = applyEdit(commented.file, commented.text, { op: 'move', path: 'gw.cpu', parent: 'cloud' });
    const t = editAndVerify(commented, commented.text, { op: 'move', path: 'gw.cpu', parent: 'cloud' })!;
    expect(r.idDeltas).toEqual({ 'gw.cpu': 'cloud.cpu' });
    // gw.radio -> cloud.cpu now crosses containers: it moves to the top level, comment and all.
    expect(t).toMatch(/# radio feeds the cpu\ngw\.radio -> cloud\.cpu "SPI"/);
    // cloud.cpu -> cloud.api is now inside cloud.
    expect(t).toMatch(/ {2}cpu -> api "MQTT"/);
  });

  it('deletes an element with its connections and reports the dropped comments', () => {
    const r = applyEdit(commented.file, commented.text, { op: 'delete', path: 'gw.radio' });
    expect(r.droppedComments).toEqual(['# radio part', '# trailing on radio', '# radio feeds the cpu']);
    editAndVerify(commented, commented.text, { op: 'delete', path: 'gw.radio' });
  });

  it('refuses parts inside a module instance', () => {
    const f = corpus('irrigation', 'system.abs');
    expect(applyEdit(f.file, f.text, { op: 'add', parent: 'radio', id: 'x', kind: 'rectangle' }, { modules: ['RadioLink'] }).error).toMatch(/module instance/);
    expect(applyEdit(f.file, f.text, { op: 'move', path: 'node.mcu', parent: 'radio' }, { modules: ['RadioLink'] }).error).toMatch(/module instance/);
  });

  it('refuses invalid edits', () => {
    expect(applyEdit(commented.file, commented.text, { op: 'move', path: 'gw', parent: 'gw.cpu' }).error).toMatch(/into itself/);
    expect(applyEdit(commented.file, commented.text, { op: 'rename', path: 'gw.cpu', id: 'radio' }).error).toMatch(/already exists/);
    expect(applyEdit(commented.file, commented.text, { op: 'add', parent: '', id: '9x', kind: 'rectangle' }).error).toMatch(/valid id/);
  });

  // Random edit sequences over the benchmark corpus: every accepted edit must keep every invariant.
  for (const [name, file] of [['irrigation', 'system.abs'], ['camera-pipeline', 'pipeline.abs']] as const) {
    it(`survives random edit sequences on ${name}`, () => {
      const f = corpus(name, file);
      let seed = 7;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
      let accepted = 0;
      for (let run = 0; run < 6; run++) {
        let text = formatText(f.file, f.text).text!;
        for (let step = 0; step < 25; step++) {
          const p = build(f, text);
          const els = elements(p, f.file);
          const plain = els.filter((e) => !e.instanceOf);
          const containers = plain;
          const pick = <T,>(xs: T[]) => xs[rnd(xs.length)]!;
          if (!els.length) break;
          const k = rnd(7);
          const op: Op =
            k === 0 ? { op: 'add', parent: rnd(3) ? pick(containers).path : '', id: `n${run}_${step}`, kind: 'rectangle', label: 'New' }
            : k === 1 ? { op: 'connect', from: pick(plain).path, to: pick(plain).path, label: `c${step}` }
            : k === 2 ? { op: 'set', path: pick(els).path, ...pick([{ key: 'collapsed', value: 'true' }, { key: 'description', value: '"text"' }, { key: 'style.fill', value: '"#abc"' }]) }
            : k === 3 ? { op: 'rename', path: pick(els).path, id: `r${run}_${step}` }
            : k === 4 ? { op: 'move', path: pick(els).path, parent: rnd(3) ? pick(containers).path : '' }
            : k === 5 ? { op: 'delete', path: pick(els).path }
            : { op: 'unset', path: pick(els).path, key: pick(['collapsed', 'description', 'style.fill']) };
          const out = editAndVerify(f, text, op);
          if (out !== undefined) {
            text = out;
            accepted++;
          }
        }
      }
      expect(accepted).toBeGreaterThan(80);
    });
  }
});
