import { describe, expect, it } from 'vitest';
import { buildProject, type Element } from '@abstractify/core';
import type { Snapshot, WriteResult } from '../src/api';
import { EditorModel, type ModelState } from '../src/model';
import { STYLE_PRESETS, connectionStyleOps, effectiveChange, elementStyleOps, hexOf, inheritedStyle, numberOf, parseTags, presetChange, LINE_TOGGLE_DEFAULTS, shownDash, solidValue, sourceOf, toggleValue } from '../src/properties';

const TEXT = `# the web tier
web = rectangle "Web" { tags: [edge] }
api = rectangle "API"

web -> api "calls"

styles {
  tag edge { stroke: "#d6336c", italic: true }
}
`;

function setup(text = TEXT) {
  const disk = new Map<string, string>([['main.abs', text]]);
  let n = 0;
  const versions = new Map<string, string>([['main.abs', 'v0']]);
  const io = {
    async write(file: string, t: string, base: string | null): Promise<WriteResult> {
      if ((versions.get(file) ?? null) !== base) return { ok: false, conflict: true, text: disk.get(file) ?? null, version: versions.get(file) ?? null };
      disk.set(file, t);
      versions.set(file, `v${++n}`);
      return { ok: true, version: versions.get(file)! };
    },
  };
  const snap: Snapshot = { project: { name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text }] } as unknown as Snapshot['project'], versions: { 'main.abs': 'v0' }, sidecars: {} };
  const states: ModelState[] = [];
  const m = new EditorModel(snap, io, (s) => states.push(s));
  return { m, disk, last: () => states[states.length - 1]! };
}

const settle = async (m: EditorModel) => {
  for (let i = 0; i < 4; i++) {
    await m.flush();
    await new Promise((r) => setTimeout(r, 20));
  }
};

async function ready(text?: string) {
  const t = setup(text);
  await t.m.rebuild('loaded');
  await settle(t.m);
  return t;
}

const elementIn = (state: ModelState, path: string): Element => state.project.diagrams[0]!.elements.find((e) => e.path === path)!;
const infoIn = (state: ModelState, path: string) => state.bundle.elements[`main.abs#${path}`]!;

describe('properties panel helpers', () => {
  it('knows where each style value comes from: kind < tags < inline', () => {
    const inherited = inheritedStyle({ fill: '#fff', stroke: '#000' }, ['edge', 'bold'], { edge: { stroke: '#c00' }, bold: { 'stroke-width': 3 } });
    expect(inherited.style).toEqual({ fill: '#fff', stroke: '#c00', 'stroke-width': 3 });
    const inline = { fill: '#eef' };
    expect(sourceOf('fill', inline, inherited)).toEqual({ from: 'inline' });
    expect(sourceOf('stroke', inline, inherited)).toEqual({ from: 'tag', tag: 'edge' });
    expect(sourceOf('stroke-width', inline, inherited)).toEqual({ from: 'tag', tag: 'bold' });
    expect(sourceOf('opacity', inline, inherited)).toEqual({ from: 'none' });
    expect(inheritedStyle({ fill: '#fff' }, [], {}).source.fill).toEqual({ from: 'kind' });
  });

  it('toggles write the opposite of what shows, or remove the key when that is the inherited look', () => {
    // Labels are bold by default: turning bold off writes false, turning it back on removes it.
    expect(toggleValue('bold', undefined, undefined)).toBe(false);
    expect(toggleValue('bold', false, undefined)).toBeUndefined();
    // Italic from a tag: turning it off must be written, turning it on again removes the override.
    expect(toggleValue('italic', true, true)).toBe(false);
    expect(toggleValue('italic', false, true)).toBeUndefined();
    expect(toggleValue('shadow', undefined, undefined)).toBe(true);
  });

  it('turns a change into one setAttribute per element and key, and skips what would not change', () => {
    expect(elementStyleOps(['a', 'b.c'], { fill: '#eef', bold: undefined })).toEqual([
      { op: 'setAttribute', path: 'a', key: 'style.fill', value: '#eef' },
      { op: 'setAttribute', path: 'a', key: 'style.bold' },
      { op: 'setAttribute', path: 'b.c', key: 'style.fill', value: '#eef' },
      { op: 'setAttribute', path: 'b.c', key: 'style.bold' },
    ]);
    expect(connectionStyleOps(['a->b'], { 'stroke-dash': 4 })).toEqual([{ op: 'setConnectionAttribute', id: 'a->b', key: 'style.stroke-dash', value: 4 }]);
    expect(effectiveChange({ fill: '#eef', stroke: undefined, bold: false }, { fill: '#eef' })).toEqual({ bold: false });
  });

  it('presets set a fill and a line together, "none" clears them', () => {
    expect(presetChange(STYLE_PRESETS[0]!)).toEqual({ fill: '#dae8fc', stroke: '#6c8ebf', 'font-color': undefined });
    expect(presetChange(STYLE_PRESETS.find((p) => p.name === 'dark')!)['font-color']).toBe('#ffffff');
    expect(presetChange('none')).toEqual({ fill: undefined, stroke: undefined, 'font-color': undefined });
  });

  it('reads tags, colours and numbers as typed', () => {
    expect(parseTags(' edge, critical  edge,,')).toEqual(['edge', 'critical']);
    expect(hexOf('#ABC')).toBe('#aabbcc');
    expect(hexOf('#a1b2c3')).toBe('#a1b2c3');
    expect(hexOf('red')).toBeUndefined();
    expect(numberOf('')).toBeUndefined();
    expect(numberOf('abc')).toBeNull();
    expect(numberOf('150', 0, 100)).toBe(100);
    expect(numberOf('40%', 0, 100)).toBe(40);
    expect(numberOf('1.234')).toBe(1.23);
  });
});

describe('properties panel edits (EditorModel)', () => {
  it('a style change is a DSL edit and one undo step, and undo restores the text exactly', async () => {
    const t = await ready();
    t.m.edit('main.abs', elementStyleOps(['api'], { fill: '#dae8fc', stroke: '#6c8ebf' }), { status: 'made it blue of API' });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toMatch(/^api = rectangle "API" \{ style \{ fill: "#dae8fc", stroke: "#6c8ebf" \} \}$/m);
    expect(elementIn(t.last(), 'api').style).toEqual({ fill: '#dae8fc', stroke: '#6c8ebf' });
    expect(infoIn(t.last(), 'api').style).toMatchObject({ fill: '#dae8fc', stroke: '#6c8ebf' });
    expect(t.last().history).toEqual({ undo: 'made it blue of API' });

    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
    t.m.redo();
    await settle(t.m);
    expect(elementIn(t.last(), 'api').style).toEqual({ fill: '#dae8fc', stroke: '#6c8ebf' });
  });

  it('a style change to several selected elements is one step', async () => {
    const t = await ready();
    t.m.edit('main.abs', elementStyleOps(['web', 'api'], { 'font-size': 18, shadow: true }), { status: 'set font size of 2 elements' });
    await settle(t.m);
    for (const p of ['web', 'api']) expect(elementIn(t.last(), p).style).toEqual({ 'font-size': 18, shadow: true });
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
    expect(t.last().history.undo).toBeUndefined();
  });

  it('an inline style wins over the tag style; resetting it removes the key and the empty block', async () => {
    const t = await ready();
    expect(infoIn(t.last(), 'web').style).toMatchObject({ stroke: '#d6336c', italic: true });
    t.m.edit('main.abs', elementStyleOps(['web'], { stroke: '#000000', italic: toggleValue('italic', true, true) }), { status: 'override' });
    await settle(t.m);
    expect(infoIn(t.last(), 'web').style).toMatchObject({ stroke: '#000000', italic: false });
    t.m.edit('main.abs', elementStyleOps(['web'], { stroke: undefined, italic: undefined }), { status: 'reset' });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
    expect(infoIn(t.last(), 'web').style).toMatchObject({ stroke: '#d6336c', italic: true });
  });

  it('label, id, kind, technology, tags, description and metadata are edits too', async () => {
    const t = await ready();
    const steps: [Parameters<EditorModel['edit']>[1], string][] = [
      [[{ op: 'setLabel', path: 'api', label: 'Public API' }], 'renamed'],
      [[{ op: 'setAttribute', path: 'api', key: 'tech', value: 'Go' }], 'tech'],
      [[{ op: 'setAttribute', path: 'api', key: 'tags', value: parseTags('edge, critical') }], 'tags'],
      [[{ op: 'setAttribute', path: 'api', key: 'description', value: 'Line one\nline two' }], 'description'],
      [[{ op: 'setAttribute', path: 'api', key: 'metadata.owner', value: 'team-a' }], 'metadata'],
      [[{ op: 'setKind', path: 'api', kind: 'circle' }], 'kind'],
      [[{ op: 'rename', path: 'api', id: 'gateway' }], 'id'],
    ];
    for (const [ops, status] of steps) expect(t.m.edit('main.abs', ops, { status }).ok).toBe(true);
    await settle(t.m);
    const text = t.disk.get('main.abs')!;
    expect(text).toMatch(/gateway = circle "Public API"/);
    expect(text).toMatch(/tags: \[edge, critical\]/);
    expect(text).toMatch(/web -> gateway "calls"/);
    const el = elementIn(t.last(), 'gateway');
    expect(el).toMatchObject({ tech: 'Go', tags: ['edge', 'critical'], description: 'Line one\nline two', metadata: { owner: 'team-a' } });
    // The tag's style now applies to it.
    expect(infoIn(t.last(), 'gateway').style).toMatchObject({ stroke: '#d6336c' });
    for (let i = 0; i < steps.length; i++) t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
  });

  it('a connection’s label, type and style', async () => {
    const t = await ready();
    const id = 'web->api';
    t.m.edit('main.abs', [{ op: 'setConnectionLabel', id, label: 'HTTPS' }], { status: 'label' });
    t.m.edit('main.abs', [{ op: 'setConnectionAttribute', id, key: 'type', value: 'REST' }], { status: 'type' });
    t.m.edit('main.abs', connectionStyleOps([id], { stroke: '#82b366', 'stroke-dash': 4, 'stroke-width': 2 }), { status: 'style' });
    await settle(t.m);
    const c = t.last().project.diagrams[0]!.connections[0]!;
    expect(c).toMatchObject({ label: 'HTTPS', type: 'REST', style: { stroke: '#82b366', 'stroke-dash': 4, 'stroke-width': 2 } });
    expect(t.last().bundle.connections[`main.abs#${id}`]!.style).toEqual({ stroke: '#82b366', 'stroke-dash': 4, 'stroke-width': 2 });
    t.m.edit('main.abs', connectionStyleOps([id], { stroke: undefined, 'stroke-dash': undefined, 'stroke-width': undefined }), { status: 'reset' });
    await settle(t.m);
    expect(t.disk.get('main.abs')).toMatch(/web -> api "HTTPS" \{ type: "REST" \}/);
    for (let i = 0; i < 4; i++) t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
  });

  it('the diagram title is an edit of the top level', async () => {
    const t = await ready();
    t.m.edit('main.abs', [{ op: 'setAttribute', path: '', key: 'title', value: 'Web tier' }], { status: 'titled' });
    await settle(t.m);
    expect(t.last().project.diagrams[0]!.title).toBe('Web tier');
    t.m.undo();
    await settle(t.m);
    expect(t.disk.get('main.abs')).toBe(TEXT);
  });

  it('a refused value changes nothing and adds no undo step', async () => {
    const t = await ready();
    const r = t.m.edit('main.abs', [{ op: 'rename', path: 'api', id: 'not an id' }], { status: 'bad id' });
    expect(r.ok).toBe(false);
    expect(t.last().history.undo).toBeUndefined();
    expect(t.m.text('main.abs')).toBe(TEXT);
    // An unknown style key would add an error: refused too (the panel only offers known keys).
    const bad = t.m.edit('main.abs', [{ op: 'setAttribute', path: 'api', key: 'style.colour', value: 'red' }], { status: 'bad key' });
    expect(bad.ok).toBe(false);
    expect(buildProject({ name: 't', root: 'main.abs', libraries: [], files: [{ file: 'main.abs', text: t.m.text('main.abs')! }] } as never).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });
});

describe('the line pattern', () => {
  it('shows Dashed for a line its kind dashes, and Solid once that is set', () => {
    expect(shownDash(undefined, true)).toBe(4);
    expect(shownDash(0, true)).toBeUndefined();
    expect(shownDash(undefined)).toBeUndefined();
    expect(shownDash(2, true)).toBe(2);
  });
  it('writes Solid only where something else would dash the line', () => {
    expect(solidValue(undefined)).toBeUndefined();
    expect(solidValue(0)).toBeUndefined();
    expect(solidValue(3)).toBe(0);
    expect(solidValue(undefined, true)).toBe(0);
  });
});

describe('emphasis on a line', () => {
  it('is off until it is set, unlike on a shape, whose name is bold', () => {
    expect(toggleValue('bold', undefined, undefined, LINE_TOGGLE_DEFAULTS)).toBe(true);
    expect(toggleValue('bold', true, undefined, LINE_TOGGLE_DEFAULTS)).toBeUndefined();
    expect(toggleValue('bold', undefined, undefined)).toBe(false);
  });
});
