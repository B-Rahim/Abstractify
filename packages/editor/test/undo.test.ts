import { describe, expect, it } from 'vitest';
import { moveNodes, type Sidecar } from '@abstractify/layout';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, TYPING_MERGE_MS, type ModelState } from '../src/model';

const TEXT = '# the web tier\nweb = rectangle "Web"\napi = rectangle "API"\nbox = container "Box" {\n  db = cylinder "DB"\n}\nweb -> api\n';

/** A server in memory with versioned files, as in model.test.ts. */
function setup(text = TEXT) {
  const disk = new Map<string, string>([['main.abs', text]]);
  let n = 0;
  const versions = new Map<string, string>([['main.abs', 'v0']]);
  const io = {
    async write(file: string, t: string, base: string | null, layoutFor?: { file: string; version: string | null }): Promise<WriteResult> {
      const stale = (versions.get(file) ?? null) !== base || (!!layoutFor && (versions.get(layoutFor.file) ?? null) !== layoutFor.version);
      if (stale) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null, ...(layoutFor ? { textVersion: versions.get(layoutFor.file) ?? null } : {}) };
      disk.set(file, t);
      const v = `v${++n}`;
      versions.set(file, v);
      return { ok: true, version: v };
    },
  };
  const snap: Snapshot = { project: { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] } as unknown as Snapshot['project'], versions: { 'main.abs': 'v0' }, sidecars: {} };
  const states: ModelState[] = [];
  const m = new EditorModel(snap, io, (s) => states.push(s));
  const layout = () => JSON.parse(disk.get('main.layout.json')!) as Sidecar;
  const node = (id: string, view = '') => layout().views[view]!.view.nodes.find((x) => x.id === id);
  const external = (t: string) => {
    disk.set('main.abs', t);
    versions.set('main.abs', `x${++n}`);
    return versions.get('main.abs')!;
  };
  const layoutVersion = (v: string) => (versions.set('main.layout.json', v), v);
  return { m, disk, layout, node, external, layoutVersion, last: () => states[states.length - 1]! };
}

const settle = async (m: EditorModel) => {
  for (let i = 0; i < 5; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 30));
  }
};

async function ready(text?: string) {
  const t = setup(text);
  await t.m.rebuild('loaded');
  await settle(t.m);
  return t;
}

describe('undo and redo', () => {
  it('takes back a canvas edit exactly (comments too), saves it, and redoes it', async () => {
    const t = await ready();
    const before = t.disk.get('main.abs')!;
    t.m.edit('main.abs', [{ op: 'deleteElement', path: 'web' }], { status: 'deleted Web' });
    await settle(t.m);
    expect(t.disk.get('main.abs')).not.toContain('web');
    expect(t.last().history).toEqual({ undo: 'deleted Web' });

    expect(t.m.undo()).toEqual({ file: 'main.abs', label: 'deleted Web' });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(before);
    expect(t.last().status).toBe('undid deleted Web');
    expect(t.last().history).toEqual({ redo: 'deleted Web' });

    t.m.redo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).not.toContain('web');
    expect(t.last().history).toEqual({ undo: 'deleted Web' });
  });

  it('puts a renamed element back in its place, with its pin', async () => {
    const t = await ready();
    t.m.move('main.abs', '', [{ id: 'web', x: 700, y: 40 }]);
    await settle(t.m);
    t.m.edit('main.abs', [{ op: 'rename', path: 'web', id: 'site' }], { status: 'renamed' });
    await settle(t.m);
    expect(t.node('site')).toMatchObject({ x: 700, y: 40 });
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('web -> api');
    expect(t.node('web')).toMatchObject({ x: 700, y: 40 });
    expect(t.layout().views['']!.pinned).toContain('web');
  });

  it('undoes layout edits: moves, resizes, attachment points and loose arrows', async () => {
    const t = await ready();
    const web0 = t.node('web')!;
    t.m.move('main.abs', '', [{ id: 'web', x: 600, y: 300 }]);
    await settle(t.m);
    t.m.resize('main.abs', '', 'api', { x: t.node('api')!.x, y: t.node('api')!.y, width: 300, height: 120 });
    await settle(t.m);
    const edge = t.layout().views['']!.view.edges[0]!;
    t.m.anchor('main.abs', '', edge.id, 'source', { side: 'top', at: 0.5 });
    await settle(t.m);
    const arrow = t.m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 500 }, target: { x: 120, y: 500 } });
    await settle(t.m);
    expect(arrow).toBeDefined();
    expect(t.layout().views['']!.view.arrows).toHaveLength(1);

    t.m.undo(); // the arrow
    await settle(t.m);
    expect(t.layout().views['']!.view.arrows ?? []).toHaveLength(0);
    t.m.undo(); // the attachment point
    await settle(t.m);
    expect(t.layout().views['']!.view.edges[0]!.sourceAnchor?.side).not.toBe('top');
    t.m.undo(); // the resize
    await settle(t.m);
    expect(t.node('api')!.width).not.toBe(300);
    t.m.undo(); // the move
    await settle(t.m);
    expect(t.node('web')).toMatchObject({ x: web0.x, y: web0.y });
    expect(t.m.undo()).toBeUndefined();
    expect(t.last().status).toBe('nothing to undo');
    // The text never changed.
    expect(t.disk.get('main.abs')).toBe(TEXT);

    for (let i = 0; i < 4; i++) t.m.redo();
    await settle(t.m);
    expect(t.node('web')).toMatchObject({ x: 600, y: 300 });
    expect(t.node('api')!.width).toBe(300);
    expect(t.layout().views['']!.view.arrows).toHaveLength(1);
  });

  it('one history across canvas and text: typing, then a canvas edit, undone in order', async () => {
    const t = await ready();
    t.m.type('main.abs', TEXT.replace('"API"', '"API v2"'));
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'Website' }], { status: 'renamed to Website' });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('"API v2"');
    expect(t.disk.get('main.abs')).toContain('"Website"');
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('"API v2"');
    expect(t.disk.get('main.abs')).not.toContain('"Website"');
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
  });

  it('a run of typing is one step; a pause starts another', async () => {
    const t = await ready();
    t.m.type('main.abs', TEXT.replace('"API"', '"AP"'));
    t.m.type('main.abs', TEXT.replace('"API"', '"A"'));
    t.m.type('main.abs', TEXT.replace('"API"', '"Ab"'));
    await new Promise((r) => setTimeout(r, TYPING_MERGE_MS + 50));
    t.m.type('main.abs', TEXT.replace('"API"', '"Abc"'));
    t.m.flushTyping();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('"Abc"');
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('"Ab"');
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
  });

  it('typing is built and saved once the keys are still, and broken text pauses canvas edits', async () => {
    const t = await ready();
    t.m.type('main.abs', TEXT + 'oops = \n');
    expect(t.disk.get('main.abs')).toBe(TEXT); // not on every key
    const r = t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'X' }]);
    expect(r.ok).toBe(false); // the panel's text is built first, and it does not parse
    await settle(t.m);
    expect(t.disk.get('main.abs')).toContain('oops =');
    expect(t.last().stale).toEqual(['main.abs']);
    // Undo is how the user gets out of it.
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
    expect(t.last().stale).toEqual([]);
  });

  it('a new change clears Redo', async () => {
    const t = await ready();
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'A' }], { status: 'a' });
    t.m.undo();
    expect(t.m['redoSteps']).toHaveLength(1);
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'B' }], { status: 'b' });
    await settle(t.m);
    expect(t.last().history).toEqual({ undo: 'b' });
  });

  it('undo after someone else changed the file takes back only our own change', async () => {
    const t = await ready();
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'Mine' }], { status: 'mine' });
    await settle(t.m);
    const theirs = t.disk.get('main.abs')!.replace('"API"', '"Theirs"');
    const v = t.external(theirs);
    t.m.external({ file: 'main.abs', text: theirs, version: v });
    await settle(t.m);
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toMatch(/^web = rectangle "Web"\napi = rectangle "Theirs"$/m);
    t.m.redo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(theirs);
  });

  it('a step on the lines someone else changed is dropped, and older ones with it', async () => {
    const t = await ready();
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'api', label: 'One' }], { status: 'one' });
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'web', label: 'Two' }], { status: 'two' });
    t.m.edit('main.abs', [{ op: 'addElement', parent: '', id: 'x', kind: 'rectangle' }], { status: 'three' });
    await settle(t.m);
    const theirs = t.disk.get('main.abs')!.replace('"Two"', '"Theirs"');
    t.m.external({ file: 'main.abs', text: theirs, version: t.external(theirs) });
    await settle(t.m);
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).not.toMatch(/^x /m);
    expect(t.disk.get('main.abs')).toContain('"Theirs"');
    expect(t.m.undo()).toBeUndefined();
  });

  it('undo after another tab moved something takes back our move and keeps theirs', async () => {
    const t = await ready();
    const web = t.node('web')!;
    t.m.move('main.abs', '', [{ id: 'web', x: 500, y: 500 }]);
    await settle(t.m);
    const other = moveNodes(t.layout(), '', [{ id: 'api', x: 900, y: 300 }]);
    t.disk.set('main.layout.json', JSON.stringify(other));
    t.m.external({ file: 'main.layout.json', text: JSON.stringify(other), version: t.layoutVersion('tab2') });
    await settle(t.m);
    t.m.undo();
    await settle(t.m);
    expect(t.node('web')).toMatchObject({ x: web.x, y: web.y });
    expect(t.node('api')).toMatchObject({ x: 900, y: 300 });
    expect(t.layout().views['']!.view.edges.every((e) => e.points.length > 1)).toBe(true);
  });

  it('an arrow that became a connection comes back as the arrow in one step (text and layout together)', async () => {
    const t = await ready();
    const id = t.m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 500 }, target: { x: 120, y: 500 } })!;
    await settle(t.m);
    t.m.edit('main.abs', [{ op: 'connect', from: { path: 'api' }, to: { path: 'box.db' } }], { status: 'the arrow is now a connection', place: () => ({ view: '', removeArrows: [id] }) });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toMatch(/api -> box\.db|api -> db/);
    expect(t.layout().views['']!.view.arrows ?? []).toHaveLength(0);
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
    expect(t.layout().views['']!.view.arrows?.map((a) => a.id)).toEqual([id]);
  });

  it('a refused save (someone else wrote first) forgets the file history', async () => {
    const t = await ready();
    const theirs = TEXT.replace('"Web"', '"Theirs"');
    t.external(theirs); // on disk, not yet heard of
    t.m.edit('main.abs', [{ op: 'setLabel', path: 'api', label: 'Mine' }], { status: 'mine' });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(theirs);
    expect(t.m.undo()).toBeUndefined();
  });

  it('arrow-key nudges add up from the layout, and a run of them is one undo step', async () => {
    const t = await ready();
    const web0 = t.node('web')!;
    for (let i = 0; i < 5; i++) t.m.nudge('main.abs', '', ['web'], 1, 0); // faster than any rebuild
    t.m.nudge('main.abs', '', ['web'], 0, 10);
    await settle(t.m);
    expect(t.node('web')).toMatchObject({ x: web0.x + 5, y: web0.y + 10 });
    expect(t.layout().views['']!.pinned).toContain('web');
    expect(t.last().history).toEqual({ undo: 'nudged an element' });
    t.m.undo();
    await settle(t.m);
    expect(t.node('web')).toMatchObject({ x: web0.x, y: web0.y });
    expect(t.last().history).toEqual({ redo: 'nudged an element' });
  });

  it('a container nudged with one of its parts moves once, taking the part along', async () => {
    const t = await ready();
    const box0 = t.node('box')!;
    const db0 = t.node('box.db')!;
    t.m.nudge('main.abs', '', ['box', 'box.db'], 10, 0);
    await settle(t.m);
    expect(t.node('box')!.x).toBe(box0.x + 10);
    expect(t.node('box.db')!.x).toBe(db0.x + 10);
  });

  it('draw order is a layout edit: saved in the layout file, undone and redone', async () => {
    const t = await ready();
    t.m.reorder('main.abs', '', ['web'], 'front');
    await settle(t.m);
    expect(t.layout().views['']!.view.order).toEqual(['api', 'box', 'box.db', 'web']);
    expect(t.last().history).toEqual({ undo: 'brought to front' });
    expect(t.disk.get('main.abs')).toBe(TEXT);
    t.m.reorder('main.abs', '', ['web'], 'front'); // already there: no step
    expect(t.last().history).toEqual({ undo: 'brought to front' });
    t.m.undo();
    await settle(t.m);
    expect(t.layout().views['']!.view.order).toBeUndefined();
    t.m.redo();
    await settle(t.m);
    expect(t.layout().views['']!.view.order).toEqual(['api', 'box', 'box.db', 'web']);
  });

  it('a quick add (new part + connection, placed, facing points) is one edit and one undo step', async () => {
    const t = await ready();
    const web = t.node('web')!;
    t.m.edit('main.abs', [{ op: 'addElement', parent: '', id: 'rectangle', kind: 'rectangle', label: 'Rectangle' }, { op: 'connect', from: { path: 'web' }, to: { path: 'rectangle' } }], {
      status: 'added Rectangle, connected from Web',
      place: (r) => ({
        view: '',
        moves: [{ id: 'rectangle', x: web.x, y: web.y + web.height + 60 }],
        anchors: [
          { connection: r.created.connections[0]!, end: 'source', anchor: { side: 'bottom', at: 0.5 } },
          { connection: r.created.connections[0]!, end: 'target', anchor: { side: 'top', at: 0.5 } },
        ],
      }),
    });
    await settle(t.m);
    expect(t.node('rectangle')).toMatchObject({ x: web.x, y: web.y + web.height + 60 });
    const e = t.layout().views['']!.view.edges.find((x) => x.source === 'web' && x.target === 'rectangle')!;
    expect(e.sourceAnchor).toEqual({ side: 'bottom', at: 0.5 });
    expect(e.targetAnchor).toEqual({ side: 'top', at: 0.5 });
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
    expect(t.layout().views['']!.view.nodes.some((n) => n.id === 'rectangle')).toBe(false);
  });

  it('align and Tidy up are layout edits, one undo step each', async () => {
    const t = await ready();
    const before = t.layout();
    const web = t.node('web')!;
    t.m.arrange('main.abs', '', ['web', 'api'], 'top');
    await settle(t.m);
    expect(t.node('api')!.y).toBe(Math.min(web.y, before.views['']!.view.nodes.find((n) => n.id === 'api')!.y));
    expect(t.m.state.history.undo).toBe('aligned tops');
    t.m.undo();
    await settle(t.m);
    expect(t.layout().views['']!.view.nodes.find((n) => n.id === 'api')).toEqual(before.views['']!.view.nodes.find((n) => n.id === 'api'));
  });

  it('reshaping a connection and resetting its route are layout edits, one undo step each', async () => {
    const t = await ready();
    const e0 = t.layout().views['']!.view.edges[0]!;
    const a = e0.points[0]!;
    const b = e0.points[e0.points.length - 1]!;
    const shape = a.x === b.x
      ? [a, { x: a.x, y: a.y + 15 }, { x: a.x + 90, y: a.y + 15 }, { x: a.x + 90, y: b.y - 15 }, { x: b.x, y: b.y - 15 }, b]
      : [a, { x: a.x, y: Math.min(a.y, b.y) - 60 }, { x: b.x, y: Math.min(a.y, b.y) - 60 }, b];
    t.m.bend('main.abs', '', e0.id, shape);
    await settle(t.m);
    expect(t.layout().views['']!.view.edges[0]!.points).toEqual(shape);
    expect(t.m.state.history.undo).toBe('reshaped a connection');
    t.m.bend('main.abs', '', e0.id, undefined);
    await settle(t.m);
    expect(t.layout().views['']!.view.edges[0]!.bends).toBeUndefined();
    t.m.undo();
    await settle(t.m);
    expect(t.layout().views['']!.view.edges[0]!.points).toEqual(shape);
    t.m.undo();
    await settle(t.m);
    expect(t.layout().views['']!.view.edges[0]!.points).toEqual(e0.points);
  });

  it("changes a loose arrow's look (label, arrowheads, line), one undo step each", async () => {
    const t = await ready();
    const id = t.m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 500 }, target: { x: 120, y: 500 } })!;
    await settle(t.m);
    t.m.arrows('main.abs', '', { op: 'look', id, look: { label: 'idea', direction: 'both' }, label: 'labelled the arrow idea' });
    t.m.arrows('main.abs', '', { op: 'look', id, look: { style: { stroke: '#ff0000', 'stroke-dash': 4 } }, label: 'set the arrow colour' });
    await settle(t.m);
    expect(t.layout().views['']!.view.arrows![0]).toMatchObject({ id, label: 'idea', direction: 'both', style: { stroke: '#ff0000', 'stroke-dash': 4 } });
    t.m.arrows('main.abs', '', { op: 'look', id, look: { direction: 'forward', style: { stroke: undefined } }, label: 'reset' });
    await settle(t.m);
    const a = t.layout().views['']!.view.arrows![0]!;
    expect(a.direction).toBeUndefined();
    expect(a.style).toEqual({ 'stroke-dash': 4 });
    t.m.undo();
    t.m.undo();
    await settle(t.m);
    expect(t.layout().views['']!.view.arrows![0]).toMatchObject({ label: 'idea', direction: 'both' });
    expect(t.layout().views['']!.view.arrows![0]!.style).toBeUndefined();
  });
});
