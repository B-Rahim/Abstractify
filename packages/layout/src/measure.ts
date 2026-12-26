import { classBox, CLASS_SHAPES, isImagePath, ENTITY_SHAPES, parseColumn, parseMember, type ClassBox, type Connection, type Element, type Member } from '@abstractify/core';

/**
 * Text measurement without a DOM. The renderer uses the same font stack and
 * sizes (13px labels, 11px secondary text), so an average glyph width is close
 * enough to size boxes; the renderer centers text inside them.
 */
const CHAR = 7.1;
const SMALL_CHAR = 6.1;

/** Of a text of more lines: its widest. */
export function textWidth(text: string, small = false): number {
  if (text.includes('\n')) return Math.max(...text.split('\n').map((l) => textWidth(l, small)));
  let w = 0;
  for (const ch of text) w += /[A-Z0-9MW@#%&]/.test(ch) ? (small ? 6.8 : 8.2) : ch === ' ' || /[il.,:;'|!]/.test(ch) ? (small ? 3.4 : 3.8) : small ? SMALL_CHAR : CHAR;
  return Math.ceil(w);
}

/**
 * Width of an outside part's name as drawn (semibold, 12px), by the letters'
 * real widths: its box has no other room, and a name too wide is cut off.
 */
export function stubTextWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += /[mwMW@%]/.test(ch) ? 11 : /[A-Z0-9#&]/.test(ch) ? 8.2 : ch === ' ' || /[iljtfr.,:;'|!()]/.test(ch) ? 4.4 : 7;
  return Math.ceil(w) + 2;
}

/** Height of a label line as drawn: 13px at 1.2. */
const LINE = 16;
/** The lines written in a label (`\n`), before any wrapping. */
export const lineCount = (text: string): number => text.split('\n').length;

/** How many lines a label takes in this width: broken between words, inside a word too long for a line, and where the text itself does. */
export function wrappedLines(text: string, width: number): number {
  if (text.includes('\n')) return text.split('\n').reduce((n, l) => n + wrappedLines(l, width), 0);
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = textWidth(word);
    if (used && used + 4 + w <= width) {
      used += 4 + w;
      continue;
    }
    if (used) lines++;
    const over = Math.max(0, Math.ceil(w / width) - 1);
    lines += over;
    used = w - over * width;
  }
  return lines;
}

/** An element's box. One too wide for its shape grows down instead, so its label stays inside. */
export function elementSize(el: Element): { width: number; height: number } {
  const size = shapeSize(el);
  const pad = WRAPS[el.shape];
  if (pad === undefined) {
    // A class box measures its own head; a rhombus has only its middle for text.
    const more = (lineCount(el.label) - 1) * LINE;
    return !more || CLASS_SHAPES.has(el.shape) ? size : { width: size.width, height: size.height + (el.shape === 'diamond' ? more * 2 : more) };
  }
  // Every shape has room for two label lines already.
  const extra = Math.max(0, wrappedLines(el.label, size.width - pad) - 2) * LINE;
  if (!extra) return size;
  // These keep their proportions: the label has only the middle of them.
  if (SYMBOLS.has(el.shape)) {
    let d = size.width;
    while (d < 600 && wrappedLines(el.label, d * 0.7) * LINE > d * 0.7) d += 10;
    return { width: d, height: d };
  }
  // A block arrow's shaft is half its height, and a cloud's label keeps clear of its bumps.
  return { width: size.width, height: size.height + (HALF.has(el.shape) ? extra * 2 : extra) };
}

const SYMBOLS = new Set(['or', 'sum', 'tape', 'cross', 'collate', 'switch', 'sort']);
const HALF = new Set(['cloud', 'arrow-left', 'arrow-right', 'double-arrow']);
/** Shapes of limited width, and how much of it their label can't use. The others widen with their label, or show it outside. */
const WRAPS: Record<string, number | undefined> = {
  rectangle: 22, rounded: 22, text: 22, package: 22, document: 22, cylinder: 22, note: 26, callout: 26, queue: 40, hexagon: 46, parallelogram: 46, step: 46, 'stored-data': 46, cloud: 70, component: 62, box3d: 40,
  'manual-input': 22, 'off-page': 22, display: 42, delay: 42, corner: 30, tee: 30, 'loop-limit': 30, 'arrow-left': 50, 'arrow-right': 50, 'double-arrow': 50, 'arrow-up': 40, 'arrow-down': 40, 'double-arrow-v': 40,
  or: 42, sum: 42, tape: 42, cross: 42, collate: 42, switch: 42, sort: 42,
};

/** Height of the technology under an Icon's name. */
const SUB_LINE = 14;

function shapeSize(el: Element): { width: number; height: number } {
  const label = textWidth(el.label);
  const sub = Math.max(el.tech ? textWidth(el.tech, true) : 0, textWidth(el.kindLabel, true) * 0.9);
  const content = Math.max(label, sub);
  const lines = el.tech ? 3 : 2;
  const underName = Math.max(label, el.tech ? textWidth(el.tech, true) : 0);
  switch (el.shape) {
    case 'circle':
    case 'oval': {
      const d = Math.max(72, content * 0.8 + 28);
      return { width: Math.round(el.shape === 'oval' ? d * 1.4 : d), height: Math.round(Math.max(64, d * 0.7)) };
    }
    case 'diamond':
      return { width: Math.max(120, content * 1.5 + 30), height: 84 };
    case 'cylinder':
      return { width: clamp(content + 36, 120, 280), height: 40 + lines * 15 };
    // Its round end takes room on the right.
    case 'queue':
      return { width: clamp(content + 54, 120, 280), height: 24 + lines * 15 };
    case 'hexagon':
    case 'parallelogram':
      return { width: clamp(content + 56, 130, 300), height: 26 + lines * 15 };
    case 'cloud':
      return { width: clamp(content + 60, 140, 300), height: 40 + lines * 15 };
    // Symbols (draw.io's Advanced palette): about square, the label inside or across them.
    case 'or':
    case 'sum':
    case 'tape':
    case 'cross':
    case 'collate':
    case 'switch':
    case 'sort': {
      const d = clamp(content * 0.7 + 30, 72, 140);
      return { width: d, height: d };
    }
    case 'arrow-left':
    case 'arrow-right':
    case 'double-arrow':
      return { width: clamp(content + 70, 140, 300), height: 70 };
    // UML and sequence notation.
    case 'class':
    case 'interface':
    case 'entity':
    case 'link-table': {
      // Sized to its rows (ADR-0026); an empty class is a name over two thin parts, as in PlantUML.
      const box = classLayout(el);
      return { width: clamp(Math.max((label * (fontSizeOf(el) ?? 13)) / 13 + 48, box.contentWidth), 140, 560), height: box.height };
    }
    case 'actor':
      // The name is under the figure, on one line.
      return { width: Math.max(label + 8, 60), height: 92 };
    case 'actor-lifeline':
      return { width: clamp(label + 8, 70, 200), height: 280 };
    case 'lifeline':
      return { width: clamp(label + 24, 110, 240), height: 280 };
    case 'icon':
      // A picture of the project is shown larger than a built-in icon (56); either has its name under it.
      // So has its technology, under the name.
      if (isImagePath(el.icon)) return { width: Math.max(underName + 8, 160), height: 142 + (el.tech ? SUB_LINE : 0) };
      return { width: Math.max(underName + 8, 72), height: 80 + (el.tech ? SUB_LINE : 0) };
    case 'initial':
      return { width: 30, height: 30 };
    case 'final':
      return { width: 34, height: 34 };
    case 'destroy':
      return { width: 26, height: 26 };
    case 'bar':
      return { width: 120, height: 8 };
    case 'activation':
      return { width: 16, height: 90 };
    case 'fragment':
      return { width: clamp(label + 200, 260, 420), height: 160 };
    case 'component':
    case 'box3d':
      return { width: clamp(content + 64, 140, 300), height: 30 + lines * 15 };
    case 'note':
    case 'callout':
      return { width: clamp(content + 40, 120, 280), height: 30 + lines * 15 };
    case 'step':
    case 'stored-data':
      return { width: clamp(content + 56, 130, 300), height: 26 + lines * 15 };
    case 'arrow-up':
    case 'arrow-down':
    case 'double-arrow-v':
      return { width: clamp(content + 20, 90, 200), height: 120 };
    default:
      return { width: clamp(content + 36, 120, 280), height: 24 + lines * 15 };
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

const fontSizes = new WeakMap<Element | Connection, number>();
/** Records the font size an element, or a line's label, is drawn at when it is not the usual one: it may come from its kind or tags, which only the bundle resolves. */
export function noteFontSize(el: Element | Connection, size: unknown): void {
  if (Number(size) > 0) fontSizes.set(el, Number(size));
  else fontSizes.delete(el);
}
export const fontSizeOf = (el: Element | Connection): number | undefined => fontSizes.get(el);

/** A class box's rows and geometry, from the element (ADR-0026). */
export function classLayout(el: Element): ClassBox & { stereotype?: string; fields: Member[]; methods: Member[] } {
  const fields = (el.fields ?? []).map(ENTITY_SHAPES.has(el.shape) ? parseColumn : parseMember);
  const methods = (el.methods ?? []).map(parseMember);
  const stereotype = el.stereotype ?? (el.shape === 'interface' ? 'interface' : undefined);
  const box = classBox(el.label, stereotype, fields, methods, textWidth, fontSizeOf(el));
  return { ...box, ...(stereotype ? { stereotype } : {}), fields, methods };
}

export { CLASS_SHAPES };
