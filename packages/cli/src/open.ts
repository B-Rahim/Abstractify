import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isSea } from 'node:sea';
import { pathToFileURL } from 'node:url';
import { formatDiagnostic } from '@abstractify/core';
import { viewerTemplate } from './assets.js';
import { bundleProject, console_, renderHtml, type Output } from './commands.js';
import { findProject, homeDir, projectId, Recent } from './projects.js';
import { serve, type ServeOptions } from './serve.js';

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

const FIRST_PORT = 4100;
const PORTS_TO_TRY = 20;

/** `serve` on the first free port from 4100, or on `port` only. */
async function serveOnFree(dir: string | undefined, port: number | undefined, opts: Omit<ServeOptions, 'port' | 'host'>, io: Output): Promise<Server> {
  const first = port ?? FIRST_PORT;
  const last = port === undefined ? first + PORTS_TO_TRY - 1 : first;
  for (let at = first; ; at++) {
    try {
      return await serve(dir, { ...opts, port: at, host: '127.0.0.1' }, io);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
      if (at >= last) throw new Error(first === last ? `port ${at} is already in use` : `ports ${first} to ${last} are all in use; choose one with --port`);
    }
  }
}
const portOf = (server: Server) => (server.address() as { port: number }).port;

/** `abstract edit`: the project in the browser editor. */
export async function edit(dir: string, opts: { port?: number; open?: boolean; editorDir?: string; recent?: Recent }, io: Output = console_, open: Opener = openBrowser): Promise<Server> {
  const root = projectDir(dir);
  const server = await serveOnFree(root, opts.port, { editorDir: opts.editorDir, recent: opts.recent }, io);
  opts.recent?.add(root);
  if (opts.open !== false) open(`http://127.0.0.1:${portOf(server)}/`, io);
  return server;
}

/** How long the program stays after its last browser tab closed: a tab the browser put to sleep may still come back. */
const IDLE_MS = 5 * 60_000;

/**
 * `abstract start`: the program as an app, what its icon runs. It opens the
 * window that opens or creates a project (or `dir` itself) and stops by itself
 * some time after the last tab is closed. A second start uses the first one,
 * found through a small file in `home`, and answers nothing.
 */
export async function start(dir: string | undefined, opts: { home?: string; open?: boolean; editorDir?: string; idleMs?: number; port?: number } = {}, io: Output = console_, open: Opener = openBrowser): Promise<Server | undefined> {
  if (opts.open === false) open = () => undefined;
  const home = opts.home ?? homeDir();
  const recent = new Recent(join(home, 'recent.json'));
  let path = '/';
  if (dir !== undefined) {
    const root = projectDir(dir);
    // An empty folder opens too: the editor then asks for the first page.
    if (readdirSync(root).length) {
      const found = findProject(root);
      if (!found.ok) throw new Error(found.error);
    }
    recent.add(root);
    path = `/?p=${projectId(root)}`;
  }
  const running = join(home, 'running.json');
  const other = await runningPort(running);
  if (other) {
    open(`http://127.0.0.1:${other}${path}`, io);
    return undefined;
  }
  const server = await serveOnFree(
    undefined,
    opts.port,
    {
      editorDir: opts.editorDir,
      recent,
      idle: {
        ms: opts.idleMs ?? IDLE_MS,
        stop: () => {
          server.close();
          server.closeAllConnections();
        },
      },
    },
    io,
  );
  const port = portOf(server);
  mkdirSync(home, { recursive: true });
  writeFileSync(running, JSON.stringify({ port }));
  server.on('close', () => rmSync(running, { force: true }));
  open(`http://127.0.0.1:${port}${path}`, io);
  return server;
}

/** The port of an Abstractify started before and still there, or nothing. */
async function runningPort(file: string): Promise<number | undefined> {
  try {
    const { port } = JSON.parse(readFileSync(file, 'utf8')) as { port?: unknown };
    if (!Number.isInteger(port)) return undefined;
    const res = await fetch(`http://127.0.0.1:${port as number}/api/hello`, { signal: AbortSignal.timeout(1500) });
    return ((await res.json()) as { app?: unknown }).app === 'abstractify' ? (port as number) : undefined;
  } catch {
    return undefined;
  }
}

/** `abstract` alone, or a double-click on it: `start` on its own, without a terminal, so none has to stay open. */
export function startApart(): void {
  const args = isSea() ? ['start'] : [process.argv[1]!, 'start'];
  spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true, cwd: homedir() }).unref();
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
