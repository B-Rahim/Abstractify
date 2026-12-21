import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bundleProject } from '../src/commands.js';
import { serve } from '../src/serve.js';
import { Workspace } from '../src/workspace.js';

// Pictures of the project (`icon: "images/plan.png"`): saved by the editor, served back, embedded in an export.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const quiet = { out: () => {}, err: () => {} };
let dir: string;
let server: Server;
let port: number;
let token: string;

function call(path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; type: string; body: Buffer }> {
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => ok({ status: res.statusCode!, type: String(res.headers['content-type']), body: Buffer.concat(chunks) }));
    });
    req.on('error', fail);
    req.end(opts.body);
  });
}
const upload = (name: string, bytes: Buffer) =>
  call('/api/image', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-abstractify-token': token }, body: JSON.stringify({ name, data: bytes.toString('base64') }) });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'abs-img-'));
  writeFileSync(join(dir, 'abstractify.yml'), 'name: t\nroot: main.abs\n');
  writeFileSync(join(dir, 'main.abs'), 'a = rectangle\n');
  const editor = join(dir, '.editor');
  mkdirSync(editor);
  writeFileSync(join(editor, 'index.html'), '<html><head></head><body>editor</body></html>');
  server = await serve(dir, { port: 0, host: '127.0.0.1', editorDir: editor }, quiet);
  port = (server.address() as { port: number }).port;
  token = /abstractify-token" content="([^"]+)"/.exec((await call('/')).body.toString())![1]!;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('pictures', () => {
  it('saves a picture in images/, reuses the same bytes, and numbers another of the same name', async () => {
    const first = JSON.parse((await upload('Floor Plan.PNG', PNG)).body.toString());
    expect(first).toEqual({ ok: true, file: 'images/floor-plan.png' });
    expect(readFileSync(join(dir, 'images/floor-plan.png')).equals(PNG)).toBe(true);
    expect(JSON.parse((await upload('Floor Plan.png', PNG)).body.toString()).file).toBe('images/floor-plan.png');
    expect(JSON.parse((await upload('floor plan.png', Buffer.concat([PNG, Buffer.from([0])]))).body.toString()).file).toBe('images/floor-plan-2.png');
  });

  it('refuses what is not a picture, and a name cannot lead out of images/', async () => {
    expect((await upload('notes.txt', Buffer.from('x'))).status).toBe(400);
    const r = JSON.parse((await upload('../../evil.png', PNG)).body.toString());
    expect(r.file).toBe('images/evil.png');
  });

  it('serves a picture with the token, and only pictures inside the project', async () => {
    const ok = await call(`/api/image?file=images/floor-plan.png&token=${token}`);
    expect(ok.status).toBe(200);
    expect(ok.type).toBe('image/png');
    expect((await call('/api/image?file=images/floor-plan.png')).status).toBe(403);
    expect((await call(`/api/image?file=main.abs&token=${token}`)).status).toBe(404);
    expect((await call(`/api/image?file=../x.png&token=${token}`)).status).toBe(404);
  });

  it('puts the pictures an export shows inside it', async () => {
    writeFileSync(join(dir, 'main.abs'), 'plan = icon "Plan" { icon: "images/floor-plan.png" }\n');
    const { bundle } = await bundleProject(dir);
    expect(bundle.images?.['images/floor-plan.png']).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
    const el = Object.values(bundle.elements).find((e) => e.path === 'plan')!;
    expect(el.icon).toBe('images/floor-plan.png');
    expect(existsSync(join(dir, 'main.layout.json'))).toBe(true);
  });

  it('lists the pictures in images/ for the Icon field, with the token only', async () => {
    writeFileSync(join(dir, 'images/readme.txt'), 'not a picture');
    const r = await call('/api/images', { headers: { 'x-abstractify-token': token } });
    expect(JSON.parse(r.body.toString())).toEqual({ images: ['images/evil.png', 'images/floor-plan-2.png', 'images/floor-plan.png'] });
    expect((await call('/api/images')).status).toBe(403);
  });

  it('an Icon without a picture (the palette Image) is an empty box the size of a picture', async () => {
    writeFileSync(join(dir, 'main.abs'), 'pic = icon "Picture"\n');
    const { bundle } = await bundleProject(dir);
    const node = Object.values(bundle.views).flatMap((v) => v.nodes).find((n) => n.element === 'pic')!;
    expect(node.height).toBe(142);
    expect(node.width).toBeGreaterThanOrEqual(160);
  });

  it('the workspace finds no picture for a missing or hidden file', () => {
    const ws = new Workspace(dir);
    expect(ws.readImage('images/none.png')).toBeNull();
    expect(ws.readImage('.editor/x.png')).toBeNull();
  });
});
