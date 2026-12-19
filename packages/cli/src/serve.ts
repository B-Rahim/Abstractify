import { watch } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { formatDiagnostic } from '@abstractify/core';
import { bundleProject, console_, renderHtml, viewerTemplate, type Output } from './commands.js';

/**
 * `abstractify serve`: read-only viewer with live reload (ADR-0012). Every
 * change to a project file rebuilds the page and tells open tabs to reload.
 */
export async function serve(dir: string, opts: { port: number; host: string }, io: Output = console_): Promise<void> {
  const root = resolve(dir);
  const clients = new Set<ServerResponse>();
  let page = '';

  // One rebuild at a time: a change during a rebuild queues one more, so an
  // older, slower rebuild can never overwrite a newer page or sidecar.
  let running = false;
  let dirty = false;
  const rebuild = async (): Promise<void> => {
    if (running) {
      dirty = true;
      return;
    }
    running = true;
    try {
      const { project, bundle } = await bundleProject(root);
      // Read on every rebuild, so a rebuilt viewer is picked up without a restart.
      page = renderHtml(viewerTemplate(), bundle, RELOAD_SCRIPT);
      const errors = project.diagnostics.length;
      io.out(errors ? `rebuilt with ${errors} problem(s):` : 'rebuilt');
      for (const d of project.diagnostics) io.err(formatDiagnostic(d));
    } catch (e) {
      io.err(`rebuild failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    running = false;
    if (dirty) {
      dirty = false;
      return rebuild();
    }
    for (const c of clients) c.write('data: reload\n\n');
  };
  await rebuild();

  let timer: NodeJS.Timeout | undefined;
  watch(root, { recursive: true }, (_event, name) => {
    // Sidecars are written by the rebuild itself.
    if (!name || /\.layout\.json$/.test(name) || /(^|[\\/])(out|node_modules|\.git)([\\/]|$)/.test(name)) return;
    if (!/\.(abs|ya?ml)$/.test(name)) return;
    clearTimeout(timer);
    timer = setTimeout(() => void rebuild(), 120);
  });

  const server = createServer((req, res) => {
    if (req.url === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.url === '/' || req.url?.startsWith('/?')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(page);
      return;
    }
    res.writeHead(404).end('not found');
  });
  await new Promise<void>((ok) => server.listen(opts.port, opts.host, ok));
  io.out(`serving ${root} at http://${opts.host}:${opts.port}/ (Ctrl+C to stop)`);
}

const RELOAD_SCRIPT = `<script>new EventSource('/events').onmessage = () => location.reload();</script>`;
