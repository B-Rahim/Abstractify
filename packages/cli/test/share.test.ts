import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bundleProject, renderHtml } from '../src/commands.js';
import { projectScript } from '../src/embed.js';
import { unpackProject } from '../src/projects.js';
import { serve } from '../src/serve.js';

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) (s.close(), s.closeAllConnections());
});
const temp = () => mkdtempSync(join(tmpdir(), 'abs-share-'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function project(): string {
  const dir = temp();
  mkdirSync(join(dir, 'images'));
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'abstractify.yml'), '# ours\nname: "Pump </script> & é"\nroot: main.abs\n');
  writeFileSync(join(dir, 'main.abs'), '# keep this note </script><script>alert(1)</script>\nplan = icon "Plan" { icon: "images/plan.png" }\n');
  writeFileSync(join(dir, 'sub', 'two.abs'), 'b = circle "Two"\n');
  writeFileSync(join(dir, 'images', 'plan.png'), PNG);
  writeFileSync(join(dir, 'secret.txt'), 'not part of it');
  return dir;
}
const script = (html: string, id: string) => {
  const m = new RegExp(`<script id="${id}" type="application/json">([\\s\\S]*?)</script>`).exec(html);
  return m && (JSON.parse(m[1]!) as Record<string, any>);
};
const TEMPLATE = '<html><head><title>x</title></head><body><script id="abstractify-data" type="application/json">__ABSTRACTIFY_DATA__</script></body></html>';
const all = (dir: string) => readdirSync(dir, { recursive: true }).map(String).map((f) => f.replaceAll('\\', '/')).sort();

describe('a project inside its HTML export', () => {
  it('comes out as it went in: texts, layouts, settings and pictures', async () => {
    const dir = project();
    await bundleProject(dir); // writes the layouts
    const { bundle } = await bundleProject(dir, { write: false });
    const html = renderHtml(TEMPLATE, bundle, projectScript(dir));
    const p = script(html, 'abstractify-project')!;
    expect(p).toMatchObject({ version: 1, name: 'Pump </script> & é', root: 'main.abs' });
    expect(Object.keys(p.files).sort()).toEqual(['abstractify.yml', 'main.abs', 'main.layout.json', 'sub/two.abs', 'sub/two.layout.json']);
    const to = join(temp(), 'copy');
    expect(unpackProject(to, { name: p.name, root: p.root, files: p.files, images: script(html, 'abstractify-data')!.images })).toEqual({ ok: true, folder: to });
    expect(all(to)).toEqual(all(dir).filter((f) => f !== 'secret.txt'));
    for (const f of [...Object.keys(p.files), 'images/plan.png']) expect(readFileSync(join(to, f)).equals(readFileSync(join(dir, f)))).toBe(true);
  });

  it('is only written where nothing is, and only files a project has', () => {
    const ok = { name: 'P', root: 'main.abs', files: { 'main.abs': 'a = circle\n' }, images: {} };
    const png = `data:image/png;base64,${PNG.toString('base64')}`;
    const parent = temp();
    const at = join(parent, 'new');
    for (const file of ['../out.abs', '/out.abs', 'C:/out.abs', 'a\\..\\out.abs', '.git/x.abs', 'a/../../out.abs', 'run.bat', 'main.abs:x.abs', 'con.abs', 'node_modules/x.abs', 'a./x.abs', 'a//x.abs']) {
      expect(unpackProject(at, { ...ok, files: { ...ok.files, [file]: 'x' } }), file).toMatchObject({ ok: false });
    }
    for (const [file, uri] of [['../a.png', png], ['a.exe', png], ['a.png', 'https://example.com/a.png'], ['a.png', 'data:text/html;base64,AAAA']] as const) {
      expect(unpackProject(at, { ...ok, images: { [file]: uri } }), file).toMatchObject({ ok: false });
    }
    expect(unpackProject(at, { ...ok, files: { 'main.abs': 5 } })).toMatchObject({ ok: false });
    expect(unpackProject(at, { ...ok, files: {} })).toMatchObject({ ok: false });
    expect(readdirSync(parent)).toEqual([]);
    expect(unpackProject(at, ok)).toMatchObject({ ok: true });
    expect(readFileSync(join(at, 'abstractify.yml'), 'utf8')).toContain('name: "P"');
    expect(unpackProject(at, ok)).toMatchObject({ ok: false, exists: true });
  });

  it('leaves nothing half written when a file gets in the way', () => {
    const at = join(temp(), 'new');
    // `x.abs` is a file and a folder: the second can't be made.
    expect(unpackProject(at, { name: 'P', root: 'x.abs', files: { 'x.abs': '', 'x.abs/y.abs': '' }, images: {} })).toMatchObject({ ok: false });
    expect(existsSync(join(at, 'x.abs'))).toBe(false);
  });
});

describe('the server', () => {
  it('unpacks, tells where a project is and shows its folder, with the token only', async () => {
    const editorDir = temp();
    writeFileSync(join(editorDir, 'index.html'), '<head></head>');
    const shown: string[] = [];
    const server = await serve(undefined, { port: 0, host: '127.0.0.1', editorDir, show: async (f) => (shown.push(f), true) }, { out: () => {}, err: () => {} });
    servers.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const token = /token" content="([^"]*)"/.exec(await (await fetch(base)).text())![1]!;
    const call = async (path: string, body?: unknown, id = '') =>
      (await (await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-abstractify-token': token, 'content-type': 'application/json', 'x-abstractify-project': id }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()) as Record<string, any>;
    const folder = join(temp(), 'copy');
    const r = await call('/api/unpack', { folder, name: 'P', root: 'main.abs', files: { 'main.abs': 'a = circle\n' }, images: {} });
    expect(r.ok).toBe(true);
    expect((await call('/api/project', undefined, r.id)).folder).toBe(folder);
    expect((await call('/api/show', {}, r.id)).ok).toBe(true);
    expect(shown).toEqual([folder]);
    for (const path of ['/api/unpack', '/api/show']) expect((await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(403);
  });
});
