import { classBox, CLASS_SHAPES, isImagePath, parseMember, type ClassBox, type Element, type Member } from '@abstractify/core';

/**
 * Text measurement without a DOM. The renderer uses the same font stack and
 * sizes (13px labels, 11px secondary text), so an average glyph width is close
 * enough to size boxes; the renderer centers text inside them.
 */
const CHAR = 7.1;
const SMALL_CHAR = 6.1;

export function textWidth(text: string, small = false): number {
  let w = 0;
  for (const ch of text) w += /[A-Z0-9MW@#%&]/.test(ch) ? (small ? 6.8 : 8.2) : ch === ' ' || /[il.,:;'|!]/.test(ch) ? (small ? 3.4 : 3.8) : small ? SMALL_CHAR : CHAR;
  return Math.ceil(w);
}

export function elementSize(el: Element): { width: number; height: number } {
  const label = textWidth(el.label);
  const sub = Math.max(el.tech ? textWidth(el.tech, true) : 0, textWidth(el.kindLabel, true) * 0.9);
  const content = Math.max(label, sub);
  const lines = el.tech ? 3 : 2;
  switch (el.shape) {
    case 'circle':
    case 'oval': {
      const d = Math.max(72, content * 0.8 + 28);
      return { width: Math.round(el.shape === 'oval' ? d * 1.4 : d), height: Math.round(Math.max(64, d * 0.7)) };
    }
    case 'person':
      return { width: Math.max(96, content + 24), height: 92 };
    case 'diamond':
      return { width: Math.max(120, content * 1.5 + 30), height: 84 };
    case 'cylinder':
      return { width: clamp(content + 36, 120, 280), height: 40 + lines * 15 };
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
    case 'interface': {
      // Sized to its rows (ADR-0026); an empty class is a name over two thin parts, as in PlantUML.
      const box = classLayout(el);
      return { width: clamp(Math.max(label + 48, box.contentWidth), 140, 560), height: box.height };
    }
    case 'actor':
      return { width: clamp(label + 8, 60, 200), height: 92 };
    case 'actor-lifeline':
      return { width: clamp(label + 8, 70, 200), height: 280 };
    case 'lifeline':
      return { width: clamp(label + 24, 110, 240), height: 280 };
    case 'icon':
      // A picture of the project is shown larger than a built-in icon (56); either has its name under it.
      // An Icon without one yet is an empty picture box (the palette's Image), the size of a picture.
      if (!el.icon || isImagePath(el.icon)) return { width: clamp(label + 8, 160, 240), height: 142 };
      return { width: clamp(label + 8, 72, 200), height: 80 };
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

/** A class box's rows and geometry, from the element (ADR-0026). */
export function classLayout(el: Element): ClassBox & { stereotype?: string; fields: Member[]; methods: Member[] } {
  const fields = (el.fields ?? []).map(parseMember);
  const methods = (el.methods ?? []).map(parseMember);
  const stereotype = el.stereotype ?? (el.shape === 'interface' ? 'interface' : undefined);
  const box = classBox(el.label, stereotype, fields, methods, textWidth);
  return { ...box, ...(stereotype ? { stereotype } : {}), fields, methods };
}

export { CLASS_SHAPES };
