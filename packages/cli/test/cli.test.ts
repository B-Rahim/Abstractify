import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBundle } from '@abstractify/layout';
import { loadProject } from '@abstractify/core/node';
import { ICON_NAMES } from '../../core/src/icon-names.js';
import { CONNECTION_KEYS, CORE_SHAPES, ELEMENT_KEYS, STYLE_KEYS } from '../../core/src/kinds.js';
import { ICONS } from '../../viewer/src/icons.data.js';
import { guideText } from '../src/assets.js';
import { check, fmt, renderHtml, type Output } from '../src/commands.js';

const corpus = (name: string) => new URL(`../../../corpus/${name}/`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function capture(): Output & { lines: string[] } {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(l) };
}

function tempProject(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'abs-'));
  for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
  return dir;
}

describe('check', () => {
  it('passes on the corpus', () => {
    const io = capture();
    expect(check(corpus('camera-pipeline'), io)).toBe(0);
    expect(io.lines.at(-1)).toMatch(/^ok: 2 diagrams, \d+ elements, \d+ connections$/);
  });

  it('fails with agent-oriented errors', () => {
    const dir = tempProject({ 'abstractify.yml': 'root: main.abs\nlibraries: [hardware]\n', 'main.abs': 'mcu = mcu\nled = actuatr\nmcu -> ledd\n', 'libraries.abs': 'library hardware "Hardware" {\n  kind mcu "Microcontroller"\n  kind actuator "Actuator"\n}\n' });
    const io = capture();
    expect(check(dir, io)).toBe(1);
    const lines = io.lines.flatMap((l) => l.split('\n'));
    expect(lines[0]).toBe('main.abs:2:7: error[unknown-kind]: unknown kind `actuatr`. Did you mean `actuator`?');
    expect(lines[1]).toMatch(/^  help: Kinds are core shapes/);
    expect(lines[2]).toBe('main.abs:3:1: error[unknown-reference]: `ledd` is not declared. Did you mean `led`?');
    expect(lines[3]).toMatch(/^  help: Declare it first/);
    expect(lines[4]).toBe('2 errors (1 diagram, 2 elements, 0 connections)');
  });
});

describe('fmt', () => {
  it('reports nothing to do on the canonical corpus', () => {
    const dir = mkdtempSync(join(tmpdir(), 'abs-'));
    cpSync(corpus('irrigation'), dir, { recursive: true });
    const io = capture();
    expect(fmt(dir, { check: true }, io)).toBe(0);
    expect(io.lines).toEqual(['all files are formatted']);
  });

  it('lists and rewrites unformatted files', () => {
    const dir = tempProject({ 'abstractify.yml': 'root: main.abs\n', 'main.abs': 'a=circle\nb   = circle\na->b\n' });
    const io = capture();
    expect(fmt(dir, { check: true }, io)).toBe(1);
    expect(io.lines).toEqual(['would reformat main.abs']);
    expect(fmt(dir, {}, capture())).toBe(0);
    expect(readFileSync(join(dir, 'main.abs'), 'utf8')).toBe('a = circle\nb = circle\n\na -> b\n');
  });
});

describe('export', () => {
  it('embeds the bundle so it cannot break out of its script tag', async () => {
    const project = loadProject(corpus('irrigation'));
    const { bundle } = await buildBundle(project);
    bundle.project = 'evil </script><script>alert(1)</script>';
    const html = renderHtml('<title>x</title><script id="abstractify-data" type="application/json">__ABSTRACTIFY_DATA__</script></body>', bundle);
    const json = html.match(/application\/json">([\s\S]*?)<\/script>/)![1]!;
    expect(json).not.toContain('</script>');
    expect(JSON.parse(json).project).toBe(bundle.project);
    expect(html).toContain('<title>Smart irrigation system</title>');
  });
});

describe('guide', () => {
  it('is available to agents', () => {
    expect(guideText()).toMatch(/^# /);
  });

  it('names the command every installation has: on Windows `abstractify` is the icon', () => {
    expect(guideText()).not.toMatch(/abstractify (check|fmt|view|export|guide|edit|serve)\b/);
  });

  // An agent has nothing but the guide: what is not in it does not exist for it.
  it('names every kind, key, icon and error', () => {
    const words = new Set(guideText().match(/[a-z0-9]+(?:-[a-z0-9]+)*/gi));
    const build = readFileSync(new URL('../../core/src/build.ts', import.meta.url), 'utf8');
    const codes = [...build.matchAll(/this\.(?:error|warn)\([^\n]*?, '([a-z]+(?:-[a-z]+)+)'/g)].map((m) => m[1]!);
    expect(codes.length).toBeGreaterThan(20);
    const all = [...Object.keys(CORE_SHAPES), ...ELEMENT_KEYS, ...CONNECTION_KEYS, ...STYLE_KEYS, ...Object.keys(ICONS), ...codes];
    expect(all.filter((w) => !words.has(w))).toEqual([]);
  });

  it('and the checker know the icons the viewer draws', () => {
    expect([...ICON_NAMES].sort()).toEqual(Object.keys(ICONS).sort());
  });

  it('says how to enable a library, as it works', () => {
    const library = /```\r?\n(library lab[\s\S]*?)```/.exec(guideText())![1]!;
    const dir = mkdtempSync(join(tmpdir(), 'abs-guide-'));
    writeFileSync(join(dir, 'main.abs'), `${library}\np1 = probe "Probe 1"\n`);
    expect(loadProject(dir).diagnostics.map((d) => d.code)).toEqual(['unknown-kind']);
    writeFileSync(join(dir, 'abstractify.yml'), `root: main.abs\n${/^libraries: \[lab\]/m.exec(guideText())![0]}\n`);
    expect(loadProject(dir).diagnostics).toEqual([]);
  });

  it('has a code base example that passes the check', () => {
    const example = /## Document a code base[\s\S]*?```\r?\n([\s\S]*?)```/.exec(guideText())![1]!;
    const dir = mkdtempSync(join(tmpdir(), 'abs-guide-'));
    writeFileSync(join(dir, 'main.abs'), example);
    const project = loadProject(dir);
    expect(project.diagnostics).toEqual([]);
    expect(project.diagrams[0]!.elements.map((e) => e.id)).toContain('shop');
  });
});
