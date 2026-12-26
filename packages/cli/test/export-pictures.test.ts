import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { appBrowser } from '../src/app-window.js';
import type { Output } from '../src/commands.js';
import { exportFormat, exportProject, pictureName } from '../src/export.js';

const showcase = fileURLToPath(new URL('../../../docs/showcase/', import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), 'abs-'));
const quiet: Output = { out: () => {}, err: () => {} };

describe('the format of an export', () => {
  it('is what the file ends in, else HTML', () => {
    expect(exportFormat({})).toBe('html');
    expect(exportFormat({ output: 'a/page.PNG' })).toBe('png');
    expect(exportFormat({ output: 'pictures' })).toBe('html');
    expect(exportFormat({ output: 'pictures', format: 'svg' })).toBe('svg');
  });

  it('is refused when it is unknown or not what the file says', () => {
    expect(() => exportFormat({ format: 'gif' })).toThrow('unknown format `gif`: use html, png, svg, pdf');
    expect(() => exportFormat({ format: 'png', output: 'a.svg' })).toThrow('`a.svg` does not end in .png');
  });
});

it('names a picture after its page and level', () => {
  expect(pictureName({ file: 'orders.abs', view: '' }, 'png')).toBe('orders.png');
  expect(pictureName({ file: 'flows/orders.abs', view: 'cloud.api' }, 'pdf')).toBe('flows/orders.cloud.api.pdf');
});

describe('what cannot be drawn is said before a browser is started', () => {
  const run = (opts: object) => exportProject(showcase, opts, quiet, () => undefined);
  it('names the pages and the levels there are', async () => {
    await expect(run({ format: 'png', page: 'nope' })).rejects.toThrow('no page `nope`. The pages are: system, delivery, modules, orders');
    await expect(run({ format: 'png', level: 'clowd' })).rejects.toThrow('no level `clowd` in system.abs. Its levels are: cloud, cloud.planner');
  });
  it('keeps the options of HTML and of pictures apart', async () => {
    await expect(run({ page: 'system' })).rejects.toThrow('--page and --level are for pictures');
    await expect(run({ format: 'png', includeProject: true })).rejects.toThrow('--include-project is for HTML');
  });
  it('asks for a browser when there is none', async () => {
    await expect(run({ format: 'png' })).rejects.toThrow('install Edge, Chrome or Brave');
  });
});

// With the browser of this computer and the built viewer, as a user has them.
describe.skipIf(!appBrowser())('pictures drawn by the browser', () => {
  it('writes every level of a page, and nothing in the project', { timeout: 60_000 }, async () => {
    const project = temp();
    cpSync(showcase, project, { recursive: true });
    const before = readdirSync(project).map((f) => [f, readFileSync(join(project, f), 'utf8')]);
    const out = temp();
    expect(await exportProject(project, { format: 'svg', page: 'system', output: out }, quiet)).toBe(0);
    expect(readdirSync(out).sort()).toEqual(['system.cloud.planner.svg', 'system.cloud.svg', 'system.drone.power.svg', 'system.drone.svg', 'system.link.svg', 'system.svg']);
    expect(readFileSync(join(out, 'system.cloud.svg'), 'utf8')).toMatch(/^<svg[^]*Orders API/);
    expect(readdirSync(project).map((f) => [f, readFileSync(join(project, f), 'utf8')])).toEqual(before);
  });

  it('writes one picture to a file: a page without lines, a level, a PDF', { timeout: 60_000 }, async () => {
    const out = temp();
    const [png, pdf] = [join(out, 'modules.png'), join(out, 'new/orders.pdf')];
    await Promise.all([exportProject(showcase, { page: 'modules.abs', output: png }, quiet), exportProject(showcase, { page: 'orders', output: pdf }, quiet)]);
    expect(readFileSync(png).subarray(1, 4).toString()).toBe('PNG');
    expect(readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-');
    expect(existsSync(join(out, 'modules.RadioLink.png'))).toBe(false);
  });
});
