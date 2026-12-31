import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { editorFiles, viewerTemplate, type EditorFiles } from './assets.js';
import { chooseFolder, type ChooseFolder } from './choose-folder.js';
import { bundleProject, console_, renderHtml, type Output } from './commands.js';
import { projectScript } from './embed.js';
import { createProject, findProject, projectId, Recent, unpackProject } from './projects.js';
import { showFolder, type ShowFolder } from './show-folder.js';
import { Workspace, type Change } from './workspace.js';

/**
 * `abstractify serve`: the browser editor for the project in `dir` (ADR-0012).
 *
 * The server only reads and writes text; the editor parses, edits and lays out
 * in the browser. API:
 *   GET  /api/project  the project files, their versions and layout sidecars
 *   PUT  /api/file     `{ file, text, base, for? }`: write if the file is still at `base`
 *                      (and, for a layout, its diagram text is still at `for.version`);
 *                      409 with the current text otherwise
 *   DELETE /api/file   `{ file, base, next? }`: delete a page (and its layout) if it is still at `base`;
 *                      `next` is the page that takes the main page's place, when that one is deleted
 *   PUT  /api/image    `{ name, data }` (base64): save a picture in `images/`; answers `{ file }`
 *   GET  /api/export   the project as one self-contained viewer page (File > Export as HTML), as `abstractify export` writes it;
 *                      with `?include=project` the project itself is in it too (ADR-0037)
 *   POST /api/show     opens the project's folder in the system's file manager
 *   GET  /api/image?file=images/x.png  a picture of the project (the token in the query, as for an <img>)
 *   GET  /api/events   server-sent events: files changed by someone else
 *
 * These are about one project: the one `x-abstractify-project` (or `project` in
 * the query) names, or `dir`. One server can have several open, each in its own
 * browser tab (`/?p=<id>`), so a tab never writes into another one's project.
 * Without `dir` and `p` the page is the empty window that opens or creates one:
 *   GET  /api/projects the recent projects, and where a new one would go
 *   GET  /api/preview  a project laid out for the Open window's picture; nothing is written
 *   POST /api/open     `{ folder }`: checks it and answers the project's `{ id }`
 *   POST /api/create   `{ name, folder, text }`: a new project, in a new or empty folder only
 *   POST /api/unpack   `{ folder, name, root, files, images }`: a new project from an HTML export, in a new or empty folder only
 *   POST /api/browse   `{ start }`: the system's own folder window; answers `{ folder }`
 *   GET  /api/hello    says this is Abstractify (no token: a second start looks for the first)
 *
 * It listens on loopback only: anyone who can reach the port could fetch the
 * page and with it the token, so binding to a network address is refused. A web page from another site must not be
 * able to read or write the project: requests whose Host is not this server
 * (DNS rebinding) or whose Origin is another site are refused, and writes must
 * be JSON (which a cross-site form cannot send without a preflight). Every API
 * call also carries a token that only the page this server served knows.
 */
export interface ServeOptions {
  port: number;
  host: string;
  editorDir?: string | undefined;
  /** The recent projects; kept in memory only unless given. */
  recent?: Recent | undefined;
  choose?: ChooseFolder | undefined;
  show?: ShowFolder | undefined;
  /** Called once no editor tab has been open for `ms`. */
  idle?: { ms: number; stop: () => void } | undefined;
}

interface OpenProject {
  id: string;
  ws: Workspace;
  /** Open event streams, with the id of the editor tab each belongs to. */
  clients: Map<ServerResponse, string>;
  closing?: NodeJS.Timeout | undefined;
}

/** A project no tab shows any more is let go of after this: a watched folder can't be renamed or deleted on Windows. */
const LET_GO_MS = 30_000;

export async function serve(dir: string | undefined, opts: ServeOptions, io: Output = console_): Promise<Server> {
  if (!LOOPBACK.has(opts.host)) {
    throw new Error(`refusing to serve on ${opts.host}: the editor can write the project's files, so it only listens on this computer (127.0.0.1, localhost or ::1)`);
  }
  const token = randomBytes(18).toString('base64url');
  const assets = editorFiles(opts.editorDir);
  const recent = opts.recent ?? new Recent();
  const choose = opts.choose ?? chooseFolder;
  const open = new Map<string, OpenProject>();
  /** Folders opened here, by id: a tab finds its project again after it was let go of. */
  const folders = new Map<string, string>();
  const folderOf = (id: string) => folders.get(id) ?? recent.find(id);

  const openProject = (folder: string): OpenProject => {
    const id = projectId(folder);
    const had = open.get(id);
    if (had) return had;
    const ws = new Workspace(folder);
    const p: OpenProject = { id, ws, clients: new Map() };
    ws.watch(
      (c) => {
        io.out(`${c.file} changed on disk`);
        send(p, c);
      },
      (e) => io.err(`watching the project failed: ${e.message}`),
    );
    folders.set(id, folder);
    open.set(id, p);
    return p;
  };
  const send = (p: OpenProject, c: Change) => {
    for (const [res, id] of p.clients) if (!c.by || c.by !== id) res.write(`data: ${JSON.stringify(c)}\n\n`);
  };
  const main = dir === undefined ? undefined : openProject(resolve(dir));
  const closeAll = () => {
    clearTimeout(idleTimer);
    for (const p of open.values()) (clearTimeout(p.closing), p.ws.close());
    open.clear();
  };
  /** The project a request is about, if there is one and its folder is still there. */
  const projectOf = (req: IncomingMessage, url: URL): OpenProject | undefined => {
    const id = req.headers['x-abstractify-project'] ?? url.searchParams.get('project');
    if (!id) return main;
    const had = open.get(String(id));
    if (had) return had;
    const folder = folderOf(String(id));
    return folder && existsSync(folder) ? openProject(folder) : undefined;
  };

  // The tabs open, on a project or on the empty window; with none left for a while, the program may stop.
  let tabs = 0;
  let idleTimer: NodeJS.Timeout | undefined;
  const waitIdle = () => {
    clearTimeout(idleTimer);
    if (opts.idle && !tabs) idleTimer = setTimeout(opts.idle.stop, opts.idle.ms);
  };

  const server = createServer((req, res) => {
    void handle(req, res).catch((e: unknown) => {
      io.err(`request failed: ${e instanceof Error ? e.message : String(e)}`);
      if (!res.headersSent) json(res, 500, { error: 'internal error' });
      else res.end();
    });
  });

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const port = (server.address() as { port: number } | null)?.port ?? opts.port;
    if (!trustedHost(req.headers.host, port, opts.host)) return void res.writeHead(403).end('forbidden host');
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) return void res.writeHead(403).end('forbidden origin');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/api/hello' && req.method === 'GET') return json(res, 200, { app: 'abstractify' });
    // EventSource cannot set headers: the event stream takes the token in the query.
    if (url.pathname.startsWith('/api/') && (req.headers['x-abstractify-token'] ?? url.searchParams.get('token')) !== token) return json(res, 403, { error: 'missing or wrong token' });

    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET') return void res.writeHead(405).end();
      const asked = url.searchParams.get('p');
      const folder = asked ? folderOf(asked) : undefined;
      return staticFile(res, assets, url.pathname, { token, project: asked ? (folder && existsSync(folder) ? asked : '') : (main?.id ?? '') });
    }

    if (url.pathname === '/api/projects' && req.method === 'GET') return json(res, 200, { recent: recent.projects(), parent: recent.parent() });
    if (['/api/open', '/api/create', '/api/unpack', '/api/browse'].includes(url.pathname) && req.method === 'POST') {
      if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'send JSON' });
      let msg: Record<string, unknown>;
      try {
        msg = Object(JSON.parse(await readBody(req, url.pathname === '/api/unpack' ? 256 * 1024 * 1024 : 1024 * 1024))) as typeof msg;
      } catch {
        return json(res, 400, { error: 'invalid JSON' });
      }
      const text = (k: string) => (typeof msg[k] === 'string' ? (msg[k] as string) : '');
      if (url.pathname === '/api/browse') {
        const r = await choose(text('start'));
        return json(res, 200, r);
      }
      const r =
        url.pathname === '/api/open'
          ? findProject(text('folder'))
          : url.pathname === '/api/unpack'
            ? unpackProject(text('folder'), { name: text('name') || 'project', root: text('root') || 'main.abs', files: Object(msg.files ?? {}), images: Object(msg.images ?? {}) })
            : createProject(text('name'), text('folder'), text('text'), msg.layout);
      if (!r.ok) return json(res, 400, r);
      recent.add(r.folder);
      const id = projectId(r.folder);
      folders.set(id, r.folder);
      return json(res, 200, { ok: true, id });
    }
    const p = projectOf(req, url);
    if (url.pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(': connected\n\n');
      tabs++;
      clearTimeout(idleTimer);
      if (p) {
        clearTimeout(p.closing);
        p.clients.set(res, url.searchParams.get('client') ?? '');
      }
      req.on('close', () => {
        tabs--;
        if (server.listening) waitIdle();
        if (!p) return;
        p.clients.delete(res);
        if (p === main || p.clients.size || !server.listening) return;
        clearTimeout(p.closing);
        p.closing = setTimeout(() => (p.ws.close(), open.delete(p.id)), LET_GO_MS);
      });
      return;
    }
    if (!p) return json(res, 404, { error: 'This project is not there any more.' });
    const { ws } = p;
    if (url.pathname === '/api/project' && req.method === 'GET') return json(res, 200, ws.snapshot());
    if (url.pathname === '/api/show' && req.method === 'POST') {
      return (await (opts.show ?? showFolder)(ws.root)) ? json(res, 200, { ok: true }) : json(res, 500, { ok: false, error: `The folder could not be opened. It is ${ws.root}` });
    }
    if (url.pathname === '/api/preview' && req.method === 'GET') {
      const { project, bundle } = await bundleProject(ws.root, { write: false, redraw: false });
      const changed = Math.max(0, ...project.diagrams.map((d) => statSync(join(ws.root, d.file), { throwIfNoEntry: false })?.mtimeMs ?? 0));
      return json(res, 200, { bundle, changed });
    }
    if (url.pathname === '/api/file' && req.method === 'PUT') {
      if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'send JSON' });
      const body = await readBody(req, 16 * 1024 * 1024);
      let msg: { file?: unknown; text?: unknown; base?: unknown; for?: unknown };
      try {
        msg = JSON.parse(body) as typeof msg;
      } catch {
        return json(res, 400, { error: 'invalid JSON' });
      }
      if (typeof msg.file !== 'string' || typeof msg.text !== 'string' || !(typeof msg.base === 'string' || msg.base === null)) {
        return json(res, 400, { error: 'expected { file, text, base }' });
      }
      const f = msg.for as { file?: unknown; version?: unknown } | undefined;
      if (f !== undefined && (typeof f !== 'object' || f === null || typeof f.file !== 'string' || !(typeof f.version === 'string' || f.version === null))) {
        return json(res, 400, { error: 'expected for: { file, version }' });
      }
      const layoutFor = f ? { file: f.file as string, version: f.version as string | null } : undefined;
      let r: ReturnType<Workspace['write']>;
      try {
        r = ws.write(msg.file, msg.text, msg.base, layoutFor);
      } catch (e) {
        return json(res, 500, { ok: false, error: `could not write ${msg.file}: ${e instanceof Error ? e.message : String(e)}` });
      }
      // Other tabs hear about it; the tab that wrote it already knows.
      if (r.ok) send(p, { file: msg.file, text: msg.text, version: r.version, by: String(req.headers['x-abstractify-client'] ?? '') || 'unknown' });
      return json(res, r.ok ? 200 : 'conflict' in r ? 409 : 400, r);
    }
    if (url.pathname === '/api/file' && req.method === 'DELETE') {
      if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'send JSON' });
      let msg: { file?: unknown; base?: unknown; next?: unknown };
      try {
        msg = JSON.parse(await readBody(req, 64 * 1024)) as typeof msg;
      } catch {
        return json(res, 400, { error: 'invalid JSON' });
      }
      if (typeof msg.file !== 'string' || typeof msg.base !== 'string' || (msg.next !== undefined && typeof msg.next !== 'string')) return json(res, 400, { error: 'expected { file, base, next? }' });
      let r: ReturnType<Workspace['remove']>;
      try {
        r = ws.remove(msg.file, msg.base, msg.next);
      } catch (e) {
        return json(res, 500, { ok: false, error: `could not delete ${msg.file}: ${e instanceof Error ? e.message : String(e)}` });
      }
      const by = String(req.headers['x-abstractify-client'] ?? '') || 'unknown';
      if (r.ok) send(p, { file: msg.file, text: null, version: null, by });
      if (r.ok && r.settings) send(p, { file: 'abstractify.yml', ...r.settings, by });
      return json(res, r.ok ? 200 : 'conflict' in r ? 409 : 400, r);
    }
    if (url.pathname === '/api/image' && req.method === 'PUT') {
      if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'send JSON' });
      let msg: { name?: unknown; data?: unknown };
      try {
        msg = JSON.parse(await readBody(req, 16 * 1024 * 1024)) as typeof msg;
      } catch {
        return json(res, 400, { error: 'invalid JSON or too large (pictures up to 12 MB)' });
      }
      if (typeof msg.name !== 'string' || typeof msg.data !== 'string') return json(res, 400, { error: 'expected { name, data }' });
      const r = ws.saveImage(msg.name, Buffer.from(msg.data, 'base64'));
      return json(res, r.ok ? 200 : 400, r);
    }
    if (url.pathname === '/api/export' && req.method === 'GET') {
      let html: string;
      try {
        html = renderHtml(viewerTemplate(), (await bundleProject(ws.root, { write: false, redraw: false, expand: true })).bundle, url.searchParams.get('include') === 'project' ? projectScript(ws.root) : '');
      } catch (e) {
        return json(res, 500, { error: e instanceof Error ? e.message : String(e) });
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return void res.end(html);
    }
    if (url.pathname === '/api/image' && req.method === 'GET') {
      const img = ws.readImage(url.searchParams.get('file') ?? '');
      if (!img) return json(res, 404, { error: 'no such picture' });
      // An SVG is shown as a picture only: its scripts must never run on this origin.
      res.writeHead(200, { 'content-type': img.type, 'cache-control': 'no-cache', ...(img.type === 'image/svg+xml' ? { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}) });
      return void res.end(img.bytes);
    }
    return json(res, 404, { error: 'not found' });
  };

  try {
    await new Promise<void>((ok, fail) => server.once('error', fail).listen(opts.port, opts.host, ok));
  } catch (e) {
    closeAll();
    throw e;
  }
  const port = (server.address() as { port: number }).port;
  io.out(`${main ? `editing ${main.ws.root}` : 'Abstractify'} at http://${opts.host === '0.0.0.0' ? 'localhost' : opts.host}:${port}/ (Ctrl+C to stop)`);
  server.on('close', closeAll);
  waitIdle();
  return server;
}

/** Host names a browser uses to reach this server; anything else is a rebinding attack. */
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

/** The editor page must not be framed by another site (clickjacking), nor leak its URL. */
const SECURITY_HEADERS = {
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

function trustedHost(host: string | undefined, port: number, bound: string): boolean {
  if (!host) return false;
  const names = new Set(['localhost', '127.0.0.1', '[::1]', bound.includes(':') ? `[${bound}]` : bound]);
  return [...names].some((n) => host === `${n}:${port}` || (port === 80 && host === n));
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        fail(new Error('request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
};

function staticFile(res: ServerResponse, files: EditorFiles, path: string, page: { token: string; project: string }): void {
  let rel: string;
  try {
    rel = posix.normalize(decodeURIComponent(path).replaceAll('\\', '/')).replace(/^\/+/, '');
  } catch {
    return void res.writeHead(400).end();
  }
  if (rel === '..' || rel.startsWith('../')) return void res.writeHead(404).end();
  // Unknown paths are the editor's own routes.
  let body = files(rel);
  if (!body) body = files((rel = 'index.html'));
  if (!body) return void res.writeHead(500).end('The editor is not built. Run `pnpm --filter @abstractify/editor build` first.');
  const immutable = /(^|\/)assets\//.test(rel);
  res.writeHead(200, { 'content-type': TYPES[posix.extname(rel)] ?? 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-store' });
  if (rel === 'index.html') return void res.end(body.toString('utf8').replace('</head>', () => `<meta name="abstractify-token" content="${page.token}"><meta name="abstractify-project" content="${page.project}"></head>`));
  res.end(body);
}
