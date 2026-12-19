import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Sidecar } from '@abstractify/layout';
import { EditorModel, type ModelState } from '@abstractify/editor/model';
import { Workspace } from '../src/workspace.js';

/**
 * Collapsed blocks take connections (canvas feedback item 17): a module
 * instance through its declared ports, a collapsed container directly.
 */
const T = [
  'module Radio "Radio" {',
  '  port uart "UART"',
  '  port rf "RF"',
  '  tx = rectangle "TX"',
  '  uart -> tx',
  '  tx -> rf',
  '}',
  'farmer = person "Farmer"',
  'radio = Radio "LoRa"',
  'box = container "Box" {',
  '  collapsed: true',
  '  a = rectangle "A"',
  '}',
  '',
].join('\n');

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
  const dir = mkdtempSync(join(tmpdir(), 'abs-block-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'abstractify.yml'), 'name: t\nroot: main.abs\n');
  writeFileSync(join(dir, 'main.abs'), T);
  const ws = new Workspace(dir);
  const states: ModelState[] = [];
  const m = new EditorModel(ws.snapshot(), { write: async (...a: Parameters<Workspace['write']>) => ws.write(...a) }, (s) => states.push(s));
  await m.rebuild('loaded');
  await settle(m);
  const read = () => readFileSync(join(dir, 'main.abs'), 'utf8');
  const view = () => (JSON.parse(readFileSync(join(dir, 'main.layout.json'), 'utf8')) as Sidecar).views['']!.view;
  return { m, read, view, last: () => states[states.length - 1]! };
}

describe('connecting collapsed blocks (item 17)', () => {
  it('a module instance through one of its ports, and a collapsed container directly, with no problems', async () => {
    const { m, read, last } = await opened();
    m.edit('main.abs', [{ op: 'connect', from: { path: 'farmer' }, to: { path: 'radio', port: 'uart' } }]);
    m.edit('main.abs', [{ op: 'connect', from: { path: 'radio', port: 'rf' }, to: { path: 'box' } }]);
    await settle(m);
    expect(read()).toMatch(/farmer\s+->\s+radio\.uart/);
    expect(read()).toMatch(/radio\.rf\s+->\s+box/);
    expect(last().diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('a loose arrow end on a port sits on the port, and becomes a connection through it', async () => {
    const { m, read, view } = await opened();
    const id = m.arrows('main.abs', '', { op: 'add', source: { x: 10, y: 400 }, target: { x: 130, y: 400 } })!;
    m.arrows('main.abs', '', { op: 'end', id, end: 'target', to: { x: 0, y: 0, node: 'radio', port: 'uart' } });
    await settle(m);
    const radio = view().nodes.find((n) => n.id === 'radio')!;
    const uart = radio.ports.find((p) => p.id === 'uart')!;
    expect(view().arrows![0]!.target).toMatchObject({ x: Math.round(uart.x + uart.width / 2), y: Math.round(uart.y + uart.height / 2), port: 'uart' });
    m.edit('main.abs', [{ op: 'connect', from: { path: 'farmer' }, to: { path: 'radio', port: 'uart' } }], { place: () => ({ view: '', removeArrows: [id] }) });
    await settle(m);
    expect(read()).toMatch(/farmer\s+->\s+radio\.uart/);
    expect(view().arrows).toBeUndefined();
  });
});
