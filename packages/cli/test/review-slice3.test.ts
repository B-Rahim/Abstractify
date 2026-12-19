import { spawn, execSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildProject } from '@abstractify/core';
import { builtinLibraries, readConfig, readSources } from '@abstractify/core/node';
import { buildBundle } from '@abstractify/layout';
import { afterEach, describe, expect, it } from 'vitest';
import { serve } from '../src/serve.js';
import { Workspace, type Change } from '../src/workspace.js';
import { sidecarsToSave } from '../../editor/src/workspace';

const quiet = { out: () => {}, err: () => {} };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), 'abs-review-'));
  writeFileSync(join(dir, 'abstractify.yml'), 'name: t\nroot: main.abs\n');
  writeFileSync(join(dir, 'main.abs'), 'a = rectangle\n');
  mkdirSync(join(dir, '.editor'));
  writeFileSync(join(dir, '.editor', 'index.html'), '<html><head></head><body>editor</body></html>');
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function start(dir: string) {
  const server: Server = await serve(dir, { port: 0, host: '127.0.0.1', editorDir: join(dir, '.editor') }, quiet);
  cleanup.push(() => {
    server.closeAllConnections();
    server.close();
  });
  const port = (server.address() as { port: number }).port;
  const call = (path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((ok, fail) => {
      const req = request({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => ok({ status: res.statusCode!, body, headers: res.headers }));
      });
      req.on('error', fail);
      req.end(opts.body);
    });
  const token = /abstractify-token" content="([^"]+)"/.exec((await call('/')).body)![1]!;
  const auth = { 'x-abstractify-token': token };
  const put = (body: unknown) => call('/api/file', { method: 'PUT', headers: { 'content-type': 'application/json', ...auth }, body: JSON.stringify(body) });
  /** Collects SSE change events. */
  const events = () => {
    const got: Change[] = [];
    const req = request({ host: '127.0.0.1', port, path: `/api/events?token=${token}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
      let buf = '';
      res.on('data', (c) => {
        buf += c;
        for (const m of buf.matchAll(/^data: (.*)$/gm)) got.push(JSON.parse(m[1]!) as Change);
        buf = buf.slice(buf.lastIndexOf('\n') + 1);
      });
    });
    req.on('error', () => {});
    req.end();
    cleanup.push(() => req.destroy());
    return got;
  };
  return { server, port, call, put, auth, events };
}

describe('review: slice 3 server security', () => {
  it('fixed: a junction inside the project lets the API write (and read) files outside it', async () => {
    if (process.platform !== 'win32') return;
    const dir = project();
    const outside = mkdtempSync(join(tmpdir(), 'abs-outside-'));
    cleanup.push(() => rmSync(outside, { recursive: true, force: true }));
    writeFileSync(join(outside, 'secret.abs'), 'secret = rectangle\n');
    execSync(`mklink /J "${join(dir, 'link')}" "${outside}"`, { shell: 'cmd.exe', stdio: 'ignore' });
    const s = await start(dir);
    const snap = JSON.parse((await s.call('/api/project', { headers: s.auth })).body) as { project: { files: { file: string }[] } };
    const r = await s.put({ file: 'link/pwned.abs', text: 'x = rectangle\n', base: null });
    expect(snap.project.files.map((f) => f.file)).not.toContain('link/secret.abs');
    expect(r.status).not.toBe(200);
    expect(existsSync(join(outside, 'pwned.abs'))).toBe(false);
  });

  it('fixed: the editor page can be framed by any site (no frame-ancestors / X-Frame-Options)', async () => {
    const s = await start(project());
    const page = await s.call('/');
    const framing = String(page.headers['content-security-policy'] ?? '') + String(page.headers['x-frame-options'] ?? '');
    expect(framing).toMatch(/frame-ancestors|DENY|SAMEORIGIN/i);
  });

  it('static files and API paths cannot escape (encoded, drive letters, UNC, backslashes)', async () => {
    const s = await start(project());
    for (const p of ['/..%5c..%5cmain.abs', '/%2e%2e/main.abs', '/C:%5cWindows%5cwin.ini', '/%5c%5clocalhost%5cc$%5cWindows%5cwin.ini', '/..%2fmain.abs', '/%E0%A4%A']) {
      const r = await s.call(p);
      expect(r.body).not.toContain('rectangle');
      expect(r.body).not.toContain('fonts');
    }
    for (const file of ['../x.abs', '..\\x.abs', 'C:\\x.abs', '\\\\localhost\\c$\\x.abs', '/x.abs', '.git/x.abs', 'node_modules/x.abs', 'main.abs.', 'main.abs ', 'main.abs::$DATA', 'x\0.abs', 'sub/../../x.abs']) {
      const r = await s.put({ file, text: 'b = rectangle\n', base: null });
      expect([400, 409], file).toContain(r.status);
    }
  });
});

describe('review: slice 3 workspace', () => {
  it('fixed: a directory named *.abs crashes the server (watcher reads it, uncaught EISDIR in a timer)', async () => {
    const dir = project();
    const cli = resolve(__dirname, '../src/index.ts');
    const child = spawn(process.execPath, ['--import', 'tsx', '--conditions=source', cli, 'serve', dir, '--port', '0'], { cwd: resolve(__dirname, '../../..'), stdio: 'pipe' });
    let exited: number | null = null;
    let stderr = '';
    child.stderr.on('data', (c) => (stderr += c));
    child.on('exit', (code) => (exited = code ?? -1));
    cleanup.push(() => child.kill());
    await new Promise<void>((ok) => child.stdout.on('data', (c) => String(c).includes('editing') && ok()));
    mkdirSync(join(dir, 'folder.abs'));
    writeFileSync(join(dir, 'folder.abs', 'inner.abs'), 'z = rectangle\n');
    await sleep(1500);
    expect(stderr).not.toMatch(/EISDIR/);
    expect(exited).toBe(null);
  }, 20000);

  it('fixed: one tab saving a file is not reported to the other tabs', async () => {
    const dir = project();
    const s = await start(dir);
    const other = s.events();
    const snap = JSON.parse((await s.call('/api/project', { headers: s.auth })).body) as { versions: Record<string, string> };
    expect((await s.put({ file: 'main.abs', text: 'a = rectangle\nb = rectangle\n', base: snap.versions['main.abs'] })).status).toBe(200);
    await sleep(600);
    expect(other.map((c) => c.file)).toContain('main.abs');
  });

  it('fixed: loading the project while a change is being debounced hides that change from open tabs', async () => {
    const dir = project();
    const s = await start(dir);
    await s.call('/api/project', { headers: s.auth });
    const open = s.events();
    await sleep(100);
    writeFileSync(join(dir, 'main.abs'), 'a = rectangle\nc = rectangle\n');
    await sleep(20);
    await s.call('/api/project', { headers: s.auth }); // another tab loads (or reloads)
    await sleep(600);
    expect(open.map((c) => c.file)).toContain('main.abs');
  });

  it('fixed: a failed rename leaves the temp file behind and the server records a version it never wrote', async () => {
    if (process.platform !== 'win32') return;
    const dir = project();
    const ws = new Workspace(dir);
    const v = ws.snapshot().versions['main.abs']!;
    chmodSync(join(dir, 'main.abs'), 0o444); // read-only: rename over it fails on Windows
    cleanup.push(() => chmodSync(join(dir, 'main.abs'), 0o666));
    expect(() => ws.write('main.abs', 'b = rectangle\n', v)).toThrow();
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('fixed: renaming a folder reports neither the old nor the new diagram files', async () => {
    const dir = project();
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'sub', 'a.abs'), 'q = rectangle\n');
    const ws = new Workspace(dir);
    ws.snapshot();
    const got: Change[] = [];
    ws.watch((c) => got.push(c));
    cleanup.push(() => ws.close());
    await sleep(100);
    renameSync(join(dir, 'sub'), join(dir, 'sub2'));
    await sleep(600);
    expect(got.map((c) => c.file).sort()).toEqual(['sub/a.abs', 'sub2/a.abs']);
  });

  it('fixed: an invalid abstractify.yml makes GET /api/project fail (the editor reloads into an error page)', async () => {
    const dir = project();
    const s = await start(dir);
    writeFileSync(join(dir, 'abstractify.yml'), 'name: [unclosed\n');
    expect((await s.call('/api/project', { headers: s.auth })).status).toBe(200);
  });
});

describe('review: slice 3 editor logic', () => {
  it('fixed: first load with a syntax error rewrites the sidecar from the partial parse, dropping saved views (editor rebuild has no last state)', async () => {
    const dir = project();
    const ok = 'a = rectangle {\n  b = rectangle {\n    c = rectangle\n    d = rectangle\n  }\n}\ne = rectangle\n';
    writeFileSync(join(dir, 'main.abs'), ok);
    const input = () => ({ ...readConfig(dir), files: readSources(dir), builtinLibraries: builtinLibraries() });
    const good = await buildBundle(buildProject(input()));
    const saved = good.sidecars['main.abs']!;
    // Same file with a typo inside a.b, as the editor sees it on first load.
    writeFileSync(join(dir, 'main.abs'), ok.replace('c = rectangle', 'c = = '));
    const broken = buildProject(input());
    expect(broken.diagnostics.some((d) => d.code === 'syntax')).toBe(true);
    const { sidecars } = await buildBundle(broken, { 'main.abs': saved });
    // The partial parse loses the saved a.b layout (and its pins) ...
    expect(Object.keys(sidecars['main.abs']!.views)).not.toContain('a.b');
    // ... so the editor must not save it.
    const brokenFiles = [...new Set(broken.diagnostics.filter((d) => d.code === 'syntax').map((d) => d.span.file))];
    expect(sidecarsToSave({ 'main.abs': JSON.stringify(saved) }, sidecars, brokenFiles)).toEqual([]);
  });
});
