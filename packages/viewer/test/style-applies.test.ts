import { ReactFlowProvider } from '@xyflow/react';
import { ADVANCED_SHAPES, CORE_SHAPES, lineLook, MESSAGE_KINDS, RELATIONS, STYLE_KEYS } from '../../core/src/index';
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AbsEdge, lineLabelLook, NodeBody, SequenceFill, SequenceFrame, SequenceGroup, clearOf } from '../src/Canvas';
import { styleApplies } from '../src/shapes';

/**
 * Every setting the properties panel offers must change what is drawn, on every
 * shape, container, sequence part and line. Each is drawn with and without the
 * setting, and the two compared: a new shape that ignores one fails here.
 */

const VALUES: Record<string, string | number | boolean> = {
  fill: '#ff00ff', stroke: '#0000ff', 'stroke-width': 7, 'stroke-dash': 3, 'border-radius': 21, opacity: 0.4, shadow: true,
  font: 'serif', 'font-size': 23, 'font-color': '#00aa00', bold: false, italic: true, underline: true,
};
const TEXT = ['font', 'font-size', 'font-color', 'bold', 'italic', 'underline'];
const SHAPES = [...new Set([...Object.values(CORE_SHAPES), ...Object.values(ADVANCED_SHAPES), ...Object.keys(CORE_SHAPES), ...Object.keys(ADVANCED_SHAPES)].map(String))].filter((s) => /^[a-z][a-z0-9-]*$/.test(s));

/** What is seen of some markup: colour variables put in where they are used (one that nothing uses is not seen), hidden text left out. */
function seen(node: ReactNode): string {
  let html = renderToStaticMarkup(h(ReactFlowProvider, null, node)).replace(/<div[^>]*\shidden=""[^>]*>.*?<\/div><\/div>/g, '');
  for (const [, name, value] of [...html.matchAll(/(--[\w-]+):([^;"]+)/g)]) html = html.replaceAll(`${name}:${value}`, '').replaceAll(`var(${name})`, value!);
  return html;
}

type Style = Record<string, unknown>;
const part = (shape: string, style: Style, node: Style = {}, info: Style = {}) =>
  seen(
    h(NodeBody as never, {
      id: 'n',
      data: {
        node: { id: 'n', element: 'n', role: 'element', label: 'Name', drillable: false, x: 0, y: 0, width: 140, height: 90, ports: [], ...node },
        info: { path: 'n', label: 'Name', shape, style, children: [], ports: [], ...(shape === 'icon' ? { icon: 'database' } : {}), ...info },
        state: 'normal',
        interactive: false,
      },
    }),
  );

/** The keys that change nothing. */
const ignored = (keys: readonly string[], draw: (style: Style) => string) => keys.filter((k) => draw({ [k]: VALUES[k] }) === draw({}));

describe('every style setting is drawn', () => {
  it('covers every style key but the line ends', () => {
    expect([...Object.keys(VALUES), 'source-arrowhead', 'target-arrowhead'].sort()).toEqual([...STYLE_KEYS].sort());
  });

  it('knows the shapes', () => expect(SHAPES.length).toBeGreaterThan(45));

  for (const shape of SHAPES) {
    it(`on a ${shape}: what is offered works, what does not is not offered`, () => {
      const dead = ignored(Object.keys(VALUES), (style) => part(shape, style));
      expect(dead).toEqual(Object.keys(VALUES).filter((k) => !styleApplies(shape, k)));
    });
    it(`on a ${shape} in a sequence`, () => {
      const keys = Object.keys(VALUES).filter((k) => TEXT.includes(k) || styleApplies(shape, k));
      expect(ignored(keys, (style) => part(shape, style, { lifeline: { head: 40 }, height: 280 }))).toEqual([]);
    });
  }

  for (const role of ['frame', 'block']) it(`on ${role === 'frame' ? 'an open' : 'a closed'} container`, () => expect(ignored(Object.keys(VALUES), (style) => part('rectangle', style, { role }))).toEqual([]));

  it('on a sequence frame', () => {
    const frame = { element: 'f', kind: 'alt', x: 0, y: 0, width: 200, height: 100, tab: { width: 40, height: 22 }, parts: [{ y: 0, guard: 'yes' }, { y: 50, guard: 'no' }] };
    const draw = (style: Style) => seen(h('svg', null, h(SequenceFill, { frame, info: { style } as never }), h(SequenceFrame, { frame, info: { style } as never })));
    expect(ignored(Object.keys(VALUES), draw)).toEqual([]);
  });

  it('on a group of participants', () => {
    const group = { element: 'g', label: 'Group', x: 0, y: 0, width: 200, height: 100 };
    expect(ignored(Object.keys(VALUES), (style) => seen(h('svg', null, h(SequenceGroup, { group, info: { style } as never }))))).toEqual([]);
  });

  it('on every kind of line', () => {
    const kinds = [undefined, ...RELATIONS].map((relation) => ({ relation, message: undefined as never })).concat(MESSAGE_KINDS.map((message) => ({ relation: undefined, message: message as never })));
    for (const { relation, message } of kinds) {
      const draw = (style: Style) =>
        seen(h(AbsEdge as never, { id: 'e', data: { points: [{ x: 0, y: 0 }, { x: 90, y: 0 }], state: 'normal', info: { style, look: lineLook('forward', relation, style as never, message) } } }));
      expect(ignored(['stroke', 'stroke-width', 'stroke-dash'], draw), `${relation ?? message}`).toEqual([]);
      // A dash of 0 is a solid line, also where the kind is dashed.
      expect(draw({ 'stroke-dash': 0 })).not.toMatch(/dasharray/);
    }
  });
});

describe('what a setting reaches', () => {
  it("a line's label takes every text setting, and its line's colour by default", () => {
    const look = (style: Style, lit = false) => JSON.stringify(lineLabelLook(style, lit));
    expect(ignored(TEXT, (style) => look(style))).toEqual([]);
    expect(lineLabelLook({ stroke: '#cc0000' }).color).toBe('#cc0000');
    expect(lineLabelLook({ stroke: '#cc0000', 'font-color': '#0000ff' }).color).toBe('#0000ff');
    expect(lineLabelLook({ stroke: '#cc0000', 'font-color': '#0000ff' }, true).color).toBeUndefined(); // lit: the accent colour
  });

  it('an icon shows on every shape that is not one, on containers and in sequences', () => {
    const icon = { icon: 'database' };
    for (const shape of SHAPES.filter((s) => s !== 'icon')) {
      expect(part(shape, {}, {}, icon), shape).not.toBe(part(shape, {}));
      const lifeline = { lifeline: { head: 40 }, height: 280 };
      expect(part(shape, {}, lifeline, icon), `${shape} in a sequence`).not.toBe(part(shape, {}, lifeline));
    }
    for (const role of ['frame', 'block']) expect(part('rectangle', {}, { role }, icon), role).not.toBe(part('rectangle', {}, { role }));
  });

  it('an open container shows a picked colour as it is, and its own only faintly', () => {
    const style = { fill: '#ff00ff', stroke: '#0000ff' };
    expect(part('rectangle', style, { role: 'frame' })).toMatch(/fill="#ff00ff" stroke="#0000ff"/);
    expect(part('rectangle', style, { role: 'frame' }, { autoColor: true })).toMatch(/fill="color-mix\(in srgb, #0000ff 5%, transparent\)"/);
  });

  it('a shape has the colour of its kind, until any colour is picked (ADR-0042)', () => {
    expect(part('diamond', {})).toContain('fill="var(--tone-choice)" stroke="var(--tone-choice-line)"');
    expect(part('cylinder', {})).toContain('var(--tone-store)');
    expect(part('rectangle', {}, { lifeline: { head: 40 }, height: 280 })).toContain('var(--tone-step)');
    for (const style of [{ fill: '#ff00ff' }, { stroke: '#0000ff' }]) expect(part('diamond', style)).not.toContain('--tone-');
    // Notes, text and symbols stay plain, and other settings change no colour.
    for (const shape of ['note', 'text', 'or', 'final', 'arrow-right']) expect(part(shape, {}), shape).not.toContain('--tone-');
    expect(part('diamond', { 'stroke-width': 7 })).toContain('var(--tone-choice)');
  });

  it('a closed container has its own colour, calmed, and a picked one as it is', () => {
    const style = { fill: '#ff00ff', stroke: '#0000ff' };
    expect(part('rectangle', style, { role: 'block' }, { autoColor: true })).not.toContain('fill="#ff00ff"');
    expect(part('rectangle', style, { role: 'block' })).toContain('fill="#ff00ff" stroke="#0000ff"');
  });

  it('a class box: font, size and colour are those of its rows too', () => {
    const member = { text: '-a: int', visibility: '-', name: 'a', type: 'int' };
    const classBox = { fields: [member], methods: [], head: 30, fieldsTop: 35, methodsTop: 63, row: 18, divider: 58 };
    const rows = (style: Style, row = 18) => part('class', style, {}, { classBox: { ...classBox, row } }).match(/<div class="class-rows".*?int<\/span>/)![0];
    expect(rows({ 'font-color': '#00aa00' })).toContain('color:#00aa00');
    expect(rows({ font: 'serif' })).toContain('Georgia');
    expect(rows({}, 30)).toContain('font-size:20px');
    // On a row, italic means abstract and underlined means static.
    expect(rows({ italic: true, underline: true })).toBe(rows({}));
  });

  it('a class box has the colour of what it is, until a colour is picked', () => {
    const classBox = { fields: [], methods: [], head: 30, fieldsTop: 35, methodsTop: 47, row: 18, divider: 42 };
    const box = (style: Style, stereotype?: string) => part('class', style, {}, { classBox: { ...classBox, stereotype } });
    expect(box({})).toContain('stroke="var(--class-class)"');
    expect(box({}, 'exception')).toContain('stroke="var(--class-error)"');
    expect(box({ stroke: '#0000ff' }, 'exception')).not.toContain('--class-error');
    const filled = box({ fill: '#ff00ff' }, 'exception');
    expect(filled).toContain('fill="#ff00ff"');
    expect(filled).not.toMatch(/class-band|--class-error/);
  });
});

it('a lifeline leaves the notes that stand on it to the pointer', () => {
  expect(clearOf(0, 100, [])).toEqual([[0, 100]]);
  expect(clearOf(0, 100, [{ y: 60, height: 20 }, { y: 10, height: 20 }])).toEqual([[0, 10], [30, 60], [80, 100]]);
  expect(clearOf(0, 100, [{ y: 0, height: 50 }, { y: 40, height: 80 }])).toEqual([]);
});
