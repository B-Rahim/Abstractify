import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { start } from '../src/open.js';
import { createProject, findProject, projectId, Recent } from '../src/projects.js';
import { serve, type ServeOptions } from '../src/serve.js';

const quiet = { out: () => {}, err: () => {} };
const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) (s.close(), s.closeAllConnections());
});
const temp = () => mkdtempSync(join(tmpdir(), 'abs-start-'));
function folder(text = 'a = circle\n', name = 'P'): string {
  const dir = temp();
  writeFileSync(join(dir, 'abstractify.yml'), `name: ${name}\n`);
  writeFileSync(join(dir, 'main.abs'), text);
  return dir;
}
function editorDir(): string {
  const dir = temp();
  writeFileSync(join(dir, 'index.html'), '<head></head>');
  return dir;
}
const base = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
const metas = async (url: string) => {
  const html = await (await fetch(url)).text();
  return { token: /token" content="([^"]*)"/.exec(html)![1]!, project: /project" content="([^"]*)"/.exec(html)![1]! };
};
async function run(dir?: string, opts: Partial<ServeOptions> = {}) {
  const server = await serve(dir, { port: 0, host: '127.0.0.1', editorDir: editorDir(), ...opts }, quiet);
  servers.push(server);
  const { token } = await metas(base(server));
  const call = async (path: string, body?: unknown, project?: string, method = body ? 'POST' : 'GET') => {
    const res = await fetch(base(server) + path, { method, headers: { 'x-abstractify-token': token, 'content-type': 'application/json', ...(project ? { 'x-abstractify-project': project } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  return { server, token, call };
}

describe('projects', () => {
  it('creates in a new or empty folder only, and never over anything', () => {
    const at = join(temp(), 'new', 'pump');
    expect(createProject('Water: "pump"', at, 'a = circle\n')).toEqual({ ok: true, folder: at });
    expect(new Recent().projects()).toEqual([]);
    expect(readFileSync(join(at, 'main.abs'), 'utf8')).toBe('a = circle\n');
    expect(createProject('Again', at, 'x')).toMatchObject({ ok: false, exists: true });
    expect(readFileSync(join(at, 'main.abs'), 'utf8')).toBe('a = circle\n');
    const busy = temp();
    writeFileSync(join(busy, 'notes.txt'), '');
    expect(createProject('Busy', busy, 'x')).toMatchObject({ ok: false });
    expect(existsSync(join(busy, 'main.abs'))).toBe(false);
    expect(createProject('Rel', 'some/where', 'x')).toMatchObject({ ok: false });
    expect(createProject('File', join(busy, 'notes.txt'), 'x')).toMatchObject({ ok: false });
  });

  it('finds a project, and says what is wrong otherwise', () => {
    expect(findProject(folder())).toMatchObject({ ok: true });
    expect(findProject(temp())).toMatchObject({ ok: false, error: expect.stringContaining('no Abstractify project') });
    expect(findProject(join(tmpdir(), 'abs-not-there'))).toMatchObject({ ok: false, error: expect.stringContaining('no longer there') });
  });

  it('keeps the recent ones, last first, once each, without those gone', () => {
    const file = join(temp(), 'sub', 'recent.json');
    const [a, b] = [folder('', 'A'), folder('', 'B')];
    const r = new Recent(file);
    r.add(a);
    r.add(b);
    r.add(a);
    expect(new Recent(file).projects().map((p) => p.name)).toEqual(['A', 'B']);
    rmSync(a, { recursive: true });
    expect(new Recent(file).projects().map((p) => p.name)).toEqual(['B']);
    writeFileSync(file, '{ broken');
    expect(new Recent(file).projects()).toEqual([]);
  });
});

describe('several projects on one server', () => {
  it('starts with none, then opens and creates them, each tab with its own', async () => {
    const { server, call } = await run();
    expect((await metas(base(server))).project).toBe('');
    expect((await call('/api/project')).status).toBe(404);
    const [a, b] = [folder('a = circle "One"\n'), join(temp(), 'b')];
    const opened = await call('/api/open', { folder: a });
    const created = await call('/api/create', { name: 'Bee', folder: b, text: 'b = circle "Two"\n' });
    expect(opened.body).toEqual({ ok: true, id: projectId(a) });
    expect((await metas(`${base(server)}/?p=${created.body.id}`)).project).toBe(created.body.id);
    expect((await call('/api/project', undefined, opened.body.id)).body.project.files[0].text).toContain('One');
    const two = (await call('/api/project', undefined, created.body.id)).body;
    expect(two.project.name).toBe('Bee');
    // A write lands in the project of the tab it came from.
    const w = await call('/api/file', { file: 'main.abs', text: 'c = circle\n', base: two.versions['main.abs'] }, created.body.id, 'PUT');
    expect(w.status).toBe(200);
    expect(readFileSync(join(b, 'main.abs'), 'utf8')).toBe('c = circle\n');
    expect(readFileSync(join(a, 'main.abs'), 'utf8')).toContain('One');
    expect((await call('/api/projects')).body.recent.map((p: { name: string }) => p.name)).toEqual(['Bee', 'P']);
  });

  it('refuses an id it does not know, and never puts it in the page', async () => {
    const { server, call } = await run(folder());
    expect((await call('/api/project', undefined, 'deadbeef')).status).toBe(404);
    expect((await metas(`${base(server)}/?p=${encodeURIComponent('"><script>')}`)).project).toBe('');
    expect((await call('/api/open', { folder: temp() })).status).toBe(400);
  });

  it('lays a project out for the picture without writing to it', async () => {
    const a = folder('a = circle "Pump"\n');
    const { call } = await run(a);
    const r = await call(`/api/preview?project=${projectId(a)}`);
    expect(Object.keys(r.body.bundle.views).length).toBe(1);
    expect(r.body.changed).toBeGreaterThan(0);
    expect(existsSync(join(a, 'main.layout.json'))).toBe(false);
  });

  it('passes the folder window on, and needs the token for it', async () => {
    const asked: string[] = [];
    const { server, call } = await run(undefined, { choose: async (s) => (asked.push(s), { ok: true, folder: 'D:\\x' }) });
    expect((await call('/api/browse', { start: 'D:\\' })).body).toEqual({ ok: true, folder: 'D:\\x' });
    for (const path of ['/api/browse', '/api/open', '/api/create']) {
      expect((await fetch(base(server) + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(403);
    }
    expect(asked).toEqual(['D:\\']);
  });
});

describe('start', () => {
  const go = async (dir: string | undefined, home: string, idleMs = 60_000) => {
    const opened: string[] = [];
    const server = await start(dir, { home, editorDir: editorDir(), idleMs, port: 0 }, quiet, (u) => opened.push(u));
    if (server) servers.push(server);
    return { server, url: opened[0]! };
  };

  it('a second start opens the first one again', async () => {
    const home = join(temp(), 'home');
    const first = await go(undefined, home);
    const a = folder();
    const second = await go(a, home);
    expect(second.server).toBeUndefined();
    expect(second.url).toBe(`${first.url}?p=${projectId(a)}`);
    expect((await metas(second.url)).project).toBe(projectId(a));
  });

  it('stops once no tab has been open for a while, not before', async () => {
    const home = join(temp(), 'home');
    const { server, url } = await go(undefined, home, 400);
    const { token } = await metas(url);
    const tab = new AbortController();
    await fetch(`${url}api/events?token=${token}`, { signal: tab.signal });
    await new Promise((r) => setTimeout(r, 700));
    expect(server!.listening).toBe(true);
    const closed = new Promise((r) => server!.once('close', r));
    tab.abort();
    await closed;
    expect(existsSync(join(home, 'running.json'))).toBe(false);
  });

  it('opens an empty folder, but not one with other things in it', async () => {
    const home = join(temp(), 'home');
    const other = temp();
    mkdirSync(join(other, 'stuff'));
    await expect(go(other, home)).rejects.toThrow(/no Abstractify project/);
    expect((await go(temp(), home)).url).toMatch(/\?p=/);
  });
});
