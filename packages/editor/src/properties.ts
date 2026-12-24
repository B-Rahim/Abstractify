import type { EditOp, Scalar, StyleMap } from '@abstractify/core';

/**
 * Pure helpers for the properties panel: which style keys it offers, where an
 * element's style value comes from, and the edits a change becomes. Every change
 * is a DSL edit (ADR-0020) made through `EditorModel.edit`, so it is one step of
 * the one undo history (ADR-0023). Inline `style { }` wins over tag and kind
 * styles (ADR-0010).
 */

/** A style change: keys to set, or to remove (`undefined`). */
export type StyleChange = Record<string, Scalar | undefined>;

/**
 * draw.io's preset swatches: a pale fill with a stronger border of the same hue.
 * Plain colours, no meaning attached (domain-neutral); "none" goes back to the
 * kind's and tags' colours.
 */
export const STYLE_PRESETS: { name: string; fill: string; stroke: string }[] = [
  { name: 'blue', fill: '#dae8fc', stroke: '#6c8ebf' },
  { name: 'green', fill: '#d5e8d4', stroke: '#82b366' },
  { name: 'orange', fill: '#ffe6cc', stroke: '#d79b00' },
  { name: 'yellow', fill: '#fff2cc', stroke: '#d6b656' },
  { name: 'red', fill: '#f8cecc', stroke: '#b85450' },
  { name: 'purple', fill: '#e1d5e7', stroke: '#9673a6' },
  { name: 'grey', fill: '#f5f5f5', stroke: '#666666' },
  { name: 'dark', fill: '#333333', stroke: '#1a1a1a' },
];

/** What a preset swatch sets: its fill and stroke, or (`none`) neither. */
export function presetChange(preset: (typeof STYLE_PRESETS)[number] | 'none'): StyleChange {
  if (preset === 'none') return { fill: undefined, stroke: undefined, 'font-color': undefined };
  // A dark fill needs light text to stay readable.
  return { fill: preset.fill, stroke: preset.stroke, 'font-color': preset.name === 'dark' ? '#ffffff' : undefined };
}

/** Line patterns offered for `stroke-dash` (its value is the dash length). */
export const DASHES: { label: string; value: number | undefined }[] = [
  { label: 'Solid', value: undefined },
  { label: 'Dashed', value: 4 },
  { label: 'Dotted', value: 2 },
];

/** What the pattern list shows: the dash set, or for a line that is dashed by its kind (a dependency, a return message) Dashed. */
export function shownDash(set: Scalar | undefined, dashedByKind = false): Scalar | undefined {
  if (set === undefined) return dashedByKind ? 4 : undefined;
  return Number(set) === 0 ? undefined : set;
}

/** What Solid writes: nothing where that is solid already, else a dash of 0, which wins over what makes the line dashed. */
export const solidValue = (inherited: Scalar | undefined, dashedByKind = false): number | undefined => (shownDash(inherited, dashedByKind) === undefined ? undefined : 0);

/** Font families offered for `font` (D2's names; the viewer draws them). */
export const FONTS: { label: string; value: string | undefined }[] = [
  { label: 'Default', value: undefined },
  { label: 'Sans', value: 'sans' },
  { label: 'Serif', value: 'serif' },
  { label: 'Mono', value: 'mono' },
];

/** What a toggle shows when nothing sets it: labels are bold unless told otherwise. */
export const TOGGLE_DEFAULTS: Record<string, boolean> = { bold: true, italic: false, underline: false, shadow: false };
/** The same for a line's label, which is not bold by itself. */
export const LINE_TOGGLE_DEFAULTS: Record<string, boolean> = { ...TOGGLE_DEFAULTS, bold: false };

/** Where an element's value for a style key comes from, weakest first: kind < tags < inline (ADR-0010). */
export type StyleSource = { from: 'inline' } | { from: 'tag'; tag: string } | { from: 'kind' } | { from: 'none' };

/** The style an element would have without its inline style, and where each key of it comes from. */
export function inheritedStyle(kindStyle: StyleMap | undefined, tags: readonly string[], tagStyles: Record<string, StyleMap>): { style: StyleMap; source: Record<string, StyleSource> } {
  const style: StyleMap = {};
  const source: Record<string, StyleSource> = {};
  for (const [k, v] of Object.entries(kindStyle ?? {})) {
    style[k] = v;
    source[k] = { from: 'kind' };
  }
  for (const tag of tags) {
    for (const [k, v] of Object.entries(tagStyles[tag] ?? {})) {
      style[k] = v;
      source[k] = { from: 'tag', tag };
    }
  }
  return { style, source };
}

/** Where a key's value comes from, given the inline style and what is inherited. */
export function sourceOf(key: string, inline: StyleMap, inherited: { source: Record<string, StyleSource> }): StyleSource {
  if (inline[key] !== undefined) return { from: 'inline' };
  return inherited.source[key] ?? { from: 'none' };
}

/**
 * The value a toggle (bold, italic…) writes when clicked: the opposite of what
 * it shows. When that is what the element would show anyway, the inline key is
 * removed instead, so the text stays as short as it can.
 */
export function toggleValue(key: string, effective: Scalar | undefined, inherited: Scalar | undefined, defaults = TOGGLE_DEFAULTS): boolean | undefined {
  const fallback = typeof inherited === 'boolean' ? inherited : defaults[key] ?? false;
  const shown = typeof effective === 'boolean' ? effective : fallback;
  const next = !shown;
  return next === fallback ? undefined : next;
}

/** The edits a style change makes to each element (one batch, so one undo step for all of them). */
export function elementStyleOps(paths: readonly string[], change: StyleChange): EditOp[] {
  return paths.flatMap((path) => Object.entries(change).map(([k, v]): EditOp => ({ op: 'setAttribute', path, key: `style.${k}`, ...(v !== undefined ? { value: v } : {}) })));
}

/** The edits a style change makes to each connection (by model id). */
export function connectionStyleOps(ids: readonly string[], change: StyleChange): EditOp[] {
  return ids.flatMap((id) => Object.entries(change).map(([k, v]): EditOp => ({ op: 'setConnectionAttribute', id, key: `style.${k}`, ...(v !== undefined ? { value: v } : {}) })));
}

/** Only the keys that would change something: an edit that changes nothing is no undo step. */
export function effectiveChange(change: StyleChange, inline: StyleMap): StyleChange {
  return Object.fromEntries(Object.entries(change).filter(([k, v]) => inline[k] !== v));
}

/** Tags typed as text: separated by commas or spaces, each once, in order. */
export function parseTags(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean))];
}

/** A colour as `#rrggbb` for a colour input, when it is written in hex (`#abc` or `#aabbcc`). */
export function hexOf(v: Scalar | undefined): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join('')}`;
  return undefined;
}

/**
 * A number typed into a field: `undefined` for an empty field (remove the key),
 * `null` for something that is not a number (refused, nothing changes).
 */
export function numberOf(text: string, min = -Infinity, max = Infinity): number | undefined | null {
  const t = text.trim().replace(/%$/, '');
  if (!t) return undefined;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}
