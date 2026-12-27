import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

export type PictureFormat = 'png' | 'svg' | 'pdf';
/** A page's level: the view of a block, or the page itself (`''`). */
export interface Level {
  file: string;
  view: string;
}

/** How long one answer of the browser may take; a large level needs some seconds. */
const ANSWER_MS = 120_000;

/** Runs a browser nobody sees and speaks its DevTools protocol over pipes, so no port is opened. */
export class HiddenBrowser {
  private readonly child;
  private readonly waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private n = 0;
  private stopped: Error | undefined;
  private readonly ended: Promise<void>;

  constructor(program: string, profile: string) {
    this.child = spawn(program, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', 'about:blank'], {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let said = '';
    this.child.stderr!.on('data', (d: Buffer) => (said = (said + d.toString()).slice(-2000)));
    const stop = (why: string) => {
      this.stopped ??= new Error(why);
      for (const w of this.waiting.values()) w.no(this.stopped);
      this.waiting.clear();
    };
    this.ended = new Promise((done) => {
      this.child.on('error', (e) => (stop(`could not start ${program}: ${e.message}`), done()));
      this.child.on('exit', (code) => (stop(`the browser stopped (code ${code})${said.trim() ? `: ${said.trim()}` : ''}`), done()));
    });
    this.to.on('error', () => undefined); // It ended: `exit` says so.
    let parts: Buffer[] = [];
    (this.child.stdio[4] as Readable).on('data', (d: Buffer) => {
      for (let end = d.indexOf(0); end >= 0; end = d.indexOf(0)) {
        parts.push(d.subarray(0, end));
        this.hear(Buffer.concat(parts).toString('utf8'));
        parts = [];
        d = d.subarray(end + 1);
      }
      if (d.length) parts.push(d);
    });
  }

  private get to(): Writable {
    return this.child.stdio[3] as Writable;
  }

  private hear(text: string): void {
    const m = JSON.parse(text) as { id?: number; result?: unknown; error?: { message: string } };
    const w = m.id === undefined ? undefined : this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id!);
    if (m.error) w.no(new Error(`the browser: ${m.error.message}`));
    else w.ok(m.result);
  }

  async send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    if (this.stopped) throw this.stopped;
    const id = ++this.n;
    let late: NodeJS.Timeout | undefined;
    try {
      return await new Promise((ok, no) => {
        this.waiting.set(id, { ok, no });
        late = setTimeout(() => (this.waiting.delete(id), no(new Error(`the browser did not answer (${method})`))), ANSWER_MS);
        this.to.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
      });
    } finally {
      clearTimeout(late);
    }
  }

  async close(): Promise<void> {
    if (!this.stopped) void this.send('Browser.close').catch(() => undefined);
    const kill = setTimeout(() => this.child.kill(), 5000);
    await this.ended;
    clearTimeout(kill);
  }
}

/** A tab, and JavaScript run in it. */
export async function openTab(browser: HiddenBrowser, url?: string) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method: string, params: object = {}) => browser.send(method, params, sessionId);
  const js = async (expression: string): Promise<any> => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  // Opened once the tab is ours: it answers when the new page is there, so nothing runs in the one before.
  if (url) await send('Page.navigate', { url });
  return { send, js };
}

/** The bytes of a data URL. */
function bytes(url: string): Buffer {
  const comma = url.indexOf(',');
  return url.slice(0, comma).endsWith(';base64') ? Buffer.from(url.slice(comma + 1), 'base64') : Buffer.from(decodeURIComponent(url.slice(comma + 1)));
}

/** Paper is at most 200 inches: a larger drawing is made smaller, which takes nothing from its shapes and text. */
const PAPER_PX = 200 * 96;

/**
 * Draws the levels `pick` chooses of the viewer page `html`, and hands over
 * each picture as it is ready. The page draws them as the editor's Export does.
 */
export async function drawPictures(program: string, html: string, format: PictureFormat, pick: (all: Level[]) => Level[], each: (level: Level, data: Buffer) => void): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'abstractify-pictures-'));
  let browser: HiddenBrowser | undefined;
  try {
    const file = join(dir, 'page.html');
    writeFileSync(file, html);
    browser = new HiddenBrowser(program, join(dir, 'profile'));
    // The page comes last, so it is in front: a browser stops drawing a tab behind another.
    const paper = format === 'pdf' ? await openTab(browser) : undefined;
    const page = await openTab(browser, `${pathToFileURL(file).href}?pictures`);
    const all = (await page.js(`(async () => {
      for (const end = Date.now() + 60000; !window.abstractifyPictures; await new Promise((r) => setTimeout(r, 20))) {
        const failed = document.querySelector('.fatal');
        if (failed || Date.now() > end) throw new Error(failed ? failed.textContent : 'the page did not load');
      }
      return window.abstractifyPictures.levels;
    })()`)) as Level[];
    for (const level of pick(all)) {
      const url = (await page.js(`window.abstractifyPictures.draw(${JSON.stringify(level)}, ${JSON.stringify(format === 'png' ? 'png' : 'svg')})`)) as string;
      each(level, paper ? await pdf(paper, bytes(url).toString('utf8')) : bytes(url));
    }
  } finally {
    await browser?.close();
    // The browser's helpers let go of its files a moment after it ends.
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}

/** One sheet as large as the drawing; shapes and text stay shapes and text. */
async function pdf(tab: Awaited<ReturnType<typeof openTab>>, svg: string): Promise<Buffer> {
  const { width, height } = (await tab.js(`(() => {
    document.body.innerHTML = ${JSON.stringify(svg)};
    document.body.style.margin = '0';
    const svg = document.querySelector('svg');
    const [w, h] = [svg.width.baseVal.value, svg.height.baseVal.value];
    const k = Math.min(1, ${PAPER_PX} / Math.max(w, h));
    svg.setAttribute('width', w * k);
    svg.setAttribute('height', h * k);
    svg.style.display = 'block';
    return { width: w * k, height: h * k };
  })()`)) as { width: number; height: number };
  const r = await tab.send('Page.printToPDF', { printBackground: true, paperWidth: width / 96, paperHeight: height / 96, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, pageRanges: '1' });
  return Buffer.from(r.data as string, 'base64');
}
