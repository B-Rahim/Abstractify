import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatDiagnostic } from '@abstractify/core';
import { viewerTemplate } from './assets.js';
import { bundleProject, console_, renderHtml, type Output } from './commands.js';
import { serve } from './serve.js';

export type Opener = (url: string, io: Output) => void;

/** The program that opens a URL in the default browser. */
export function browserCommand(url: string, platform: NodeJS.Platform = process.platform): [string, string[]] {
  // Not `cmd /c start`: cmd would interpret `&` and `%` in the address.
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]];
  return [platform === 'darwin' ? 'open' : 'xdg-open', [url]];
}

export const openBrowser: Opener = (url, io) => {
  const [cmd, args] = browserCommand(url);
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
  child.on('error', () => io.err(`could not open the browser; open ${url} yourself`));
  child.unref();
};

function projectDir(dir: string): string {
  const root = resolve(dir);
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`no such folder: ${root}`);
  return root;
}

const PORTS_TO_TRY = 20;

/** `abstract edit`: `serve` on the first free port from 4100 (or on `port` only), opened in the browser. */
export async function edit(dir: string, opts: { port?: number; open?: boolean; editorDir?: string }, io: Output = console_, open: Opener = openBrowser): Promise<Server> {
  const root = projectDir(dir);
  const first = opts.port ?? 4100;
  const last = opts.port === undefined ? first + PORTS_TO_TRY - 1 : first;
  for (let port = first; ; port++) {
    try {
      const server = await serve(root, { port, host: '127.0.0.1', editorDir: opts.editorDir }, io);
      if (opts.open !== false) open(`http://127.0.0.1:${(server.address() as { port: number }).port}/`, io);
      return server;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
      if (port >= last) throw new Error(first === last ? `port ${port} is already in use` : `ports ${first} to ${last} are all in use; choose one with --port`);
    }
  }
}

/**
 * `abstract view`: the read-only viewer in the browser. The page goes to the
 * temp folder, one per project, and the project itself is left untouched.
 */
export async function view(dir: string, opts: { open?: boolean }, io: Output = console_, open: Opener = openBrowser): Promise<number> {
  const root = projectDir(dir);
  const { project, bundle } = await bundleProject(root, { write: false });
  for (const d of project.diagnostics) io.err(formatDiagnostic(d));
  if (!bundle.diagrams.length) {
    io.err(`nothing to view: no diagram in ${root}`);
    return 1;
  }
  const out = join(tmpdir(), 'abstractify', createHash('sha1').update(root).digest('hex').slice(0, 12));
  mkdirSync(out, { recursive: true });
  const file = join(out, 'index.html');
  writeFileSync(file, renderHtml(viewerTemplate(), bundle));
  io.out(`viewing ${root} (${file})`);
  if (opts.open !== false) open(pathToFileURL(file).href, io);
  return 0;
}
