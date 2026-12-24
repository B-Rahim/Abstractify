// Takes the README's screenshots from this project, in the real editor.
//   pnpm build; node docs/showcase/shoot.mjs [shot...]
// Needs Node 24 and Chrome, Chromium or Edge (or set CHROME to its path).
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../images');
const cli = join(here, '../../packages/cli/dist/index.js');
const PORT = 4391;
const DEBUG = 9391;
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('No Chrome found: set CHROME to its path');

// On a copy: what is opened and moved for a picture does not change the project.
const work = mkdtempSync(join(tmpdir(), 'abs-shots-'));
cpSync(here, join(work, 'project'), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    const v = await Promise.resolve().then(f).catch(() => undefined);
    if (v) return v;
  }
  throw new Error(`Timed out: ${what}`);
};

const server = spawn(process.execPath, [cli, 'serve', join(work, 'project'), '--port', String(PORT)], { stdio: 'ignore' });
const browser = spawn(chrome, ['--headless=new', `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${join(work, 'chrome')}`, '--no-first-run', '--disable-extensions', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
let ws;

try {
  await until('the editor', async () => (await fetch(`http://127.0.0.1:${PORT}/`)).ok);
  await until('the browser', async () => (await fetch(`http://127.0.0.1:${DEBUG}/json`)).ok);
  const page = await until('the browser', async () => (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find((t) => t.type === 'page'));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, no) => ((ws.onopen = r), (ws.onerror = no)));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) (waiting.get(d.id)(d), waiting.delete(d.id));
  };
  const send = (method, params = {}) =>
    new Promise((r, no) => {
      waiting.set(++n, (d) => (d.error ? no(new Error(`${method}: ${d.error.message}`)) : r(d.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
      setTimeout(() => no(new Error(`No answer to ${method}: ${JSON.stringify(params).slice(0, 200)}`)), 15000).unref();
    });
  await send('Page.enable');
  const js = async (code) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const mouse = (type, p, more = {}) => send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...more });
  /** The middle of an element, found by a selector and, if given, its text. */
  const at = (selector, text) =>
    until(`${selector} ${text ?? ''}`, () =>
      js(`const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => ${text ? `x.textContent.trim() === ${JSON.stringify(text)}` : 'true'}); if (!e) return; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`),
    );
  const click = async (selector, text) => {
    const p = await at(selector, text);
    await mouse('mousePressed', p, { button: 'left', clickCount: 1 });
    await mouse('mouseReleased', p, { button: 'left', clickCount: 1 });
    await sleep(500);
  };
  const node = (id) => `.react-flow__node[data-id="${id}"]`;
  let setup;
  let shots = 0;
  const open = async (place, { width = 1360, height = 820, scale = 2, keep = {}, page } = {}) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
    // What the editor remembers, set before it starts.
    if (setup) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: setup });
    ({ identifier: setup } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.href !== 'about:blank') { localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(keep)})) localStorage.setItem(k, v); }` }));
    const query = `?shot=${++shots}`;
    await send('Page.navigate', { url: `${page ?? `http://127.0.0.1:${PORT}/`}${query}${place}` });
    await until('the page', () => js(`return location.search === '${query}' && !!document.querySelector('.react-flow__node, .seq-frame')`));
    await js('await document.fonts.ready');
    await sleep(1200);
  };
  const shoot = async (name) => {
    await mouse('mouseMoved', { x: 5, y: 5 });
    await sleep(500);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
    console.log(`${name}.png`);
  };

  const SHOTS = {
    async editor() {
      await open('');
      await click(node('drone.fc'));
      await shoot('editor');
    },
    async levels() {
      await open('#cloud');
      await click('.level-next');
      await shoot('levels');
    },
    async text() {
      await open('#cloud', { keep: { 'abstractify.panel': 'dsl', 'abstractify.panelHeight': '300' } });
      await shoot('text');
    },
    async sequence() {
      await open('#delivery.abs::delivery');
      await shoot('sequence');
    },
    async reader() {
      const html = join(work, 'drone.html');
      await new Promise((r) => spawn(process.execPath, [cli, 'export', join(work, 'project'), '-o', html], { stdio: 'inherit' }).on('exit', r));
      await open('', { page: pathToFileURL(html).href, width: 1700, height: 900, scale: 1.6, keep: { 'abstractify.sheet': 'dark' } });
      await click(node('drone.fc'));
      await shoot('reader');
    },
    async icons() {
      await open('', { keep: { 'abstractify.panel': 'closed' } });
      for (const name of ['Basic', 'Hierarchy', 'Icons', 'Technologies']) await click('.explorer button', name);
      await shoot('icons');
    },
    async classes() {
      await open('#orders.abs::');
      await shoot('classes');
    },
  };
  const names = process.argv.slice(2);
  for (const [name, take] of Object.entries(SHOTS)) if (!names.length || names.includes(name)) await take();
} finally {
  ws?.close();
  browser.kill();
  server.kill();
  await sleep(800);
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    console.warn(`Left behind: ${work}`);
  }
}
