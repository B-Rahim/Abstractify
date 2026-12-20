import type { KindInfo } from './model.js';

/**
 * Neutral core shapes (ADR-0008). Domain kinds come from libraries.
 * `container` is the neutral frame kind; any kind may have a body.
 */
export const CORE_SHAPES: Record<string, string> = {
  rectangle: 'Rectangle',
  rounded: 'Rounded rectangle',
  circle: 'Circle',
  oval: 'Oval',
  diamond: 'Diamond',
  hexagon: 'Hexagon',
  cylinder: 'Cylinder',
  parallelogram: 'Parallelogram',
  document: 'Document',
  cloud: 'Cloud',
  person: 'Person',
  package: 'Package',
  queue: 'Queue',
  container: 'Container',
  // draw.io's Advanced palette: neutral symbols, offered after the general shapes.
  'manual-input': 'Manual input',
  'loop-limit': 'Loop limit',
  'off-page': 'Off-page connector',
  delay: 'Delay',
  display: 'Display',
  tape: 'Tape data',
  'arrow-left': 'Arrow left',
  'arrow-right': 'Arrow right',
  'arrow-up': 'Arrow up',
  'arrow-down': 'Arrow down',
  'double-arrow': 'Double arrow',
  'double-arrow-v': 'Vertical double arrow',
  cross: 'Cross',
  corner: 'Corner',
  tee: 'Tee',
  or: 'Or',
  sum: 'Sum',
  sort: 'Sort',
  collate: 'Collate',
  switch: 'Switch',
};

/** The core shapes draw.io keeps in its Advanced palette; the rest are its General ones. */
export const ADVANCED_SHAPES: readonly string[] = ['manual-input', 'loop-limit', 'off-page', 'delay', 'display', 'tape', 'arrow-left', 'arrow-right', 'arrow-up', 'arrow-down', 'double-arrow', 'double-arrow-v', 'cross', 'corner', 'tee', 'or', 'sum', 'sort', 'collate', 'switch'];

export function coreKinds(): Record<string, KindInfo> {
  const kinds: Record<string, KindInfo> = Object.create(null);
  for (const [name, label] of Object.entries(CORE_SHAPES)) {
    kinds[name] = { name, label, shape: name === 'container' ? 'rectangle' : name, style: {} };
  }
  return kinds;
}

/** Built-in attribute keys. Anything else belongs in `metadata { }` (ADR-0009). */
export const ELEMENT_KEYS = ['description', 'tech', 'link', 'tooltip', 'collapsed', 'tags', 'style', 'metadata'];
export const CONNECTION_KEYS = ['type', 'description', 'link', 'tooltip', 'tags', 'style', 'metadata'];
export const PORT_KEYS = ['description'];
export const KIND_KEYS = ['shape', 'icon', 'style', 'description'];

/** Style keys reuse D2's names (ADR-0010). */
export const STYLE_KEYS = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dash',
  'border-radius',
  'opacity',
  'shadow',
  'font',
  'font-size',
  'font-color',
  'bold',
  'italic',
  'underline',
];
