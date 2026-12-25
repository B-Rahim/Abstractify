import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { versionOf, Workspace, type Change } from '../src/workspace.js';

let dirs: string[] = [];
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'abs-ws-'));
  for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

const YML = 'name: t\nroot: main.abs\n';

describe('workspace', () => {
  it('snapshots the project with versions and sidecars', () => {
    const dir = project({ 'abstractify.yml': YML, 'main.abs': 'a = rectangle\n', 'main.layout.json': '{"version":2,"views":{}}' });
    const s = new Workspace(dir).snapshot();
    expect(s.project.root).toBe('main.abs');
    expect(s.project.files).toEqual([{ file: 'main.abs', text: 'a = rectangle\n' }]);
    expect(s.versions['main.abs']).toBe(versionOf('a = rectangle\n'));
    expect(s.sidecars['main.abs']).toEqual({ version: 2, views: {} });
  });

  it('writes when the base version matches, refuses with the current text when it does not', () => {
    const dir = project({ 'abstractify.yml': YML, 'main.abs': 'a = rectangle\n' });
    const ws = new Workspace(dir);
    const v0 = ws.snapshot().versions['main.abs']!;
    const r1 = ws.write('main.abs', 'a = rectangle\nb = rectangle\n', v0);
    expect(r1).toEqual({ ok: true, version: versionOf('a = rectangle\nb = rectangle\n') });
    const r2 = ws.write('main.abs', 'stale\n', v0);
    expect(r2).toEqual({ ok: false, conflict: true, text: 'a = rectangle\nb = rectangle\n', version: versionOf('a = rectangle\nb = rectangle\n') });
    expect(readFileSync(join(dir, 'main.abs'), 'utf8')).toBe('a = rectangle\nb = rectangle\n');
  });

  it('deletes a page with its layout, the main page only when another takes its place, and only at the version seen (pages)', () => {
    const dir = project({ 'abstractify.yml': YML, 'main.abs': 'a = rectangle\n', 'flow.abs': 'b = rectangle\n', 'flow.layout.json': '{}' });
    const ws = new Workspace(dir);
    const v = ws.snapshot().versions;
    expect(ws.remove('main.abs', v['main.abs']!).ok).toBe(false);
    expect(existsSync(join(dir, 'main.abs'))).toBe(true);
    expect(ws.remove('flow.abs', 'stale')).toEqual({ ok: false, conflict: true, text: 'b = rectangle\n', version: v['flow.abs'] });
    expect(ws.remove('flow.layout.json', v['flow.layout.json']!).ok).toBe(false);
    expect(ws.remove('flow.abs', v['flow.abs']!).ok).toBe(true);
    expect(existsSync(join(dir, 'flow.abs'))).toBe(false);
    expect(existsSync(join(dir, 'flow.layout.json'))).toBe(false);
  });

  it('deletes the main page when another page takes its place, and changes only that in the settings', () => {
    const dir = project({ 'abstractify.yml': '# ours\nname: t\nroot: ./main.abs # first\nlibraries: [hw]\n', 'main.abs': 'a = rectangle\n', 'main.layout.json': '{}', 'flow.abs': 'b = rectangle\n' });
    const ws = new Workspace(dir);
    const v = ws.snapshot().versions['main.abs']!;
    const yml = () => readFileSync(join(dir, 'abstractify.yml'), 'utf8');
    for (const next of [undefined, 'main.abs', './main.abs', 'none.abs', '../x.abs', 'main.layout.json']) expect(ws.remove('main.abs', v, next).ok).toBe(false);
    expect(ws.remove('main.abs', 'stale', 'flow.abs')).toMatchObject({ conflict: true });
    expect(yml()).toContain('./main.abs');
    const text = '# ours\nname: t\nroot: "flow.abs" # first\nlibraries: [hw]\n';
    expect(ws.remove('main.abs', v, 'flow.abs')).toEqual({ ok: true, version: '', settings: { text, version: versionOf(text) } });
    expect(yml()).toBe(text);
    expect(existsSync(join(dir, 'main.abs'))).toBe(false);
    expect(existsSync(join(dir, 'main.layout.json'))).toBe(false);
    expect(ws.snapshot().project.root).toBe('flow.abs');
  });

  it('names the new main page also without settings, and leaves broken settings alone', () => {
    const files = { 'main.abs': 'a = rectangle\n', 'flow.abs': 'b = rectangle\n' };
    const bare = project(files);
    const ws = new Workspace(bare);
    expect(ws.remove('main.abs', ws.snapshot().versions['main.abs']!, 'flow.abs').ok).toBe(true);
    expect(ws.snapshot().project.root).toBe('flow.abs');
    for (const yml of ['name: t\n', 'name: t\nroot:\n']) {
      const w = new Workspace(project({ ...files, 'abstractify.yml': yml }));
      expect(w.remove('main.abs', w.snapshot().versions['main.abs']!, 'flow.abs').ok).toBe(true);
      expect(w.snapshot().project).toMatchObject({ name: 't', root: 'flow.abs' });
    }
    const dir = project({ ...files, 'abstractify.yml': 'root: [\n' });
    const w = new Workspace(dir);
    expect(w.remove('main.abs', w.snapshot().versions['main.abs']!, 'flow.abs')).toMatchObject({ ok: false, error: expect.stringContaining('abstractify.yml has an error') });
    expect(existsSync(join(dir, 'main.abs'))).toBe(true);
    expect(readFileSync(join(dir, 'abstractify.yml'), 'utf8')).toBe('root: [\n');
  });

  it('creates a new file only when told it does not exist yet', () => {
    const dir = project({ 'abstractify.yml': YML, 'main.abs': '' });
    const ws = new Workspace(dir);
    expect(ws.write('other.abs', 'x = rectangle\n', null).ok).toBe(true);
    expect(ws.write('other.abs', 'y = rectangle\n', null).ok).toBe(false);
  });

  it('writes a layout only on top of the layout it was made from, and for the text on disk (item 14)', () => {
    const dir = project({ 'abstractify.yml': YML, 'main.abs': 'a = rectangle\n', 'main.layout.json': '{}' });
    const ws = new Workspace(dir);
    const snap = ws.snapshot();
    const lv = snap.versions['main.layout.json']!;
    const tv = snap.versions['main.abs']!;
    expect(lv).toBe(versionOf('{}'));
    // The text it names is required.
    expect(ws.write('main.layout.json', '{"version":2}', lv)).toMatchObject({ ok: false, error: expect.stringContaining('text it is for') });
    // On top of an older layout: refused, with the current one.
    expect(ws.write('main.layout.json', '{"version":2}', 'old', { file: 'main.abs', version: tv })).toEqual({ ok: false, conflict: true, text: '{}', version: lv, textVersion: tv });
    // For older text: refused, saying which text is on disk.
    expect(ws.write('main.layout.json', '{"version":2}', lv, { file: 'main.abs', version: 'old' })).toMatchObject({ ok: false, conflict: true, textVersion: tv });
    const ok = ws.write('main.layout.json', '{"version":2}', lv, { file: 'main.abs', version: tv });
    expect(ok).toEqual({ ok: true, version: versionOf('{"version":2}') });
    expect(readFileSync(join(dir, 'main.layout.json'), 'utf8')).toBe('{"version":2}');
  });

  it('refuses paths outside the project and files that are not editable', () => {
    const dir = project({ 'abstractify.yml': YML, 'main.abs': '' });
    const ws = new Workspace(dir);
    for (const f of ['../evil.abs', '/etc/evil.abs', 'C:/evil.abs', 'x.js', 'package.json', '.git/x.abs', 'node_modules/x.abs', 'a/../../evil.abs']) {
      expect(ws.write(f, 'x', null), f).toEqual({ ok: false, error: expect.stringContaining('may write') });
    }
    expect(existsSync(join(dir, '..', 'evil.abs'))).toBe(false);
  });

  it('reports changes made by others, not its own writes', async () => {
    const dir = project({ 'abstractify.yml': YML, 'main.abs': 'a = rectangle\n' });
    const ws = new Workspace(dir);
    const v0 = ws.snapshot().versions['main.abs']!;
    const seen: Change[] = [];
    ws.watch((c) => seen.push(c));
    try {
      ws.write('main.abs', 'b = rectangle\n', v0);
      await new Promise((r) => setTimeout(r, 300));
      expect(seen).toEqual([]);
      writeFileSync(join(dir, 'main.abs'), 'c = rectangle\n');
      // A busy computer reports it late.
      await vi.waitFor(() => expect(seen).not.toEqual([]), { timeout: 5000 });
      expect(seen).toEqual([{ file: 'main.abs', text: 'c = rectangle\n', version: versionOf('c = rectangle\n') }]);
    } finally {
      ws.close();
    }
  });
});
