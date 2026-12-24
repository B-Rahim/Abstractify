import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { browserCommand } from '../src/app-window.js';
import { edit, view } from '../src/open.js';

// The viewer page is a build product; tests run without building.
vi.mock('../src/assets.js', async (original) => ({
  ...(await original<typeof import('../src/assets.js')>()),
  viewerTemplate: () => '<title>x</title><script>__ABSTRACTIFY_DATA__</script></body>',
}));

const quiet = { out: () => {}, err: () => {} };

function project(text?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'abs-open-'));
  if (text !== undefined) writeFileSync(join(dir, 'main.abs'), text);
  return dir;
}

function editorDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'abs-editor-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<head></head>');
  return dir;
}

describe('edit', () => {
  it('moves on from a busy port and opens the one it got', async () => {
    const first = await edit(project('a = circle\n'), { open: false, editorDir: editorDir() }, quiet);
    const opened: string[] = [];
    const second = await edit(project('a = circle\n'), { editorDir: editorDir() }, quiet, (u) => opened.push(u));
    const port = (s: typeof first) => (s.address() as AddressInfo).port;
    expect(port(second)).toBeGreaterThan(port(first));
    expect(opened).toEqual([`http://127.0.0.1:${port(second)}/`]);
    first.close();
    second.close();
  });

  it('does not swap a port asked for by name', async () => {
    const busy = createServer();
    await new Promise<void>((ok) => busy.listen(0, '127.0.0.1', ok));
    const { port } = busy.address() as AddressInfo;
    await expect(edit(project(''), { port, editorDir: editorDir() }, quiet, () => {})).rejects.toThrow(`port ${port} is already in use`);
    busy.close();
  });

  it('names a missing folder', async () => {
    await expect(edit(join(tmpdir(), 'abs-not-there'), {}, quiet, () => {})).rejects.toThrow(/no such folder/);
  });
});

describe('view', () => {
  it('opens a page and leaves the project untouched', async () => {
    const dir = project('a = circle "Pump"\n');
    const opened: string[] = [];
    expect(await view(dir, {}, quiet, (u) => opened.push(u))).toBe(0);
    expect(readFileSync(fileURLToPath(opened[0]!), 'utf8')).toContain('Pump');
    expect(readdirSync(dir)).toEqual(['main.abs']);
  });

  it('opens nothing when there is no diagram', async () => {
    const opened: string[] = [];
    expect(await view(project(), {}, quiet, (u) => opened.push(u))).toBe(1);
    expect(opened).toEqual([]);
  });
});

it('hands Windows the address without going through cmd', () => {
  expect(browserCommand('file:///C:/a%20b&c.html', 'win32')).toEqual(['rundll32', ['url.dll,FileProtocolHandler', 'file:///C:/a%20b&c.html']]);
});
