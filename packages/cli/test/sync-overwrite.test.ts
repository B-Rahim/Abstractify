import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildProject, type ProjectInput } from '@abstractify/core';
import { layoutDiagram, moveNodes, type Sidecar } from '@abstractify/layout';
import { EditorModel } from '@abstractify/editor/model';
import { versionOf, Workspace } from '../src/workspace.js';

/**
 * Item 14 (docs/canvas-feedback.md), against the real server rules: another
 * program (git, an agent) changes a diagram's text and its layout file together
 * while the editor is open. The editor hears the two changes one after the
 * other, in either order. Whatever the order, the other program's layout must
 * survive: a layout may only be written on top of the layout it was made from,
 * and for the text it was laid out for.
 */
const YML = 'name: t\nroot: main.abs\n';
const T1 = 'web = rectangle "Web"\napi = rectangle "API"\nweb -> api\n';
const T2 = T1 + 'extra = rectangle "Extra"\napi -> extra\n';

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

/** The layout the other program writes with T2: laid out for T2, with a human's positions. */
async function otherLayout(): Promise<string> {
  const input = { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: T2 }] } as unknown as ProjectInput;
  const { sidecar } = await layoutDiagram(buildProject(input).diagrams[0]!);
  const moved = moveNodes(sidecar, '', [
    { id: 'web', x: 900, y: 900 },
    { id: 'extra', x: 1200, y: 40 },
  ]);
  return JSON.stringify(moved, null, 1) + '\n';
}

const settle = async (m: EditorModel) => {
  for (let i = 0; i < 6; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 30));
  }
};

async function opened() {
  const dir = mkdtempSync(join(tmpdir(), 'abs-sync-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'abstractify.yml'), YML);
  writeFileSync(join(dir, 'main.abs'), T1);
  const ws = new Workspace(dir);
  const m = new EditorModel(ws.snapshot(), { write: async (...args: Parameters<Workspace['write']>) => ws.write(...args) }, () => {});
  await m.rebuild('loaded');
  await settle(m);
  const read = (f: string) => readFileSync(join(dir, f), 'utf8');
  /** Another program writes a file; the change the server's watcher would report, if the file still holds it then. */
  const outside = (file: string, text: string) => {
    writeFileSync(join(dir, file), text);
    return () => (read(file) === text ? { file, text, version: versionOf(text) } : undefined);
  };
  const at = (id: string) => {
    const n = (JSON.parse(read('main.layout.json')) as Sidecar).views['']!.view.nodes.find((x) => x.id === id);
    return n && { x: n.x, y: n.y };
  };
  return { m, outside, at, read };
}

describe('text and layout changed together outside the editor (item 14)', () => {
  it('text heard first: the editor does not write its layout over the new one', async () => {
    const { m, outside, at } = await opened();
    const L2 = await otherLayout();
    const text = outside('main.abs', T2);
    const lay = outside('main.layout.json', L2);
    m.external(text()!);
    await settle(m);
    const c = lay();
    if (c) m.external(c);
    await settle(m);
    expect(at('web')).toEqual({ x: 900, y: 900 });
    expect(at('extra')).toEqual({ x: 1200, y: 40 });
  });

  it('layout heard first: the editor does not re-lay it out for the old text and save that', async () => {
    const { m, outside, at } = await opened();
    const L2 = await otherLayout();
    const text = outside('main.abs', T2);
    const lay = outside('main.layout.json', L2);
    m.external(lay()!);
    await settle(m);
    const c = text();
    if (c) m.external(c);
    await settle(m);
    expect(at('web')).toEqual({ x: 900, y: 900 });
    expect(at('extra')).toEqual({ x: 1200, y: 40 });
  });

  it('the editor still saves its own layout changes, and edits with their layout', async () => {
    const { m, at, read } = await opened();
    m.move('main.abs', '', [{ id: 'web', x: 640, y: 20 }]);
    await settle(m);
    expect(at('web')).toEqual({ x: 640, y: 20 });
    const r = m.edit('main.abs', [{ op: 'addElement', parent: '', id: 'db', kind: 'cylinder', label: 'DB' }], { place: () => ({ view: '', moves: [{ id: 'db', x: 300, y: 500 }] }) });
    expect(r).toMatchObject({ ok: true });
    await settle(m);
    expect(read('main.abs')).toMatch(/db\s+= cylinder\s+"DB"/);
    expect(at('db')).toEqual({ x: 300, y: 500 });
    expect(at('web')).toEqual({ x: 640, y: 20 });
  });
});

describe('a layout save queued before another tab\'s layout arrives (found with loose arrows)', () => {
  it('is dropped: it was built from the layout the other tab replaced', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'abs-sync-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'abstractify.yml'), YML);
    writeFileSync(join(dir, 'main.abs'), T1);
    writeFileSync(join(dir, 'other.abs'), 'q = rectangle "Q"\n');
    const ws = new Workspace(dir);
    // Tab B's writes wait at a gate, so its saves queue up behind one another.
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    let gated = false;
    const b = new EditorModel(ws.snapshot(), { write: async (...a: Parameters<Workspace['write']>) => (gated && (await gate), ws.write(...a)) }, () => {});
    await b.rebuild('loaded');
    await settle(b);
    const read = (f: string) => readFileSync(join(dir, f), 'utf8');
    // B moves something in another diagram: that save waits at the gate, holding the queue.
    gated = true;
    b.move('other.abs', '', [{ id: 'q', x: 300, y: 300 }]);
    await new Promise((r) => setTimeout(r, 50));
    // Tab A writes new text, then a layout for it with a human's positions.
    const L2 = await otherLayout();
    const t = ws.write('main.abs', T2, versionOf(T1));
    expect(t.ok).toBe(true);
    const l = ws.write('main.layout.json', L2, versionOf(read('main.layout.json')), { file: 'main.abs', version: versionOf(T2) });
    expect(l.ok).toBe(true);
    // B hears the text first and lays it out with its old layout (its save queues), then hears the layout.
    b.external({ file: 'main.abs', text: T2, version: versionOf(T2) });
    await new Promise((r) => setTimeout(r, 1500)); // laid out, save queued behind the gate
    b.external({ file: 'main.layout.json', text: L2, version: versionOf(L2) });
    open();
    await settle(b);
    const at = (id: string) => (JSON.parse(read('main.layout.json')) as Sidecar).views['']!.view.nodes.find((x) => x.id === id);
    expect(at('web')).toMatchObject({ x: 900, y: 900 });
    expect(at('extra')).toMatchObject({ x: 1200, y: 40 });
    expect(JSON.parse(read('other.layout.json')).views[''].view.nodes[0]).toMatchObject({ x: 300, y: 300 });
  });
});
