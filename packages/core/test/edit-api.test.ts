import { describe, expect, it } from 'vitest';
import { applyEdit, applyEdits, buildProject, walkElements, type EditOp, type EditResult, type EditSuccess } from '../src/index.js';
import { projectFor } from './edit-shim.js';

const FILE = 'system.abs';
const SRC = `title: "API"

# The gateway.
gw = container "Gateway" {
  radio = rectangle "Radio"
  cpu   = rectangle "CPU"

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

function edit(op: EditOp | EditOp[], text = SRC): EditResult {
  const project = projectFor(FILE, text);
  return Array.isArray(op) ? applyEdits(project, FILE, op) : applyEdit(project, FILE, op);
}

function ok(op: EditOp | EditOp[], text = SRC): EditSuccess {
  const r = edit(op, text);
  if (!r.ok) throw new Error(r.error);
  return r;
}

function model(text: string) {
  const p = buildProject(projectFor(FILE, text));
  const d = p.diagrams.find((x) => x.file === FILE)!;
  return { elements: new Map([...walkElements(d.elements)].map((e) => [e.path, e])), connections: d.connections, errors: p.diagnostics.filter((x) => x.severity === 'error') };
}

describe('applyEdit: elements', () => {
  it('sets, changes and removes a label', () => {
    expect(ok({ op: 'setLabel', path: 'gw.cpu', label: 'Main CPU' }).text).toMatch(/cpu\s+= rectangle\s+"Main CPU"/);
    const t = ok({ op: 'setLabel', path: 'gw.cpu' }).text;
    expect(t).toMatch(/cpu\s+= rectangle\n/);
    expect(model(t).elements.get('gw.cpu')!.label).toBe('cpu');
    expect(ok({ op: 'setLabel', path: 'gw.cpu', label: 'two\nlines' }).text).toContain('"two\\nlines"');
  });

  it('changes the kind, and refuses an unknown one with the checker message', () => {
    expect(ok({ op: 'setKind', path: 'cloud.db', kind: 'queue' }).text).toMatch(/db\s+= queue\s+"DB"/);
    const r = edit({ op: 'setKind', path: 'cloud.db', kind: 'cylindr' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/would cause an error: unknown kind `cylindr`.*Did you mean `cylinder`/);
  });

  it('sets typed attribute values: strings, booleans, numbers, lists, blocks', () => {
    let t = ok({ op: 'setAttribute', path: 'cloud.db', key: 'tags', value: ['critical', 'storage'] }).text;
    t = ok({ op: 'setAttribute', path: 'cloud.db', key: 'metadata.replicas', value: 3 }, t).text;
    t = ok({ op: 'setAttribute', path: 'cloud.db', key: 'style', value: { fill: '#eef', 'stroke-width': 2 } }, t).text;
    t = ok({ op: 'setAttribute', path: 'gw', key: 'collapsed', value: true }, t).text;
    const db = model(t).elements.get('cloud.db')!;
    expect(db.tags).toEqual(['critical', 'storage']);
    expect(db.metadata).toEqual({ replicas: 3 });
    expect(db.style).toEqual({ fill: '#eef', 'stroke-width': 2 });
    expect(model(t).elements.get('gw')!.collapsed).toBe(true);
  });

  it('refuses a value the checker rejects', () => {
    const r = edit({ op: 'setAttribute', path: 'gw', key: 'collapsed', value: 'yes' });
    expect(!r.ok && r.error).toMatch(/`collapsed` must be `true` or `false`/);
    expect(edit({ op: 'setAttribute', path: 'gw', key: 'colour', value: 'red' }).ok).toBe(false);
  });

  it('sets a diagram attribute with path ""', () => {
    expect(ok({ op: 'setAttribute', path: '', key: 'title', value: 'Renamed' }).text).toMatch(/^title: "Renamed"/);
  });

  it('sets attributes on a module instance but refuses parts inside it', () => {
    expect(ok({ op: 'setAttribute', path: 'radio2', key: 'collapsed', value: false }).text).toMatch(/radio2 = RadioLink "Uplink" \{ collapsed: false \}/);
    expect(edit({ op: 'addElement', parent: 'radio2', id: 'x', kind: 'rectangle' }).ok).toBe(false);
    const r = edit({ op: 'setLabel', path: 'radio2.tx', label: 'X' });
    expect(!r.ok && r.error).toMatch(/part of module `RadioLink`; edit the module instead/);
  });

  it('reports id deltas for a move, including module instance parts', () => {
    const r = ok({ op: 'move', path: 'radio2', parent: 'gw' });
    expect(r.idDeltas).toMatchObject({ radio2: 'gw.radio2', 'radio2.tx': 'gw.radio2.tx', 'radio2.ant': 'gw.radio2.ant' });
  });
});

describe('applyEdit: connections', () => {
  const ids = (text: string) => model(text).connections.filter((c) => c.span.file === FILE).map((c) => c.id);

  it('uses the model ids', () => {
    expect(ids(SRC)).toEqual(['gw.radio->gw.cpu', 'cloud.api->cloud.db', 'gw.cpu->cloud.api']);
  });

  it('connects with a direction and to a module port', () => {
    const t = ok({ op: 'connect', from: { path: 'gw.cpu' }, to: { path: 'radio2', port: 'uart' }, direction: 'both', label: 'serial' }).text;
    expect(t).toMatch(/^gw\.cpu <-> radio2\.uart "serial"$/m);
  });

  it('relabels, removes a label and sets attributes', () => {
    let t = ok({ op: 'setConnectionLabel', id: 'cloud.api->cloud.db', label: 'SQL' }).text;
    expect(t).toMatch(/api -> db "SQL"/);
    t = ok({ op: 'setConnectionLabel', id: 'gw.radio->gw.cpu' }, t).text;
    expect(t).toMatch(/radio -> cpu \{ type: "bus" \} # the link/);
    t = ok({ op: 'setConnectionAttribute', id: 'cloud.api->cloud.db', key: 'style.stroke-dash', value: 4 }, t).text;
    expect(model(t).connections.find((c) => c.id === 'cloud.api->cloud.db')!.style).toEqual({ 'stroke-dash': 4 });
  });

  it('removes a style block (and an emptied body) with its last key', () => {
    let t = ok({ op: 'setAttribute', path: 'cloud.db', key: 'style.fill', value: '#eef' }).text;
    t = ok({ op: 'setAttribute', path: 'cloud.db', key: 'style.bold', value: false }, t).text;
    t = ok({ op: 'setAttribute', path: 'cloud.db', key: 'style.fill' }, t).text;
    expect(t).toMatch(/db\s+= cylinder "DB"\s+\{ style \{ bold: false \} \}/);
    t = ok({ op: 'setAttribute', path: 'cloud.db', key: 'style.bold' }, t).text;
    expect(t).toMatch(/db\s+= cylinder "DB"$/m);
    expect(t).toBe(SRC);
    // A connection: the body goes too, unless something else is in it.
    let c = ok({ op: 'setConnectionAttribute', id: 'cloud.api->cloud.db', key: 'style.stroke', value: '#c00' }).text;
    c = ok({ op: 'setConnectionAttribute', id: 'cloud.api->cloud.db', key: 'style.stroke' }, c).text;
    expect(c).toBe(SRC);
    c = ok({ op: 'setConnectionAttribute', id: 'gw.radio->gw.cpu', key: 'style.stroke', value: '#c00' }).text;
    c = ok({ op: 'setConnectionAttribute', id: 'gw.radio->gw.cpu', key: 'style.stroke' }, c).text;
    expect(c).toBe(SRC);
  });

  it('writes tags as bare names when it can', () => {
    const t = ok({ op: 'setAttribute', path: 'cloud.db', key: 'tags', value: ['critical', 'edge-tier', 'two words'] }).text;
    expect(t).toMatch(/tags: \["critical", "edge-tier", "two words"\]/);
    const u = ok({ op: 'setAttribute', path: 'cloud.db', key: 'tags', value: ['critical', 'edge-tier'] }).text;
    expect(u).toMatch(/tags: \[critical, edge-tier\]/);
    expect(model(u).elements.get("cloud.db")!.tags).toEqual(['critical', 'edge-tier']);
  });

  it('keeps a style block that holds a comment, and the comment', () => {
    const src = SRC.replace('db  = cylinder "DB"', 'db  = cylinder "DB" {\n    style {\n      fill: "#eef" # pale\n    }\n  }');
    const r = ok({ op: 'setAttribute', path: 'cloud.db', key: 'style.fill' }, src);
    expect(r.droppedComments).toEqual([]);
    expect(r.text).toMatch(/style \{\n\s+# pale\n\s+\}/);
  });

  it('re-points a connection and reports its new id', () => {
    const r = ok({ op: 'reconnect', id: 'gw.cpu->cloud.api', to: { path: 'cloud.db' } });
    expect(r.text).toMatch(/^gw\.cpu -> cloud\.db "MQTT"$/m);
    expect(r.connectionDeltas).toEqual({ 'gw.cpu->cloud.api': 'gw.cpu->cloud.db' });
    // Both ends now inside the cloud: it moves there, comments and all.
    const r2 = ok({ op: 'reconnect', id: 'gw.radio->gw.cpu', from: { path: 'cloud.db' }, to: { path: 'cloud.api' } });
    expect(r2.text).toMatch(/cloud = container "Cloud" \{[\s\S]*db -> api "SPI" \{ type: "bus" \} # the link/);
  });

  it('deletes a connection with its comment', () => {
    const r = ok({ op: 'deleteConnection', id: 'gw.radio->gw.cpu' });
    expect(r.droppedComments).toEqual(['# the link']);
    expect(r.connectionDeltas).toEqual({ 'gw.radio->gw.cpu': null });
    expect(ids(r.text)).toEqual(['cloud.api->cloud.db', 'gw.cpu->cloud.api']);
  });

  it('refuses unknown connections', () => {
    const r = edit({ op: 'deleteConnection', id: 'nope' });
    expect(!r.ok && r.error).toMatch(/no connection `nope`/);
  });

  it('renaming an end renames the connection id', () => {
    expect(ok({ op: 'rename', path: 'cloud.db', id: 'store' }).connectionDeltas).toEqual({ 'cloud.api->cloud.db': 'cloud.api->cloud.store' });
  });
});

describe('applyEdits', () => {
  it('applies a batch and composes the deltas', () => {
    const r = ok([
      { op: 'addElement', parent: 'cloud', id: 'cache', kind: 'cylinder', label: 'Cache' },
      { op: 'connect', from: { path: 'cloud.api' }, to: { path: 'cloud.cache' } },
      { op: 'rename', path: 'cloud', id: 'backend' },
      { op: 'rename', path: 'backend.cache', id: 'redis' },
    ]);
    expect(r.idDeltas).toMatchObject({ cloud: 'backend', 'cloud.api': 'backend.api', 'cloud.db': 'backend.db' });
    expect(r.connectionDeltas['cloud.api->cloud.db']).toBe('backend.api->backend.db');
    expect(model(r.text).connections.map((c) => c.id)).toContain('backend.api->backend.redis');
    expect(r.changed).toBe(true);
  });

  it('is all or nothing', () => {
    const r = edit([
      { op: 'addElement', parent: '', id: 'x', kind: 'rectangle' },
      { op: 'addElement', parent: '', id: 'x', kind: 'rectangle' },
    ]);
    expect(!r.ok && r.error).toMatch(/`x` already exists/);
  });

  it('reports no change for an edit that changes nothing', () => {
    expect(ok({ op: 'setAttribute', path: 'gw', key: 'description' }).changed).toBe(false);
  });
});
