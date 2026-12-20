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
  // From D2: a note (page with a folded corner) and bare text.
  note: 'Note',
  text: 'Text',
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
  // From D2, offered with the Advanced symbols.
  step: 'Step',
  callout: 'Callout',
  'stored-data': 'Stored data',
  // UML notation (draw.io's and D2's UML shapes).
  class: 'Class',
  interface: 'Interface',
  actor: 'Actor',
  component: 'Component',
  initial: 'Start',
  final: 'End',
  bar: 'Fork / join bar',
  box3d: 'Node (3D box)',
  // Sequence diagram notation, drawn by hand for now (a sequence layout is planned: docs/design.md "Later").
  lifeline: 'Lifeline',
  'actor-lifeline': 'Actor lifeline',
  activation: 'Activation',
  fragment: 'Fragment',
  destroy: 'Destroy',
};

/** One entry of a shape palette: a kind, under a name of its own in that palette (`oval` is UML's use case). */
export interface PaletteItem {
  kind: string;
  label?: string;
}

/**
 * The shape palettes, in order (draw.io's libraries, D2's shapes). A kind may
 * be offered in several palettes, under the name it has there; each look is
 * one kind, so the palettes add names, not copies.
 */
export const SHAPE_CATEGORIES: readonly { name: string; items: readonly PaletteItem[] }[] = [
  {
    name: 'Basic',
    items: ['rectangle', 'rounded', 'circle', 'oval', 'diamond', 'hexagon', 'cylinder', 'parallelogram', 'document', 'cloud', 'person', 'package', 'queue', 'note', 'text', 'container'].map((kind) => ({ kind })),
  },
  {
    name: 'Advanced',
    items: ['manual-input', 'loop-limit', 'off-page', 'delay', 'display', 'tape', 'step', 'callout', 'stored-data', 'arrow-left', 'arrow-right', 'arrow-up', 'arrow-down', 'double-arrow', 'double-arrow-v', 'cross', 'corner', 'tee', 'or', 'sum', 'sort', 'collate', 'switch'].map((kind) => ({ kind })),
  },
  {
    name: 'UML',
    items: [
      { kind: 'class' },
      { kind: 'interface' },
      { kind: 'actor' },
      { kind: 'oval', label: 'Use case' },
      { kind: 'component' },
      { kind: 'package' },
      { kind: 'note' },
      { kind: 'rounded', label: 'State' },
      { kind: 'initial' },
      { kind: 'final' },
      { kind: 'diamond', label: 'Decision / merge' },
      { kind: 'bar' },
      { kind: 'box3d' },
    ],
  },
  {
    name: 'Sequence',
    items: [{ kind: 'lifeline' }, { kind: 'actor-lifeline' }, { kind: 'activation' }, { kind: 'fragment' }, { kind: 'destroy' }, { kind: 'note' }],
  },
];

/** The kinds of the Advanced palette. */
export const ADVANCED_SHAPES: readonly string[] = SHAPE_CATEGORIES.find((c) => c.name === 'Advanced')!.items.map((i) => i.kind);

export function coreKinds(): Record<string, KindInfo> {
  const kinds: Record<string, KindInfo> = Object.create(null);
  for (const [name, label] of Object.entries(CORE_SHAPES)) {
    kinds[name] = { name, label, shape: name === 'container' ? 'rectangle' : name, style: {} };
  }
  return kinds;
}

/** Built-in attribute keys. Anything else belongs in `metadata { }` (ADR-0009). */
export const ELEMENT_KEYS = ['description', 'tech', 'link', 'tooltip', 'collapsed', 'tags', 'style', 'metadata', 'fields', 'methods', 'stereotype'];
export const CONNECTION_KEYS = ['type', 'relation', 'from-label', 'to-label', 'description', 'link', 'tooltip', 'tags', 'style', 'metadata'];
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
  // Line ends (D2's names; ADR-0026).
  'source-arrowhead',
  'target-arrowhead',
];
