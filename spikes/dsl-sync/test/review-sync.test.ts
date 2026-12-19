// Adversarial cases from the independent review of the M2 prototypes (2026-12-19).
// `it.fails` marks confirmed findings kept as evidence: BUG = fix in the real
// implementation (M2 slices 1 and 2), LIMIT = accepted prototype gap. When a fix
// lands, the test starts passing, `it.fails` then fails, and the marker is removed.
// Independent review: adversarial cases for the two-way sync spike.
// Tests named "BUG:" are expected to fail and document a real defect;
// "LIMIT:" fail but are acceptable spike limitations; the rest should pass.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProject, formatText, parseFile, walkElements, type Connection, type Project } from '@abstractify/core';
import { builtinLibraries, readConfig } from '@abstractify/core/node';
import { applyEdit, comments, type EditContext, type Op } from '../src/edit.js';

const CORPUS = join(__dirname, '../../../corpus');
const DIR = join(CORPUS, 'irrigation');
const MODULES = readFileSync(join(DIR, 'modules.abs'), 'utf8');
const FILE = 'system.abs';
const CTX: EditContext = { modules: ['RadioLink'] };

function build(text: string): Project {
  const cfg = readConfig(DIR);
  return buildProject({
    name: cfg.name,
    root: FILE,
    files: [
      { file: FILE, text },
      { file: 'modules.abs', text: MODULES },
    ],
    libraries: cfg.libraries,
    builtinLibraries: builtinLibraries(),
  });
}

const errors = (p: Project) => p.diagnostics.filter((d) => d.severity === 'error');
const elements = (p: Project) => [...walkElements(p.diagrams.find((d) => d.file === FILE)!.elements)];
const conns = (p: Project) => p.diagrams.find((d) => d.file === FILE)!.connections;
const endKey = (c: Connection) => `${c.from.path}${c.from.port ? ':' + c.from.port : ''}>${c.to.path}${c.to.port ? ':' + c.to.port : ''}|${c.label ?? ''}`;
const commentTexts = (text: string) => comments(parseFile(FILE, text).ast).map((c) => c.text).sort();

/** Same invariants as edit.test.ts, plus labels/attributes of untouched elements. */
function editAndVerify(text: string, op: Op, ctx: EditContext = CTX): string | undefined {
  const before = build(text);
  const r = applyEdit(FILE, text, op, ctx);
  if (r.error) return undefined;
  const out = r.text!;
  const c = `${JSON.stringify(op)}\n--- before\n${text}\n--- after\n${out}`;
  expect(parseFile(FILE, out).diagnostics, c).toEqual([]);
  expect(formatText(FILE, out).text, `not stable: ${c}`).toBe(out);
  const lost = [...commentTexts(text)];
  for (const d of r.droppedComments ?? []) lost.splice(lost.indexOf(d), 1);
  expect(commentTexts(out), `comments: ${c}`).toEqual(lost.sort());
  const after = build(out);
  expect(errors(after).map((d) => d.message), c).toEqual(errors(before).map((d) => d.message));
  const paths = new Set(elements(after).map((e) => e.path));
  const oldConns = conns(before).map(endKey).sort();
  const newConns = conns(after).map(endKey).sort();
  switch (op.op) {
    case 'add':
      expect(elements(after).find((e) => e.path === (op.parent ? `${op.parent}.${op.id}` : op.id))?.kind, c).toBe(op.kind);
      expect(newConns, c).toEqual(oldConns);
      break;
    case 'connect':
      expect(newConns, c).toEqual([...oldConns, `${op.from}>${op.to}|${op.label ?? ''}`].sort());
      break;
    case 'rename':
    case 'move': {
      const d = r.idDeltas!;
      for (const [o, n] of Object.entries(d)) {
        expect(paths.has(n), c).toBe(true);
        expect(paths.has(o) && !Object.values(d).includes(o), c).toBe(false);
      }
      const np = d[op.path] ?? op.path;
      const remap = (p: string) => (p === op.path ? np : p.startsWith(op.path + '.') ? np + p.slice(op.path.length) : p);
      const mapped = conns(before).map((x) => endKey({ ...x, from: { ...x.from, path: remap(x.from.path) }, to: { ...x.to, path: remap(x.to.path) } })).sort();
      expect(newConns, c).toEqual(mapped);
      break;
    }
    case 'delete': {
      const gone = (p: string) => p === op.path || p.startsWith(op.path + '.');
      expect([...paths].some(gone), c).toBe(false);
      expect(newConns, c).toEqual(conns(before).filter((x) => !gone(x.from.path) && !gone(x.to.path)).map(endKey).sort());
      break;
    }
    default:
      expect(newConns, c).toEqual(oldConns);
  }
  // Untouched elements keep kind and label.
  const touched = (p: string) => 'path' in op && (p === op.path || p.startsWith(op.path + '.'));
  const labels = (p: Project) => new Map(elements(p).filter((e) => !touched(e.path)).map((e) => [e.path, `${e.kind}|${e.label}`]));
  const la = labels(after);
  for (const [p, v] of labels(before)) if (la.has(p)) expect(la.get(p), c).toBe(v);
  return out;
}

const ok = (text: string, op: Op, ctx?: EditContext) => {
  const out = editAndVerify(text, op, ctx);
  expect(out, `refused: ${JSON.stringify(op)} -> ${applyEdit(FILE, text, op, ctx ?? CTX).error}`).toBeDefined();
  return out!;
};

// A comment-heavy file with odd positions.
const ODD = `title: "Odd comments"

# header of gw
gw = container "Gateway" {
  description: """
    # not a comment }
    still { the description
    """
  # before radio
  radio = rectangle "Radio" # trailing on radio
  cpu = mcu "CPU" { tech: "x" }
  core = rectangle "Core" { # inside a one-line body
    tech: "arm"
  }

  # before the connection
  radio -> cpu "SPI" # trailing on conn
  # dangling at end of gw
}

cloud = container "Cloud" {
  api = service "API" {
    style {
      # inside an attribute block
      fill: "#fff" # trailing inside block
    }
  }
  db = datastore "DB"
  api -> db
}

bus = gw.cpu -> cloud.api "bus"
gw.radio -> radio.uart "uart"
radio = RadioLink "Link"
# end of file
`;

describe('review: comment placement', () => {
  it('passes: ODD normalizes without losing comments', () => {
    const r = formatText(FILE, ODD);
    expect(r.error).toBeUndefined();
    expect(commentTexts(r.text!)).toEqual(commentTexts(ODD));
    expect(errors(build(ODD))).toEqual([]);
  });

  for (const op of [
    { op: 'set', path: 'gw.core', key: 'description', value: '"d"' },
    { op: 'set', path: 'cloud.api', key: 'style.stroke', value: '"#000"' },
    { op: 'unset', path: 'cloud.api', key: 'style.fill' },
    { op: 'unset', path: 'gw', key: 'description' },
    { op: 'rename', path: 'gw', id: 'gateway' },
    { op: 'rename', path: 'gw.cpu', id: 'proc' },
    { op: 'rename', path: 'radio', id: 'link' },
    { op: 'rename', path: 'cloud', id: 'sky' },
    { op: 'move', path: 'gw.cpu', parent: 'cloud' },
    { op: 'move', path: 'gw.core', parent: 'cloud.db' },
    { op: 'move', path: 'cloud.api', parent: 'gw.cpu' },
    { op: 'move', path: 'gw', parent: 'cloud' },
    { op: 'delete', path: 'gw' },
    { op: 'delete', path: 'cloud.api' },
    { op: 'delete', path: 'radio' },
    { op: 'connect', from: 'gw.core', to: 'cloud.db', label: 'x' },
    { op: 'add', parent: 'gw.cpu', id: 'sub', kind: 'rectangle' },
  ] as Op[]) {
    it(`passes invariants: ${JSON.stringify(op)}`, () => {
      ok(ODD, op);
    });
  }

  it.fails('BUG: setting an attribute on a body-less element moves its trailing comment onto the next element', () => {
    const out = ok(ODD, { op: 'set', path: 'gw.radio', key: 'tech', value: '"LoRa"' });
    // Expected: "# trailing on radio" still describes radio (above it or inside it).
    expect(out).not.toMatch(/# trailing on radio\n\s*cpu/);
  });

  it.fails('BUG: connect appends after an end-of-file comment, which then travels into a container with the connection', () => {
    const out = ok(ODD, { op: 'connect', from: 'cloud.db', to: 'cloud.api', label: 'cb' });
    expect(out.trimEnd().endsWith('# end of file')).toBe(true);
  });

  it.fails('BUG: adding into a body whose last line is a comment adopts that comment; deleting the new element then loses it', () => {
    const t = ok(ODD, { op: 'add', parent: 'gw', id: 'flash', kind: 'datastore' });
    expect(t).not.toMatch(/# dangling at end of gw\n\s*flash/);
    const r = applyEdit(FILE, t, { op: 'delete', path: 'gw.flash' }, CTX);
    expect(r.droppedComments ?? []).toEqual([]);
  });

  it.fails('LIMIT: a section-header comment separated by a blank line is glued to the first element and deleted with it', () => {
    const src = `# == Sensors ==\n\na = rectangle "A"\nb = rectangle "B"\n`;
    const r = applyEdit(FILE, src, { op: 'delete', path: 'a' }, CTX);
    expect(r.text).toContain('# == Sensors ==');
  });
});

describe('review: scoping and references', () => {
  const NAMED = `x = rectangle "Top X"
gw = container "GW" {
  cpu = rectangle "CPU"
  bus = cpu -> x "bus"
}
`;
  it('passes: named connection inside a container refers outwards and builds', () => {
    expect(errors(build(NAMED))).toEqual([]);
    expect(conns(build(NAMED)).map(endKey)).toEqual(['gw.cpu>x|bus']);
  });

  it('passes: rename/move that would shadow a named connection end re-homes it', () => {
    ok(NAMED, { op: 'rename', path: 'gw.cpu', id: 'x' });
    const t = ok(`${NAMED}cloud = container "C" {\n  x = rectangle "Inner"\n}\n`, { op: 'move', path: 'cloud.x', parent: 'gw' });
    expect(t).toBeDefined();
  });

  it.fails('BUG: adding an element can shadow an outward reference of a named connection (silently retargets it)', () => {
    ok(NAMED, { op: 'add', parent: 'gw', id: 'x', kind: 'rectangle' });
  });

  it('passes: port shadowing is impossible: ports live only in modules and instances take no parts', () => {
    const src = readFileSync(join(DIR, FILE), 'utf8');
    expect(applyEdit(FILE, src, { op: 'add', parent: 'radio', id: 'uart', kind: 'rectangle' }, CTX).error).toMatch(/module instance/);
  });

  const SHADOW = `x = rectangle "Top"
a = container "A" {
  x = rectangle "Inner"
  b = container "B" {
    y = rectangle "Y"
  }
  b.y -> x "inner"
}
a.b.y -> x "outer"
`;
  for (const op of [
    { op: 'rename', path: 'x', id: 'z' },
    { op: 'rename', path: 'a.x', id: 'z' },
    { op: 'delete', path: 'a.x' },
    { op: 'delete', path: 'x' },
    { op: 'move', path: 'x', parent: 'a.b' },
    { op: 'move', path: 'a.b', parent: '' },
    { op: 'move', path: 'a.b.y', parent: '' },
    { op: 'delete', path: 'a' },
  ] as Op[]) {
    it(`passes shadowed ids: ${JSON.stringify(op)}`, () => {
      expect(errors(build(SHADOW))).toEqual([]);
      ok(SHADOW, op);
    });
  }
  it('passes: refuses moving a.x to the top (collides with x) and renaming a.b to x', () => {
    expect(applyEdit(FILE, SHADOW, { op: 'move', path: 'a.x', parent: '' }).error).toMatch(/already exists/);
    expect(applyEdit(FILE, SHADOW, { op: 'rename', path: 'a.b', id: 'x' }).error).toMatch(/already exists/);
    expect(applyEdit(FILE, ODD, { op: 'move', path: 'radio', parent: 'gw' }).error).toMatch(/already exists/);
  });

  it('passes: irrigation module-instance ports follow rename/move of the instance', () => {
    const src = readFileSync(join(DIR, FILE), 'utf8');
    ok(src, { op: 'rename', path: 'radio', id: 'link' });
    ok(src, { op: 'move', path: 'radio', parent: 'node' });
    ok(src, { op: 'move', path: 'node.mcu', parent: 'backend' });
    ok(src, { op: 'rename', path: 'node', id: 'field' });
    ok(src, { op: 'delete', path: 'node' });
  });

  it.fails('BUG: set an attribute on a body-less module instance is refused when modules are given', () => {
    const src = readFileSync(join(DIR, FILE), 'utf8');
    ok(src, { op: 'set', path: 'radio', key: 'collapsed', value: 'true' });
  });

  it.fails('LIMIT: connect cannot target a module instance port (no port in the op)', () => {
    const src = readFileSync(join(DIR, FILE), 'utf8');
    ok(src, { op: 'connect', from: 'farmer', to: 'radio.uart' } as Op);
  });
});

describe('review: input validation', () => {
  const SRC = `a = rectangle "A"\n`;
  it.fails('BUG: kind is spliced unvalidated (injects a second element)', () => {
    const r = applyEdit(FILE, SRC, { op: 'add', parent: '', id: 'b', kind: 'rectangle\nevil = rectangle' });
    expect(r.error).toBeDefined();
  });
  it.fails('BUG: attribute key/value are spliced unvalidated (injects an element)', () => {
    const r = applyEdit(FILE, SRC, { op: 'set', path: 'a', key: 'tech', value: '"x"\n  evil = rectangle' });
    expect(r.error).toBeDefined();
    const r2 = applyEdit(FILE, SRC, { op: 'set', path: 'a', key: 'evil = rectangle\n  tech', value: '"x"' });
    expect(r2.error).toBeDefined();
  });
  it('passes: odd labels survive (quotes, backslash, #, braces, unicode)', () => {
    const label = 'say "hi" \\ # } { é 🚀';
    const t = ok(SRC, { op: 'add', parent: '', id: 'b', kind: 'rectangle', label });
    expect(elements(build(t)).find((e) => e.path === 'b')!.label).toBe(label);
  });
  it.fails('BUG (minor): control characters in labels round-trip', () => {
    const label = 'tab\there\u0007bell';
    const r = applyEdit(FILE, SRC, { op: 'add', parent: '', id: 'b', kind: 'rectangle', label });
    if (r.error) return; // refusing is fine
    expect(elements(build(r.text!)).find((e) => e.path === 'b')!.label).toBe(label);
  });
  for (const id of ['port', 'module', 'styles', 'tag', 'kind', 'library'])
  it(`${id === 'port' ? 'BUG (core formatter): ' : ''}rename to keyword-like id ${id} either works or is refused cleanly`, () => {
    {
      const src = `g = container "G" {\n  a = rectangle "A"\n  b = rectangle "B"\n  a -> b\n}\n`;
      const r = applyEdit(FILE, src, { op: 'rename', path: 'g.a', id });
      if (r.error) return;
      ok(src, { op: 'rename', path: 'g.a', id });
    }
  });
});

describe('review: input shapes', () => {
  it('passes: unformatted input with chains and outward refs', () => {
    const src = `a=container "A"{p=rectangle "P"  q=rectangle "Q"
 p->q->r   # chain
}
r = rectangle "R"
a.p -- r`;
    expect(errors(build(src))).toEqual([]);
    ok(src, { op: 'rename', path: 'r', id: 's' });
    ok(src, { op: 'move', path: 'a.q', parent: '' });
    ok(src, { op: 'delete', path: 'a.p' });
  });

  it('passes: CRLF input is accepted (output becomes LF)', () => {
    const crlf = ODD.replace(/\n/g, '\r\n');
    const t = ok(crlf, { op: 'rename', path: 'gw.cpu', id: 'proc' });
    expect(t.includes('\r')).toBe(false);
  });

  it('CRLF inside a triple-quoted description keeps its value and formats stably', () => {
    const crlf = ODD.replace(/\n/g, '\r\n');
    const t = ok(crlf, { op: 'set', path: 'gw.core', key: 'tech', value: '"y"' });
    const desc = (p: Project) => elements(p).find((e) => e.path === 'gw')!.attributes;
    expect(JSON.stringify(desc(build(t)))).toBe(JSON.stringify(desc(build(ODD))));
  });

  it('passes: move an element with a body into a body-less one and into a one-line body', () => {
    ok(ODD, { op: 'move', path: 'cloud.api', parent: 'gw.radio' });
    ok(ODD, { op: 'move', path: 'cloud.api', parent: 'gw.cpu' });
  });

  it('passes: empty file and file with only comments', () => {
    ok('', { op: 'add', parent: '', id: 'a', kind: 'rectangle' });
    ok('# only\n', { op: 'add', parent: '', id: 'a', kind: 'rectangle' });
  });
});

// Fuzz on the comment-heavy file, with named connections, module ports and shadowed ids.
describe('review: fuzz', () => {
  for (const seed0 of [3, 17, 99]) {
    it(`random edits on ODD+SHADOW keep invariants (seed ${seed0})`, () => {
      let seed = seed0;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
      const base = ODD + `\nx = rectangle "Top"\nsh = container "S" {\n  x = rectangle "In" # in x\n  bus2 = x -> radio.rf\n}\n`;
      expect(errors(build(base))).toEqual([]);
      let text = base;
      let accepted = 0;
      for (let step = 0; step < 60; step++) {
        const els = elements(build(text));
        if (!els.length) break;
        const plain = els.filter((e) => !e.instanceOf);
        const pick = <T,>(xs: T[]) => xs[rnd(xs.length)]!;
        const k = rnd(7);
        const names = ['x', 'cpu', 'radio', `n${step}`, 'api'];
        const op: Op =
          k === 0 ? { op: 'add', parent: rnd(3) && plain.length ? pick(plain).path : '', id: pick(names), kind: 'rectangle', label: 'N' }
          : k === 1 && plain.length ? { op: 'connect', from: pick(plain).path, to: pick(plain).path, label: `c${step}` }
          : k === 2 ? { op: 'set', path: pick(els).path, ...pick([{ key: 'tech', value: '"t"' }, { key: 'style.fill', value: '"#abc"' }]) }
          : k === 3 ? { op: 'rename', path: pick(els).path, id: pick(names) }
          : k === 4 && plain.length ? { op: 'move', path: pick(els).path, parent: rnd(3) ? pick(plain).path : '' }
          : k === 5 ? { op: 'delete', path: pick(els).path }
          : { op: 'unset', path: pick(els).path, key: pick(['tech', 'style.fill', 'description']) };
        const out = editAndVerify(text, op);
        if (out !== undefined) (text = out), accepted++;
      }
      expect(accepted).toBeGreaterThan(20);
    });
  }
});
