import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { appBrowser } from '../src/app-window.js';
import { exportHtml } from '../src/commands.js';
import { HiddenBrowser, openTab } from '../src/pictures.js';

/** Expanding in place in the exported page (ADR-0011), with real clicks in a real browser. */
const SHOP = `shop = container "Shop" {
  collapsed: true
  intake = rectangle "Intake"
  stock = rectangle "Stock"
  intake -> stock
}
pay = container "Payments" {
  collapsed: true
  gate = rectangle "Gateway"
  ledger = cylinder "Ledger"
  gate -> ledger
}
mail = rectangle "E-mail"
bank = rectangle "Bank"
shop.intake -> pay.gate "charge"
shop.stock -> mail "shipped"
pay.gate -> bank
`;

const EDGE = `a = rectangle "A"
box = container "Box" {
  collapsed: true
  part = rectangle "Part"
}
a -> box
`;

it.skipIf(!appBrowser())('the details do not come between the two clicks that enter a container', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'abs-details-'));
  let browser: HiddenBrowser | undefined;
  try {
    writeFileSync(join(dir, 'abstractify.yml'), 'name: t\nroot: main.abs\n');
    writeFileSync(join(dir, 'main.abs'), EDGE);
    const html = join(dir, 'page.html');
    await exportHtml(dir, { output: html }, { out: () => undefined, err: () => undefined });
    browser = new HiddenBrowser(appBrowser()!, join(dir, 'profile'));
    const page = await openTab(browser, pathToFileURL(html).href);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 700, deviceScaleFactor: 1, mobile: false });
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const box = () =>
      page.js(`(() => { const r = document.querySelector('.react-flow__node[data-id="box"]')?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2, right: r.right }; })()`) as Promise<{ x: number; y: number; right: number } | undefined>;
    const details = () => page.js(`document.querySelector('.details')?.getBoundingClientRect().x`) as Promise<number | undefined>;
    const press = async (p: { x: number; y: number }, clickCount: number) => {
      for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount });
    };
    for (const end = Date.now() + 20000; !(await box()) && Date.now() < end; ) await wait(20);
    await wait(700);
    // Pan until it is where the details will be, against the right edge.
    const by = 740 - (await box())!.x;
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 100, y: 200, button: 'left', clickCount: 1 });
    for (const x of [110, 100 + by]) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 200, button: 'left', buttons: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 100 + by, y: 200, button: 'left', clickCount: 1 });
    await wait(100);
    const at = (await box())!;
    expect(at.x).toBeGreaterThan(900 - 340);

    // One click: they come after a moment, and the container slides out from under them.
    await press(at, 1);
    expect(await details()).toBeUndefined();
    await wait(1100);
    expect(await details()).toBe(900 - 340);
    expect((await box())!.right).toBeLessThan(900 - 340);
    // A click beside the shapes puts them away.
    await press({ x: 100, y: 200 }, 1);
    await wait(100);
    expect(await details()).toBeUndefined();

    // A double-click enters it.
    const now = (await box())!;
    await press(now, 1);
    await wait(150);
    await press(now, 2);
    await wait(300);
    expect(await page.js('location.hash')).toContain('box');
    await wait(500);
    expect(await details()).toBeUndefined();
  } finally {
    await browser?.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});

it.skipIf(!appBrowser())('a line across the corner of an expanded container does not take the clicks of its button', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'abs-expand-'));
  let browser: HiddenBrowser | undefined;
  try {
    writeFileSync(join(dir, 'abstractify.yml'), 'name: t\nroot: main.abs\n');
    writeFileSync(join(dir, 'main.abs'), SHOP);
    const html = join(dir, 'page.html');
    await exportHtml(dir, { output: html }, { out: () => undefined, err: () => undefined });
    browser = new HiddenBrowser(appBrowser()!, join(dir, 'profile'));
    const page = await openTab(browser, pathToFileURL(html).href);
    /** The button of Payments once it says `title`: its middle, and what is there from the top down. */
    const button = (title: string) =>
      page.js(`(async () => {
        const find = () => document.querySelector('.above-lines[data-node="pay"] .fold-btn[title="${title}"]');
        for (const end = Date.now() + 20000; !find() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20));
        await new Promise((r) => setTimeout(r, 700)); // until everything has glided to its place
        const b = find();
        if (!b) return undefined;
        const r = b.getBoundingClientRect();
        const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
        const at = document.elementsFromPoint(x, y);
        return { x, y, free: b.contains(at[0]), line: at.some((e) => e.closest('.react-flow__edge')) };
      })()`) as Promise<{ x: number; y: number; free: boolean; line: boolean } | undefined>;
    const click = async (p: { x: number; y: number }) => {
      for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
    };
    await click((await button('Expand here'))!);
    const collapse = await button('Collapse');
    expect(collapse).toMatchObject({ line: true, free: true });
    // Nor of the one that opens its level, wherever on it.
    expect(
      await page.js(`(() => {
        const b = document.querySelector('.above-lines[data-node="pay"] .icon-btn');
        const r = b.getBoundingClientRect();
        return [0.1, 0.3, 0.5, 0.7, 0.9].every((x) => [0.1, 0.5, 0.9].every((y) => b.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height * y))));
      })()`),
    ).toBe(true);
    await click(collapse!);
    expect(await button('Expand here')).toBeDefined();
  } finally {
    await browser?.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
