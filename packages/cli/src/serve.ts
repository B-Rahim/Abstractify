import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleProject, console_, renderHtml, viewerTemplate, type Output } from './commands.js';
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
 *   DELETE /api/file   `{ file, base }`: delete a page (and its layout) if it is still at `base`
 *   PUT  /api/image    `{ name, data }` (base64): save a picture in `images/`; answers `{ file }`
 *   GET  /api/export   the project as one self-contained viewer page (File > Export as HTML), as `abstractify export` writes it
 *   GET  /api/image?file=images/x.png  a picture of the project (the token in the query, as for an <img>)
 *   GET  /api/events   server-sent events: files changed by someone else
 *
 * It listens on loopback only: anyone who can reach the port could fetch the
 * page and with it the token, so binding to a network address is refused. A web page from another site must not be
 * able to read or write the project: requests whose Host is not this server
 * (DNS rebinding) or whose Origin is another site are refused, and writes must
 * be JSON (which a cross-site form cannot send without a preflight). Every API
 * call also carries a token that only the page this server served knows.
 */
export async function serve(dir: string, opts: { port: number; host: string; editorDir?: string }, io: Output = console_): Promise<Server> {
  if (!LOOPBACK.has(opts.host)) {
    throw new Error(`refusing to serve on ${opts.host}: the editor can write the project's files, so it only listens on this computer (127.0.0.1, localhost or ::1)`);
  }
  const ws = new Workspace(dir);
  const token = randomBytes(18).toString('base64url');
  const assets = opts.editorDir ?? editorDist();
  /** Open event streams, with the id of the editor tab each belongs to. */
  const clients = new Map<ServerResponse, string>();
  const send = (c: Change) => {
    for (const [res, id] of clients) if (!c.by || c.by !== id) res.write(`data: ${JSON.stringify(c)}\n\n`);
  };
  ws.watch(
    (c) => {
      io.out(`${c.file} changed on disk`);
      send(c);
    },
    (e) => io.err(`watching the project failed: ${e.message}`),
  );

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
    // EventSource cannot set headers: the event stream takes the token in the query.
    if (url.pathname.startsWith('/api/') && (req.headers['x-abstractify-token'] ?? url.searchParams.get('token')) !== token) return json(res, 403, { error: 'missing or wrong token' });

    if (url.pathname === '/api/project' && req.method === 'GET') return json(res, 200, ws.snapshot());
    if (url.pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(': connected\n\n');
      clients.set(res, url.searchParams.get('client') ?? '');
      req.on('close', () => clients.delete(res));
      return;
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
      if (r.ok) send({ file: msg.file, text: msg.text, version: r.version, by: String(req.headers['x-abstractify-client'] ?? '') || 'unknown' });
      return json(res, r.ok ? 200 : 'conflict' in r ? 409 : 400, r);
    }
    if (url.pathname === '/api/file' && req.method === 'DELETE') {
      if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'send JSON' });
      let msg: { file?: unknown; base?: unknown };
      try {
        msg = JSON.parse(await readBody(req, 64 * 1024)) as typeof msg;
      } catch {
        return json(res, 400, { error: 'invalid JSON' });
      }
      if (typeof msg.file !== 'string' || typeof msg.base !== 'string') return json(res, 400, { error: 'expected { file, base }' });
      let r: ReturnType<Workspace['remove']>;
      try {
        r = ws.remove(msg.file, msg.base);
      } catch (e) {
        return json(res, 500, { ok: false, error: `could not delete ${msg.file}: ${e instanceof Error ? e.message : String(e)}` });
      }
      if (r.ok) send({ file: msg.file, text: null, version: null, by: String(req.headers['x-abstractify-client'] ?? '') || 'unknown' });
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
        html = renderHtml(viewerTemplate(), (await bundleProject(resolve(dir), { write: false })).bundle);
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
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    if (req.method !== 'GET') return void res.writeHead(405).end();
    return staticFile(res, assets, url.pathname, token);
  };

  try {
    await new Promise<void>((ok, fail) => server.once('error', fail).listen(opts.port, opts.host, ok));
  } catch (e) {
    ws.close();
    throw e;
  }
  const port = (server.address() as { port: number }).port;
  io.out(`editing ${ws.root} at http://${opts.host === '0.0.0.0' ? 'localhost' : opts.host}:${port}/ (Ctrl+C to stop)`);
  server.on('close', () => ws.close());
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

function staticFile(res: ServerResponse, dir: string, path: string, token: string): void {
  let rel: string;
  try {
    rel = normalize(decodeURIComponent(path)).replace(/^[\\/]+/, '');
  } catch {
    return void res.writeHead(400).end();
  }
  let full = resolve(dir, rel || 'index.html');
  if (!full.startsWith(resolve(dir) + sep) && full !== resolve(dir)) return void res.writeHead(404).end();
  // Unknown paths are the editor's own routes.
  if (!existsSync(full) || statSync(full).isDirectory()) full = join(dir, 'index.html');
  if (!existsSync(full)) return void res.writeHead(500).end('The editor is not built. Run `pnpm --filter @abstractify/editor build` first.');
  const immutable = /[\\/]assets[\\/]/.test(full);
  res.writeHead(200, { 'content-type': TYPES[extname(full)] ?? 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-store' });
  if (full.endsWith('index.html')) {
    const html = readFileSync(full, 'utf8').replace('</head>', () => `<meta name="abstractify-token" content="${token}"></head>`);
    return void res.end(html);
  }
  res.end(readFileSync(full));
}

function editorDist(): string {
  return dirname(fileURLToPath(import.meta.resolve('@abstractify/editor/index.html')));
}
