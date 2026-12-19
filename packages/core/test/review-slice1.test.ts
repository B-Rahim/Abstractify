// Independent adversarial review of M2 slice 1 (edit operations, formatter comment rules).
// Tests titled "BUG: ..." are expected to fail until the finding is fixed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdit, applyEdits, buildProject, formatText, parseFile, walkElements, type EditOp, type EditResult, type EditSuccess } from '../src/index.js';
import { comments } from '../src/edit.js';
import { projectFor } from './edit-shim.js';

const FILE = 'system.abs';

function edit(text: string, op: EditOp | EditOp[], file = FILE): EditResult {
  const project = projectFor(file, text);
  return Array.isArray(op) ? applyEdits(project, file, op) : applyEdit(project, file, op);
}

function ok(text: string, op: EditOp | EditOp[], file = FILE): EditSuccess {
  const r = edit(text, op, file);
  if (!r.ok) throw new Error(r.error);
  return r;
}

function model(text: string, file = FILE) {
  const p = buildProject(projectFor(file, text));
  const d = p.diagrams.find((x) => x.file === file)!;
  return { elements: new Map([...walkElements(d.elements)].map((e) => [e.path, e])), connections: d.connections, errors: p.diagnostics.filter((x) => x.severity === 'error') };
}

const fmt = (t: string) => formatText(FILE, t);
const commentTexts = (t: string) => comments(parseFile(FILE, t).ast).map((c) => c.text).sort();

// ---------------------------------------------------------------- modules in the diagram file

describe('module defined in the diagram file', () => {
  const SRC = `module Box "Box" {
  port in "In"
  a = rectangle "A"
  b = rectangle "B"
  in -> a
  a -> b "inner"
}

x = Box "X"
`;

  it('fixed: a connection inside a module definition is editable through an instance id (edits the module for every instance)', () => {
    const m = model(SRC);
    const inner = m.connections.find((c) => c.label === 'inner')!;
    expect(inner.id).toBe('x.a->x.b');
    // The error message for such ids says "part of a chain or a module; it cannot be edited here".
    expect(edit(SRC, { op: 'setConnectionLabel', id: inner.id, label: 'changed' }).ok).toBe(false);
    expect(edit(SRC, { op: 'deleteConnection', id: inner.id }).ok).toBe(false);
  });

  it('fixed: deleting the only instance of a same-file module silently deletes the connections inside the module definition', () => {
    const r = ok(SRC, { op: 'deleteElement', path: 'x' });
    expect(r.text).toContain('a -> b "inner"');
    expect(r.text).toContain('in -> a');
  });

  it('fixed: renaming an instance of a module defined in the same file is refused (the rename rewrites the module body)', () => {
    const r = ok(SRC, { op: 'rename', path: 'x', id: 'y' });
    expect(r.text).toContain('a -> b "inner"');
    expect(r.text).toContain('in -> a');
    expect(r.idDeltas).toEqual({ x: 'y', 'x.a': 'y.a', 'x.b': 'y.b' });
  });

  it('fixed: two instances of a same-file module: renaming one is refused', () => {
    const src = SRC + 'z = Box "Z"\nx.in -> z.in\n';
    const r = ok(src, { op: 'rename', path: 'x', id: 'x2' });
    expect(model(r.text).connections.map((c) => c.id)).toContain('x2.in->z.in');
  });
});

// ---------------------------------------------------------------- connections

describe('connections: arrows, duplicates, ports', () => {
  const SRC = `a = rectangle "A"
b = rectangle "B"
c = rectangle "C"
r = RadioLink "R"

a -> b
a -> b
b <- c "back"
a <-> c
b -- c
a -> r.uart
`;

  it('ids of duplicates and reversed arrows', () => {
    expect(model(SRC).connections.filter((c) => c.owner !== 'r').map((c) => c.id)).toEqual(['a->b', 'a->b#2', 'c->b', 'a<->c', 'b--c', 'a->r.uart']);
  });

  it('deleting the first duplicate renumbers the second', () => {
    const r = ok(SRC, { op: 'deleteConnection', id: 'a->b' });
    expect(model(r.text).connections.filter((c) => c.from.path === 'a' && c.to.path === 'b')).toHaveLength(1);
    expect(r.connectionDeltas['a->b#2']).toBe('a->b');
  });

  it('deleting the second duplicate', () => {
    const r = ok(SRC, { op: 'deleteConnection', id: 'a->b#2' });
    expect(r.connectionDeltas).toEqual({ 'a->b#2': null });
  });

  it('rename an end of a `<-` connection keeps the arrow', () => {
    const r = ok(SRC, { op: 'rename', path: 'c', id: 'cc' });
    expect(r.text).toContain('b <- cc "back"');
    expect(r.connectionDeltas['c->b']).toBe('cc->b');
    expect(r.connectionDeltas['a<->c']).toBe('a<->cc');
    expect(r.connectionDeltas['b--c']).toBe('b--cc');
  });

  it('reconnect the source of `<-` (model from = c)', () => {
    const r = ok(SRC, { op: 'reconnect', id: 'c->b', from: { path: 'a' } });
    expect(r.text).toContain('b <- a "back"');
    expect(r.connectionDeltas['c->b']).toBe('a->b#3');
  });

  it('reconnect to a module port and away from it', () => {
    let r = ok(SRC, { op: 'reconnect', id: 'a->r.uart', to: { path: 'r', port: 'rf' } });
    expect(r.text).toContain('a -> r.rf');
    r = ok(SRC, { op: 'reconnect', id: 'a->r.uart', to: { path: 'c' } });
    expect(r.connectionDeltas['a->r.uart']).toBe('a->c');
  });

  it('reconnect to a port that does not exist is refused', () => {
    expect(edit(SRC, { op: 'reconnect', id: 'a->r.uart', to: { path: 'r', port: 'nope' } }).ok).toBe(false);
  });

  it('connect both directions and none', () => {
    const r = ok(SRC, [
      { op: 'connect', from: { path: 'c' }, to: { path: 'a' }, direction: 'both' },
      { op: 'connect', from: { path: 'c' }, to: { path: 'a' }, direction: 'none', label: 'x' },
    ]);
    expect(r.text).toContain('c <-> a');
    expect(r.text).toContain('c -- a "x"');
  });

  it('connection attributes: add, nested style, remove until block empty', () => {
    let t = ok(SRC, { op: 'setConnectionAttribute', id: 'b--c', key: 'style.stroke-dash', value: 3 }).text;
    t = ok(t, { op: 'setConnectionAttribute', id: 'b--c', key: 'type', value: 'bus' }).text;
    const c = model(t).connections.find((x) => x.id === 'b--c')!;
    expect(c.style).toEqual({ 'stroke-dash': 3 });
    expect(c.type).toBe('bus');
    t = ok(t, { op: 'setConnectionAttribute', id: 'b--c', key: 'style.stroke-dash' }).text;
    t = ok(t, { op: 'setConnectionAttribute', id: 'b--c', key: 'type' }).text;
    t = ok(t, { op: 'setConnectionAttribute', id: 'b--c', key: 'style' }).text;
    expect(fmt(t).text).toBe(t);
    expect(t).toMatch(/b -- c( \{ ?\})?\n/);
  });

  it('a connection attribute the checker rejects is refused', () => {
    expect(edit(SRC, { op: 'setConnectionAttribute', id: 'b--c', key: 'type', value: 3 }).ok).toBe(false);
    expect(edit(SRC, { op: 'setConnectionAttribute', id: 'b--c', key: 'style.colour', value: 'red' }).ok).toBe(false);
  });

  it('chains in unformatted input are split by normalization and become editable', () => {
    const src = 'a = rectangle\nb = rectangle\nc = rectangle\na -> b -> c "x"\n';
    const r = ok(src, { op: 'deleteConnection', id: 'a->b' });
    expect(model(r.text).connections.map((c) => c.id)).toEqual(['b->c']);
    expect(model(r.text).connections[0]!.label).toBe('x');
  });
});

// ---------------------------------------------------------------- shadowing and named connections

describe('shadowing and named connections', () => {
  const SRC = `farmer = person "Farmer"

node = container "Node" {
  mcu = rectangle "MCU"
  link = mcu -> farmer "talks"
}
`;

  it('adding an element that shadows the outer end of a named connection keeps the meaning', () => {
    const r = ok(SRC, { op: 'addElement', parent: 'node', id: 'farmer', kind: 'person' });
    const c = model(r.text).connections.find((x) => x.label === 'talks')!;
    expect(c.from.path).toBe('node.mcu');
    expect(c.to.path).toBe('farmer');
    expect(r.connectionDeltas['node.link']).toBe(c.id);
  });

  it('renaming an element so that it shadows the outer end', () => {
    const src = SRC.replace('mcu = rectangle "MCU"', 'mcu = rectangle "MCU"\n  other = rectangle "Other"');
    const r = ok(src, { op: 'rename', path: 'node.other', id: 'farmer' });
    const c = model(r.text).connections.find((x) => x.label === 'talks')!;
    expect(c.to.path).toBe('farmer');
  });

  it('fixed: renaming an element that has no label is refused (its default label changes with the id)', () => {
    const r = edit('a = rectangle\nb = rectangle "B"\na -> b\n', { op: 'rename', path: 'a', id: 'x' });
    expect(r.ok ? 'ok' : r.error).toBe('ok');
  });

  it('renaming a container with label-less children works', () => {
    const r = edit('n = container "N" { a = rectangle }\n', { op: 'rename', path: 'n', id: 'm' });
    expect(r.ok ? 'ok' : r.error).toBe('ok');
  });

  it('moving a named connection end into another container writes an absolute path', () => {
    const r = ok(SRC, { op: 'move', path: 'farmer', parent: 'node' });
    const c = model(r.text).connections.find((x) => x.label === 'talks')!;
    expect(c.to.path).toBe('node.farmer');
  });

  it('moving the container that holds the named connection', () => {
    const src = SRC + 'outer = container "Outer" { z = rectangle }\n';
    const r = ok(src, { op: 'move', path: 'node', parent: 'outer' });
    const c = model(r.text).connections.find((x) => x.label === 'talks')!;
    expect([c.from.path, c.to.path]).toEqual(['outer.node.mcu', 'farmer']);
    expect(r.connectionDeltas['node.link']).toBe('outer.node.link');
  });

  it('moving into a container that has a child with the same id as an outer end', () => {
    const src = SRC + 'outer = container "Outer" { farmer = rectangle }\n';
    const r = ok(src, { op: 'move', path: 'node', parent: 'outer' });
    const c = model(r.text).connections.find((x) => x.label === 'talks')!;
    expect([c.from.path, c.to.path]).toEqual(['outer.node.mcu', 'farmer']);
  });

  it('delete the far end of a named connection removes it', () => {
    const r = ok(SRC, { op: 'deleteElement', path: 'farmer' });
    expect(model(r.text).connections).toHaveLength(0);
    expect(r.connectionDeltas).toEqual({ 'node.link': null });
  });
});

// ---------------------------------------------------------------- comments

describe('comments in odd places', () => {
  it('a comment after a trailing comma inside a block survives every attribute edit', () => {
    const src = 'a = rectangle "A" {\n  tech: "x", # why\n  description: "d"\n}\n';
    for (const op of [
      { op: 'setAttribute', path: 'a', key: 'tech', value: 'y' },
      { op: 'setAttribute', path: 'a', key: 'description' },
      { op: 'setAttribute', path: 'a', key: 'link', value: 'https://x' },
      { op: 'setLabel', path: 'a', label: 'B' },
    ] as EditOp[]) {
      const r = ok(src, op);
      expect(r.text).toContain('# why');
    }
  });

  it('removing an attribute that carries a trailing comment: the comment is kept or reported', () => {
    const src = 'a = rectangle "A" {\n  tech: "x" # why\n  description: "d"\n}\n';
    const r = edit(src, { op: 'setAttribute', path: 'a', key: 'tech' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.text.includes('# why') || r.droppedComments.includes('# why')).toBe(true);
  });

  it('removing the last attribute of a body with a comment line inside', () => {
    const src = 'a = rectangle "A" {\n  # about tech\n  tech: "x"\n}\n';
    const r = edit(src, { op: 'setAttribute', path: 'a', key: 'tech' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.text.includes('# about tech') || r.droppedComments.includes('# about tech')).toBe(true);
  });

  it('a comment inside a style block survives removing the other style key', () => {
    const src = 'a = rectangle "A" {\n  style {\n    fill: "#eef" # brand\n    stroke: "#000"\n  }\n}\n';
    const r = ok(src, { op: 'setAttribute', path: 'a', key: 'style.stroke' });
    expect(r.text).toContain('# brand');
  });

  it('fixed: replacing a list that contains comments is refused instead of reporting the dropped comment', () => {
    const src = 'a = rectangle "A" {\n  tags: [\n    x, # first\n    y\n  ]\n}\nstyles {\n  tag x { fill: "#fff" }\n  tag y { fill: "#000" }\n}\n';
    expect(ok(src, { op: 'setLabel', path: 'a', label: 'B' }).text).toContain('# first');
    const r = edit(src, { op: 'setAttribute', path: 'a', key: 'tags', value: ['y'] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.text.includes('# first') || r.droppedComments.includes('# first')).toBe(true);
  });

  it('a comment after a closing brace on a moved element moves with it', () => {
    const src = 'a = container "A" {\n  b = rectangle\n} # about a\nc = container "C" { d = rectangle }\n';
    const r = ok(src, { op: 'move', path: 'a', parent: 'c' });
    expect(r.text).toContain('# about a');
  });

  it('a comment on a connection that moves to another container travels with it', () => {
    const src = 'n = container "N" {\n  a = rectangle\n  b = rectangle\n  a -> b # the link\n}\nm = container "M" { z = rectangle }\n';
    const r = ok(src, { op: 'move', path: 'n.b', parent: 'm' });
    expect(r.text).toMatch(/n\.a -> m\.b # the link/);
  });

  it('a hash inside a string is not a comment', () => {
    const src = 'a = rectangle "A #1" { style { fill: "#eef" } }\nb = rectangle "B"\na -> b "#tag"\n';
    const r = ok(src, [
      { op: 'rename', path: 'a', id: 'aa' },
      { op: 'deleteConnection', id: 'aa->b' },
      { op: 'addElement', parent: '', id: 'c', kind: 'rectangle', label: '# not a comment' },
    ]);
    expect(r.droppedComments).toEqual([]);
    expect(model(r.text).elements.get('c')!.label).toBe('# not a comment');
  });

  it('lines starting with # inside a triple-quoted string are not comments (delete next statement)', () => {
    const src = 'a = container "A" {\n  description: """\nNotes\n# heading"""\n  b = rectangle "B"\n}\n';
    const f = fmt(src);
    expect(f.error).toBeUndefined();
    const r = edit(f.text!, { op: 'deleteElement', path: 'a.b' });
    expect(r.ok ? 'ok' : r.error).toBe('ok');
    if (r.ok) expect(model(r.text).elements.get('a')!.description).toBe('Notes\n# heading');
  });

  it('lines starting with # inside a triple-quoted string are not comments (add into the body)', () => {
    const src = 'a = container "A" {\n  description: """\nNotes\n# heading"""\n}\n';
    const r = edit(src, { op: 'addElement', parent: 'a', id: 'b', kind: 'rectangle' });
    expect(r.ok ? 'ok' : r.error).toBe('ok');
  });

  it('lines starting with # inside a triple-quoted string (add at the end of file)', () => {
    const src = 'title: """\n# Big title"""\n';
    const r = edit(src, { op: 'addElement', parent: '', id: 'b', kind: 'rectangle' });
    expect(r.ok ? 'ok' : r.error).toBe('ok');
  });
});

// ---------------------------------------------------------------- values and ids

describe('values, ids, strings', () => {
  const SRC = 'a = rectangle "A"\nb = container "B" { c = rectangle "C" }\na -> b.c\n';

  it('labels with quotes, backslashes, tabs, newlines and unicode round-trip', () => {
    for (const label of ['say "hi"', 'C:\\path\\', 'tab\there', 'two\nlines', 'é ✓ 中文', '"""', '', ' ']) {
      const r = ok(SRC, { op: 'setLabel', path: 'a', label });
      expect(model(r.text).elements.get('a')!.label).toBe(label);
    }
  });

  it('fixed: a label pasted with Windows line endings is accepted', () => {
    const r = edit(SRC, { op: 'setLabel', path: 'a', label: 'two\r\nlines' });
    expect(r.ok ? 'ok' : r.error).toBe('ok');
  });

  it('a triple-quoted label is replaced', () => {
    const src = 'a = rectangle """multi\nline"""\n';
    const r = ok(src, { op: 'setLabel', path: 'a', label: 'one' });
    expect(model(r.text).elements.get('a')!.label).toBe('one');
  });

  it('numbers: decimals, negatives, large and small', () => {
    for (const v of [0.1 + 0.2, -3, 1e21, 1e-7, 123456789.123]) {
      const r = ok(SRC, { op: 'setAttribute', path: 'a', key: 'metadata.v', value: v });
      expect(model(r.text).elements.get('a')!.metadata.v).toBe(v);
    }
  });

  it('nested values in metadata: lists of blocks, empty block, empty list', () => {
    for (const v of [[], {}, { x: [1, 2] }, [true, 'x', 2]]) {
      const r = edit(SRC, { op: 'setAttribute', path: 'a', key: 'metadata.v', value: v as never });
      expect(r.ok ? 'ok' : r.error).toBe('ok');
    }
  });

  it('keyword ids: rename to a keyword', () => {
    for (const id of ['port', 'kind', 'module', 'library', 'styles', 'tag']) {
      const r = edit(SRC, { op: 'rename', path: 'b.c', id });
      expect(r.ok ? 'ok' : `${id}: ${r.error}`).toBe('ok');
    }
  });

  it('hyphenated ids work in rename and connect', () => {
    const r = ok(SRC, [
      { op: 'rename', path: 'a', id: 'my-node' },
      { op: 'connect', from: { path: 'my-node' }, to: { path: 'b' }, direction: 'none' },
    ]);
    expect(r.text).toContain('my-node -- b');
  });

  it('invalid ids are refused', () => {
    for (const id of ['-a', 'a-', '1a', 'a.b', 'a b', '']) expect(edit(SRC, { op: 'rename', path: 'a', id }).ok).toBe(false);
  });

  it('setAttribute with an invalid key is refused, not thrown', () => {
    for (const key of ['a.b.c', '', 'style.', '.x']) expect(edit(SRC, { op: 'setAttribute', path: 'a', key, value: 1 }).ok).toBe(false);
  });

  it('setting metadata.x where metadata is not a block is refused', () => {
    expect(edit('a = rectangle { metadata: 3 }\n', { op: 'setAttribute', path: 'a', key: 'metadata.x', value: 1 }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------- bodies

describe('bodies', () => {
  it('removing every attribute leaves a stable file', () => {
    const src = 'a = rectangle "A" { tech: "t", description: "d" }\n';
    let t = ok(src, { op: 'setAttribute', path: 'a', key: 'tech' }).text;
    t = ok(t, { op: 'setAttribute', path: 'a', key: 'description' }).text;
    expect(fmt(t).text).toBe(t);
    expect(model(t).elements.get('a')!.label).toBe('A');
  });

  it('adding into an element with an empty body `{ }`', () => {
    const r = ok('a = container "A" { }\n', { op: 'addElement', parent: 'a', id: 'b', kind: 'rectangle' });
    expect(model(r.text).elements.has('a.b')).toBe(true);
  });

  it('adding into a body-less element with a trailing comment', () => {
    const r = ok('a = container "A" # note\nz = rectangle\n', { op: 'addElement', parent: 'a', id: 'b', kind: 'rectangle' });
    expect(r.text).toContain('# note');
    expect(model(r.text).elements.has('a.b')).toBe(true);
  });

  it('fixed: moving an element with a trailing comment into a body-less element is refused (the comment swallows the closing brace)', () => {
    const r = ok('a = container "A"\nb = rectangle "B" { tech: "t" } # bee\n', { op: 'move', path: 'b', parent: 'a' });
    expect(model(r.text).elements.get('a.b')!.tech).toBe('t');
    expect(r.text).toContain('# bee');
  });

  it('moving the last child out leaves an empty but valid container', () => {
    const r = ok('a = container "A" { b = rectangle }\n', { op: 'move', path: 'a.b', parent: '' });
    expect(fmt(r.text).text).toBe(r.text);
  });

  it('adding parts to a module instance is refused', () => {
    expect(edit('r = RadioLink\n', { op: 'addElement', parent: 'r', id: 'x', kind: 'rectangle' }).ok).toBe(false);
  });

  it('fixed: adding a module instance whose module has inner connections is refused', () => {
    const r = ok('a = rectangle\n', { op: 'addElement', parent: '', id: 'r', kind: 'RadioLink' });
    expect(model(r.text).elements.has('r.tx')).toBe(true);
  });

  it('fixed: setKind to a module (with inner connections) and back is refused', () => {
    let t = ok('a = rectangle "A"\nb = rectangle\nb -> a\n', { op: 'setKind', path: 'a', kind: 'RadioLink' }).text;
    expect(model(t).elements.has('a.tx')).toBe(true);
    t = ok(t, { op: 'setKind', path: 'a', kind: 'rectangle' }).text;
    expect(model(t).elements.has('a.tx')).toBe(false);
  });

  it('setKind to a module on a container with children is refused', () => {
    expect(edit('a = container { b = rectangle }\n', { op: 'setKind', path: 'a', kind: 'RadioLink' }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------- delta composition

describe('applyEdits: delta composition', () => {
  const SRC = 'a = rectangle "A"\nb = rectangle "B"\na -> b\n';

  it('fixed: rename a then back reports an identity delta', () => {
    const r = ok(SRC, [
      { op: 'rename', path: 'a', id: 'x' },
      { op: 'rename', path: 'x', id: 'a' },
    ]);
    expect(r.text).toBe(fmt(SRC).text);
    expect(r.idDeltas).toEqual({});
    expect(r.connectionDeltas).toEqual({});
  });

  it('fixed: add then rename reports a delta for a path that did not exist before the batch', () => {
    const r = ok(SRC, [
      { op: 'addElement', parent: '', id: 'n', kind: 'rectangle', label: 'N' },
      { op: 'rename', path: 'n', id: 'm' },
    ]);
    expect(r.idDeltas).toEqual({});
  });

  it('fixed: move then delete reports the element as deleted', () => {
    const src = 'c = container "C" { z = rectangle }\n' + SRC;
    const r = ok(src, [
      { op: 'move', path: 'a', parent: 'c' },
      { op: 'deleteElement', path: 'c.a' },
    ]);
    // The connection is gone: its original id maps to null.
    expect(r.connectionDeltas).toEqual({ 'a->b': null });
    // The element is gone too: it maps to null, like connections.
    expect(r.idDeltas['a']).toBeNull();
  });

  it('rename a, then rename b to a (reusing the old id)', () => {
    const r = ok(SRC, [
      { op: 'rename', path: 'a', id: 'x' },
      { op: 'rename', path: 'b', id: 'a' },
    ]);
    expect(r.idDeltas).toEqual({ a: 'x', b: 'a' });
    expect(r.connectionDeltas).toEqual({ 'a->b': 'x->a' });
  });

  it('swap a and b via a temp id', () => {
    const r = ok(SRC, [
      { op: 'rename', path: 'a', id: 't' },
      { op: 'rename', path: 'b', id: 'a' },
      { op: 'rename', path: 't', id: 'b' },
    ]);
    expect(r.idDeltas).toEqual({ a: 'b', b: 'a' });
    expect(r.connectionDeltas).toEqual({ 'a->b': 'b->a' });
  });

  it('fixed: connect then delete reports a null delta for a connection that never existed before the batch', () => {
    const r = ok(SRC, [
      { op: 'connect', from: { path: 'b' }, to: { path: 'a' } },
      { op: 'deleteConnection', id: 'b->a' },
    ]);
    expect(r.connectionDeltas).toEqual({});
    expect(r.text).toBe(fmt(SRC).text);
  });

  it('a refused op in the middle refuses the whole batch', () => {
    const r = edit(SRC, [
      { op: 'rename', path: 'a', id: 'x' },
      { op: 'rename', path: 'a', id: 'y' },
    ]);
    expect(r.ok).toBe(false);
  });
});

// ---------------------------------------------------------------- formatter fuzz

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function genDoc(r: () => number): string {
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
  let n = 0;
  const cm = () => (r() < 0.35 ? ` # c${n++}` : '');
  const lineCm = (ind: string) => (r() < 0.25 ? `${ind}# l${n++}\n` : '');
  const ids: string[] = [];
  const elem = (depth: number, ind: string): string => {
    const id = `e${n++}`;
    if (depth === 0) ids.push(id);
    let s = lineCm(ind) + `${ind}${id} = ${pick(['rectangle', 'container', 'service'])}${r() < 0.5 ? ` "L${id}"` : ''}`;
    if (r() < 0.6) {
      const kids: string[] = [];
      const k = Math.floor(r() * 4);
      for (let i = 0; i < k; i++) {
        const t = r();
        if (t < 0.3) kids.push(lineCm(ind + '  ') + `${ind}  tech: "t${n++}"${r() < 0.3 ? ',' : ''}${cm()}`);
        else if (t < 0.45) kids.push(`${ind}  tags: [${r() < 0.5 ? `\n${ind}    a,${cm()}\n${ind}    b${cm()}\n${ind}  ` : 'a, b'}]${cm()}`);
        else if (t < 0.6) kids.push(`${ind}  style {${cm()}\n${ind}    fill: "#fff"${cm()}\n${ind}  }${cm()}`);
        else if (depth < 3) kids.push(elem(depth + 1, ind + '  '));
      }
      if (r() < 0.2) kids.push(`${ind}  # dangling${n++}`);
      s += kids.length || r() < 0.5 ? ` {${cm()}\n${kids.join('\n')}\n${ind}}` : ' { }';
    }
    return s + cm();
  };
  const tops: string[] = [];
  const k = 2 + Math.floor(r() * 4);
  for (let i = 0; i < k; i++) tops.push(elem(0, ''));
  const topIds = ids.slice();
  for (let i = 0; i < 3 && topIds.length > 1; i++) {
    const a = pick(topIds);
    const b = pick(topIds);
    tops.push(lineCm('') + `${a} ${pick(['->', '<-', '<->', '--'])} ${b}${r() < 0.5 ? ' "x"' : ''}${r() < 0.3 ? ` {${cm()}\n  type: "t"${cm()}\n}` : ''}${cm()}`);
  }
  if (r() < 0.3) tops.push(`# end${n++}`);
  return tops.join(r() < 0.5 ? '\n' : '\n\n') + '\n';
}

let lastUnexpected: [string, number][] = [];

describe('formatter fuzz: comments in random places', () => {
  it('fmt is idempotent and never loses a comment (300 random docs)', () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 300; seed++) {
      const doc = genDoc(rng(seed));
      if (parseFile(FILE, doc).diagnostics.length) continue;
      const f1 = fmt(doc);
      if (f1.error) {
        failures.push(`seed ${seed}: refused: ${f1.error}\n${doc}`);
        continue;
      }
      const f2 = fmt(f1.text!);
      if (f2.text !== f1.text) failures.push(`seed ${seed}: not idempotent\n--- in\n${doc}--- once\n${f1.text}--- twice\n${f2.text}`);
      if (JSON.stringify(commentTexts(doc)) !== JSON.stringify(commentTexts(f1.text!))) failures.push(`seed ${seed}: comments changed\n${doc}`);
    }
    expect(failures.slice(0, 2).join('\n\n')).toBe('');
  });

  it('random edits on random docs: every accepted edit keeps all comments not reported dropped (200 docs)', () => {
    const failures: string[] = [];
    let accepted = 0;
    let refused = 0;
    const reasons = new Map<string, number>();
    const examples = new Map<string, string>();
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed * 7919);
      const doc = genDoc(r);
      if (parseFile(FILE, doc).diagnostics.length || fmt(doc).error) continue;
      const els = [...model(doc).elements.keys()];
      if (!els.length) continue;
      const p = els[Math.floor(r() * els.length)]!;
      const q = els[Math.floor(r() * els.length)]!;
      const ops: EditOp[] = [
        { op: 'rename', path: p, id: 'renamed' },
        { op: 'deleteElement', path: p },
        { op: 'move', path: p, parent: '' },
        { op: 'move', path: p, parent: q },
        { op: 'setAttribute', path: p, key: 'tech' },
        { op: 'setAttribute', path: p, key: 'tags' },
        { op: 'setAttribute', path: p, key: 'style.fill' },
        { op: 'setAttribute', path: p, key: 'style.fill', value: '#000' },
        { op: 'addElement', parent: p, id: 'added', kind: 'rectangle' },
        { op: 'connect', from: { path: p }, to: { path: q } },
      ];
      for (const op of ops) {
        const res = edit(doc, op);
        if (!res.ok) {
          refused++;
          const key = `${op.op}: ${res.error.replace(/`[^`]*`/g, '`_`').slice(0, 90)}`;
          reasons.set(key, (reasons.get(key) ?? 0) + 1);
          if (!examples.has(key)) examples.set(key, `${JSON.stringify(op)}\n${res.error}\n${fmt(doc).text}`);
          continue;
        }
        accepted++;
        const want = commentTexts(doc);
        for (const d of res.droppedComments) want.splice(want.indexOf(d), 1);
        if (JSON.stringify(want) !== JSON.stringify(commentTexts(res.text))) failures.push(`seed ${seed} ${JSON.stringify(op)}`);
      }
    }
    // Refusals that are not legitimate (moving into itself, no-op attributes, existing ids) show up here.
    const unexpected = [...reasons].filter(([k]) => !/into itself|already exists|internal: the edit produced/.test(k));
    console.log(`random edits: accepted ${accepted}, refused ${refused}`, Object.fromEntries(reasons));
    if (process.env.REVIEW_DEBUG) for (const [k, v] of examples) console.log(`==== ${k}\n${v}`);
    expect(failures).toEqual([]);
    lastUnexpected = unexpected;
  });

  it('fixed: random edits on random valid docs are not refused for no good reason', () => {
    expect(lastUnexpected).toEqual([]);
  });
});

// ---------------------------------------------------------------- performance

describe('performance', () => {
  it('a 50-op batch on the camera-pipeline corpus', () => {
    const text = readFileSync(join(import.meta.dirname, '../../../corpus/camera-pipeline/pipeline.abs'), 'utf8');
    const ops: EditOp[] = [];
    for (let i = 0; i < 10; i++) {
      ops.push({ op: 'addElement', parent: 'soc.cpu', id: `w${i}`, kind: 'service', label: `Worker ${i}` });
      ops.push({ op: 'connect', from: { path: `soc.cpu.w${i}` }, to: { path: 'hmi' }, label: 'stats' });
      ops.push({ op: 'setAttribute', path: `soc.cpu.w${i}`, key: 'tech', value: 'Rust' });
      ops.push({ op: 'rename', path: `soc.cpu.w${i}`, id: `worker${i}` });
      ops.push({ op: 'setLabel', path: 'plc', label: `PLC ${i}` });
    }
    const t0 = performance.now();
    const r = ok(text, ops, 'pipeline.abs');
    const ms = performance.now() - t0;
    console.log(`50-op batch: ${ms.toFixed(0)} ms total, ${(ms / 50).toFixed(1)} ms per edit; result ${r.text.split('\n').length} lines`);
    const t1 = performance.now();
    ok(text, { op: 'move', path: 'soc.fabric.isp', parent: '' }, 'pipeline.abs');
    console.log(`single move on pipeline: ${(performance.now() - t1).toFixed(1)} ms`);
    expect(ms / 50).toBeLessThan(200);
  });
});
