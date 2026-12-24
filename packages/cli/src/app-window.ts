import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import type { Output } from './commands.js';

/** What this file asks of the computer; the tests put their own in its place. */
export interface System {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  exists: (path: string) => boolean;
  /** What a command prints, or nothing if it fails or is not there. */
  read: (cmd: string, args: string[]) => string;
  /** Starts a program on its own; false when it can't be started. */
  launch: (cmd: string, args: string[]) => Promise<boolean>;
}

const system: System = {
  platform: process.platform,
  env: process.env,
  exists: existsSync,
  read: (cmd, args) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 3000 });
    } catch {
      return '';
    }
  },
  launch: (cmd, args) =>
    new Promise((done) => {
      const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
      child.on('error', () => done(false));
      child.on('spawn', () => (child.unref(), done(true)));
    }),
};

export type Opener = (url: string, io: Output) => void | Promise<void>;

/** The program that opens a URL in the default browser. */
export function browserCommand(url: string, platform: NodeJS.Platform = process.platform): [string, string[]] {
  // Not `cmd /c start`: cmd would interpret `&` and `%` in the address.
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]];
  return [platform === 'darwin' ? 'open' : 'xdg-open', [url]];
}

/** Opens a normal tab of the default browser. */
export async function openBrowser(url: string, io: Output, sys: System = system): Promise<void> {
  if (!(await sys.launch(...browserCommand(url, sys.platform)))) io.err(`could not open the browser; open ${url} yourself`);
}

interface AppBrowser {
  /** How Windows names it as the default browser; an installation for one user adds an ending. */
  progId: RegExp;
  /** Below one of Windows' program folders. */
  exe: string;
  /** Its commands on Linux. */
  commands: string[];
  /** Its `.desktop` file, as the default browser on Linux. */
  desktop: RegExp;
}
const EDGE: AppBrowser = { progId: /^MSEdgeHTM\b/, exe: 'Microsoft\\Edge\\Application\\msedge.exe', commands: ['microsoft-edge', 'microsoft-edge-stable'], desktop: /^microsoft-edge(-stable)?\.desktop$/ };
const CHROME: AppBrowser = { progId: /^ChromeHTML\b/, exe: 'Google\\Chrome\\Application\\chrome.exe', commands: ['google-chrome', 'google-chrome-stable'], desktop: /^google-chrome(-stable)?\.desktop$/ };
const BRAVE: AppBrowser = { progId: /^BraveHTML\b/, exe: 'BraveSoftware\\Brave-Browser\\Application\\brave.exe', commands: ['brave-browser', 'brave-browser-stable', 'brave'], desktop: /^brave(-browser)?(-stable)?\.desktop$/ };

/**
 * The browser that can show Abstractify in a window of its own: the default one
 * if it can, as the editor's settings are kept there; otherwise Edge, then Chrome.
 */
export function appBrowser(sys: System = system): string | undefined {
  if (sys.platform !== 'win32' && sys.platform !== 'linux') return undefined;
  const usual = defaultBrowser(sys);
  for (const b of usual ? [usual, EDGE, CHROME] : [EDGE, CHROME]) {
    const path = installed(b, sys);
    if (path) return path;
  }
  return undefined;
}

function defaultBrowser(sys: System): AppBrowser | undefined {
  if (sys.platform === 'linux') {
    const name = sys.read('xdg-settings', ['get', 'default-web-browser']).trim();
    return [EDGE, CHROME, BRAVE].find((b) => b.desktop.test(name));
  }
  const key = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http';
  const reg = sys.env.SystemRoot ? win32.join(sys.env.SystemRoot, 'System32', 'reg.exe') : 'reg.exe';
  const ids = new Map<string, string>();
  let at = '';
  for (const line of sys.read(reg, ['query', key, '/s']).split(/\r?\n/)) {
    if (line.startsWith('HKEY_')) at = line.slice(line.lastIndexOf('\\http\\') + 6).toLowerCase();
    const id = /^\s+ProgId\s+REG_SZ\s+(\S+)/i.exec(line)?.[1];
    if (id) ids.set(at, id);
  }
  // Newer versions of Windows 11 keep the choice in the first, and leave an old one in the second.
  const id = ids.get('userchoicelatest\\progid') ?? ids.get('userchoice') ?? '';
  return [EDGE, CHROME, BRAVE].find((b) => b.progId.test(id));
}

function installed(b: AppBrowser, { platform, env, exists }: System): string | undefined {
  const paths =
    platform === 'win32'
      ? [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter((d) => d !== undefined).map((d) => win32.join(d, b.exe))
      : (env.PATH ?? '').split(':').filter(Boolean).flatMap((d) => b.commands.map((c) => posix.join(d, c)));
  return paths.find(exists);
}

/** Opens a window of its own, without tabs or an address bar; a normal tab when no browser here can. */
export async function openWindow(url: string, io: Output, sys: System = system): Promise<void> {
  const browser = appBrowser(sys);
  if (browser && (await sys.launch(browser, [`--app=${url}`]))) return;
  await openBrowser(url, io, sys);
}
