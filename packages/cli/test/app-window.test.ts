import { describe, expect, it } from 'vitest';
import { appBrowser, openWindow, type System } from '../src/app-window.js';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BRAVE = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const URL = 'http://127.0.0.1:4100/?p=1&x=a%20b';
const TAB = ['rundll32', 'url.dll,FileProtocolHandler', URL];

const HTTP = 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http';
/** What `reg query` prints on Windows 11, with the older key and the newer one. */
const registry = (old: string, latest?: string) =>
  ['', `${HTTP}\\UserChoice`, `    ProgID    REG_SZ    ${old}`, '    Hash    REG_SZ    x=', '', ...(latest ? [`${HTTP}\\UserChoiceLatest`, '    Hash    REG_SZ    y=', '', `${HTTP}\\UserChoiceLatest\\ProgId`, `    ProgId    REG_SZ    ${latest}`, ''] : [])].join('\r\n');

function windows(files: string[], reg = '', fails: string[] = []) {
  const launched: string[][] = [];
  const errors: string[] = [];
  const sys: System = {
    platform: 'win32',
    env: { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', SystemRoot: 'C:\\Windows' },
    exists: (p) => files.includes(p),
    read: () => reg,
    launch: async (cmd, args) => (launched.push([cmd, ...args]), !fails.includes(cmd)),
  };
  return { sys, launched, errors, io: { out: () => {}, err: (s: string) => void errors.push(s) } };
}

describe('the browser of the window', () => {
  const all = [EDGE, CHROME, BRAVE];
  it('is the default one if it can', () => {
    expect(appBrowser(windows(all, registry('ChromeHTML')).sys)).toBe(CHROME);
    expect(appBrowser(windows(all, registry('MSEdgeHTM')).sys)).toBe(EDGE);
    expect(appBrowser(windows(all, registry('BraveHTML.ABC123')).sys)).toBe(BRAVE);
  });

  it("follows Windows' newer key over the old one", () => {
    expect(appBrowser(windows(all, registry('ChromeHTML', 'BraveHTML')).sys)).toBe(BRAVE);
  });

  it('is Edge, then Chrome, for another default or none', () => {
    expect(appBrowser(windows(all, registry('FirefoxURL-308046B0AF4A39CB')).sys)).toBe(EDGE);
    expect(appBrowser(windows([CHROME, BRAVE]).sys)).toBe(CHROME);
    // The default one was removed.
    expect(appBrowser(windows([EDGE], registry('ChromeHTML')).sys)).toBe(EDGE);
    expect(appBrowser(windows([BRAVE], registry('FirefoxURL-1')).sys)).toBeUndefined();
  });

  it('is found where a user without rights installs it', () => {
    const own = 'C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe';
    expect(appBrowser(windows([own]).sys)).toBe(own);
  });

  it('is looked for on the PATH on Linux, and not at all on a Mac', () => {
    const files = ['/usr/bin/google-chrome', '/opt/bin/brave-browser'];
    const linux: System = { ...windows(files, 'brave-browser.desktop\n').sys, platform: 'linux', env: { PATH: '/usr/bin:/opt/bin' } };
    expect(appBrowser(linux)).toBe('/opt/bin/brave-browser');
    expect(appBrowser({ ...linux, read: () => 'firefox.desktop\n' })).toBe('/usr/bin/google-chrome');
    expect(appBrowser({ ...linux, platform: 'darwin' })).toBeUndefined();
  });
});

describe('opening', () => {
  it('opens a window of its own, the address untouched', async () => {
    const w = windows([EDGE]);
    await openWindow(URL, w.io, w.sys);
    expect(w.launched).toEqual([[EDGE, `--app=${URL}`]]);
  });

  it('opens a normal tab when neither is there', async () => {
    const w = windows([]);
    await openWindow(URL, w.io, w.sys);
    expect(w.launched).toEqual([TAB]);
    expect(w.errors).toEqual([]);
  });

  it('opens a normal tab when the browser does not start', async () => {
    const w = windows([EDGE], '', [EDGE]);
    await openWindow(URL, w.io, w.sys);
    expect(w.launched).toEqual([[EDGE, `--app=${URL}`], TAB]);
  });

  it('gives the address when nothing opens', async () => {
    const w = windows([], '', ['rundll32']);
    await openWindow(URL, w.io, w.sys);
    expect(w.errors[0]).toContain(URL);
  });
});
