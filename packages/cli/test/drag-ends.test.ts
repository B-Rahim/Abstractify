import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Sidecar, View } from '@abstractify/layout';
import { EditorModel } from '@abstractify/editor/model';
import { Workspace } from '../src/workspace.js';

/**
 * While nodes are dragged the canvas draws the editor's preview of the move
 * (canvas feedback item 20): connections keep the points they are on and are
 * routed as they will be on release; nothing is kept or saved until then.
 */
const T = 'web = rectangle "Web"\napi = rectangle "API"\nweb -> api\n';
let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});
const settle = async (m: EditorModel) => {
  for (let i = 0; i < 6; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 30));
  }
};

async function opened() {
  const dir = mkdtempSync(join(tmpdir(), 'abs-drag-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'abstractify.yml'), 'name: t\nroot: main.abs\n');
  writeFileSync(join(dir, 'main.abs'), T);
  const ws = new Workspace(dir);
  const m = new EditorModel(ws.snapshot(), { write: async (...a: Parameters<Workspace['write']>) => ws.write(...a) }, () => {});
  await m.rebuild('loaded');
  await settle(m);
  const disk = () => (JSON.parse(readFileSync(join(dir, 'main.layout.json'), 'utf8')) as Sidecar).views['']!.view;
  return { m, disk };
}

/** Where an edge's end sits on its node: the side, and how far along it. */
function endOn(view: View, edgeId: string, end: 'source' | 'target') {
  const e = view.edges.find((x) => x.id === edgeId)!;
  const n = view.nodes.find((x) => x.id === e[end])!;
  const p = end === 'source' ? e.points[0]! : e.points[e.points.length - 1]!;
  const sides = [
    { side: 'left', d: Math.abs(p.x - n.x), at: (p.y - n.y) / n.height },
    { side: 'right', d: Math.abs(p.x - n.x - n.width), at: (p.y - n.y) / n.height },
    { side: 'top', d: Math.abs(p.y - n.y), at: (p.x - n.x) / n.width },
    { side: 'bottom', d: Math.abs(p.y - n.y - n.height), at: (p.x - n.x) / n.width },
  ].sort((a, b) => a.d - b.d);
  return { side: sides[0]!.side, at: Math.round(sides[0]!.at * 100) / 100 };
}

describe('connections while nodes are dragged (item 20)', () => {
  it('keep their points in the preview, which is what the drop then lays out', async () => {
    const { m, disk } = await opened();
    const before = disk();
    const edge = before.edges[0]!.id;
    const web = before.nodes.find((n) => n.id === 'web')!;
    // Far to the side: a fresh route would leave from another side.
    const moves = [{ id: 'web', x: web.x + 600, y: web.y + 40 }];
    const preview = m.previewMove('main.abs', '', moves)!;
    expect(endOn(preview, edge, 'source')).toEqual(endOn(before, edge, 'source'));
    expect(endOn(preview, edge, 'target')).toEqual(endOn(before, edge, 'target'));
    // Nothing kept or saved by a preview.
    await settle(m);
    expect(disk()).toEqual(before);
    // The drop gives exactly the lines that were drawn while dragging.
    m.move('main.abs', '', moves);
    await settle(m);
    expect(disk().edges).toEqual(preview.edges);
  });

  it('attached loose arrows follow in the preview too', async () => {
    const { m, disk } = await opened();
    const id = m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 400 }, target: { x: 130, y: 400 } })!;
    m.arrows('main.abs', '', { op: 'end', id, end: 'target', to: { x: 0, y: 0, node: 'web', anchor: { side: 'left', at: 0.5 } } });
    await settle(m);
    const web = disk().nodes.find((n) => n.id === 'web')!;
    const preview = m.previewMove('main.abs', '', [{ id: 'web', x: 500, y: 300 }])!;
    expect(preview.arrows![0]!.target).toMatchObject({ x: 500, y: 300 + Math.round(web.height / 2), node: 'web' });
  });
});
