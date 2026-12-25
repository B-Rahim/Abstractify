import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serve } from '../src/serve.js';

let dir: string;
let server: Server;
let port: number;
let token: string;
const quiet = { out: () => {}, err: () => {} };

function call(path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; body: string }> {
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => ok({ status: res.statusCode!, body }));
    });
    req.on('error', fail);
    req.end(opts.body);
  });
}
const auth = () => ({ 'x-abstractify-token': token });
const put = (body: unknown, headers: Record<string, string> = {}) => call('/api/file', { method: 'PUT', headers: { 'content-type': 'application/json', ...auth(), ...headers }, body: JSON.stringify(body) });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'abs-serve-'));
  writeFileSync(join(dir, 'abstractify.yml'), 'name: t\nroot: main.abs\n');
  writeFileSync(join(dir, 'main.abs'), 'a = rectangle\n');
  const editor = join(dir, '.editor');
  mkdirSync(editor);
  writeFileSync(join(editor, 'index.html'), '<html><head></head><body>editor</body></html>');
  server = await serve(dir, { port: 0, host: '127.0.0.1', editorDir: editor }, quiet);
  port = (server.address() as { port: number }).port;
  const page = await call('/');
  token = /abstractify-token" content="([^"]+)"/.exec(page.body)![1]!;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('serve', () => {
  it('refuses to listen on a network address', async () => {
    await expect(serve(dir, { port: 0, host: '0.0.0.0', editorDir: dir }, quiet)).rejects.toThrow(/only listens on this computer/);
  });

  it('forbids framing and referrers', async () => {
    const res = await new Promise<Record<string, unknown>>((ok) => request({ host: '127.0.0.1', port, path: '/', headers: { host: `127.0.0.1:${port}` } }, (r) => (r.resume(), ok(r.headers))).end());
    expect(res['x-frame-options']).toBe('DENY');
    expect(res['referrer-policy']).toBe('no-referrer');
  });

  it('serves the editor page with a session token', async () => {
    expect(token.length).toBeGreaterThan(16);
    expect((await call('/some/route')).body).toContain('editor');
  });

  it('refuses API calls without the token, from another host, or from another origin', async () => {
    expect((await call('/api/project')).status).toBe(403);
    expect((await call('/api/project', { headers: { ...auth(), host: `evil.example:${port}` } })).status).toBe(403);
    expect((await call('/api/project', { headers: { ...auth(), origin: 'http://evil.example' } })).status).toBe(403);
    expect((await call('/api/project', { headers: { ...auth(), origin: `http://127.0.0.1:${port}` } })).status).toBe(200);
  });

  it('accepts only JSON writes', async () => {
    const r = await call('/api/file', { method: 'PUT', headers: { 'content-type': 'text/plain', ...auth() }, body: '{}' });
    expect(r.status).toBe(415);
  });

  it('loads the project, writes with versions, reports conflicts', async () => {
    const snap = JSON.parse((await call('/api/project', { headers: auth() })).body);
    expect(snap.project.files).toEqual([{ file: 'main.abs', text: 'a = rectangle\n' }]);
    const v = snap.versions['main.abs'];
    const ok = await put({ file: 'main.abs', text: 'b = rectangle\n', base: v });
    expect(ok.status).toBe(200);
    expect(readFileSync(join(dir, 'main.abs'), 'utf8')).toBe('b = rectangle\n');
    const stale = await put({ file: 'main.abs', text: 'c = rectangle\n', base: v });
    expect(stale.status).toBe(409);
    expect(JSON.parse(stale.body)).toMatchObject({ conflict: true, text: 'b = rectangle\n' });
    expect((await put({ file: '../x.abs', text: '', base: null })).status).toBe(400);
  });

  it('streams changes made on disk', async () => {
    const got = await new Promise<string>((ok, fail) => {
      const req = request({ host: '127.0.0.1', port, path: `/api/events?token=${token}`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let buf = '';
        res.on('data', (c) => {
          buf += c;
          const m = /data: (.*)\n\n/.exec(buf);
          if (m) {
            req.destroy();
            ok(m[1]!);
          }
        });
      });
      req.on('error', fail);
      req.end();
      setTimeout(() => writeFileSync(join(dir, 'main.abs'), 'z = rectangle\n'), 200);
      setTimeout(() => fail(new Error('no event')), 4000);
    });
    expect(JSON.parse(got)).toMatchObject({ file: 'main.abs', text: 'z = rectangle\n' });
  });

  it('deletes the main page and tells the other tabs which page is the main one now', async () => {
    writeFileSync(join(dir, 'next.abs'), 'n = rectangle\n');
    const v = JSON.parse((await call('/api/project', { headers: auth() })).body).versions['main.abs'];
    const del = (msg: unknown) => {
      const body = JSON.stringify(msg);
      return call('/api/file', { method: 'DELETE', headers: { 'content-type': 'application/json', 'content-length': String(body.length), ...auth(), 'x-abstractify-client': 'me' }, body });
    };
    expect((await del({ file: 'main.abs', base: v })).body).toContain('another page has to take its place');
    expect((await del({ file: 'main.abs', base: v, next: 5 })).body).toContain('expected { file, base, next? }');
    const heard = await new Promise<string>((ok, fail) => {
      const req = request({ host: '127.0.0.1', port, path: `/api/events?token=${token}&client=other`, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let buf = '';
        res.on('data', (c) => {
          buf += c;
          if (buf.includes('abstractify.yml')) (req.destroy(), ok(buf));
        });
      });
      req.on('error', fail);
      req.end();
      setTimeout(() => void del({ file: 'main.abs', base: v, next: 'next.abs' }), 200);
      setTimeout(() => fail(new Error('no event')), 4000);
    });
    expect(heard).toContain('"file":"main.abs","text":null');
    expect(JSON.parse((await call('/api/project', { headers: auth() })).body).project).toMatchObject({ root: 'next.abs', files: [{ file: 'next.abs' }] });
  });
});
