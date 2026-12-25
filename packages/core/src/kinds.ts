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
  // A column of a flowchart: who does the steps in it (ADR-0041).
  lane: 'Lane',
  // From D2: a note (page with a folded corner) and bare text.
  note: 'Note',
  text: 'Text',
  // A picture with its name under it (D2's `shape: image`, draw.io's icons): `icon: user`.
  icon: 'Icon',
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
  // Tables of an entity diagram, with crow's-foot lines (ADR-0044).
  entity: 'Entity',
  'link-table': 'Link table',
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
  // A sequence diagram, laid out by time (ADR-0027), and its fragments and their parts.
  sequence: 'Sequence diagram',
  alt: 'Alternatives (alt)',
  opt: 'Option (opt)',
  loop: 'Loop',
  par: 'Parallel (par)',
  break: 'Break',
  critical: 'Critical region',
  case: 'Case (of an alt or par)',
};

/** Kinds drawn as another shape: a sequence and its fragments are frames with a tab. */
/** A person is an Icon with the picture `user` (the user's request, 2026-12-25; ADR-0029). */
const ICON_OF: Record<string, string> = { person: 'user' };
const SHAPE_OF: Record<string, string> = { person: 'icon', container: 'rectangle', lane: 'rectangle', sequence: 'fragment', alt: 'fragment', opt: 'fragment', loop: 'fragment', par: 'fragment', break: 'fragment', critical: 'fragment', case: 'rectangle' };

/** A sequence's fragments (ADR-0027). */
export const FRAGMENT_KINDS: ReadonlySet<string> = new Set(['alt', 'opt', 'loop', 'par', 'break', 'critical']);
/** Bodies whose order is time: the formatter keeps their statements in place (ADR-0027). */
export const ORDERED_KINDS: ReadonlySet<string> = new Set(['sequence', 'case', ...FRAGMENT_KINDS]);
/** What a message is (ADR-0027). */
export const MESSAGE_KINDS = ['call', 'return', 'async', 'create', 'destroy'] as const;
/** Where a note sits by the participant it is linked to; over several, it spans them (ADR-0027). */
export const NOTE_SIDES = ['left', 'right', 'over'] as const;

/** Page types (`page:` at the top of a file); a page without one is a general page. */
export const PAGE_TYPES = ['sequence', 'class', 'flowchart', 'entity'] as const;
export type PageType = (typeof PAGE_TYPES)[number];

/** One entry of a shape palette: a kind, under a name of its own in that palette (`oval` is UML's use case). */
export interface PaletteItem {
  kind: string;
  label?: string;
  /** false: offered in the Kind list under this palette, but not as a tile to drag. */
  tile?: false;
  /** The `stereotype` it starts with: a data class is a class that says «data». */
  stereotype?: string;
}

/**
 * The shape palettes, in order (draw.io's libraries, D2's shapes). A kind may
 * be offered in several palettes, under the name it has there; each look is
 * one kind, so the palettes add names, not copies. A class with a stereotype
 * has a colour of its own (ADR-0040), so it is a tile too.
 */
export const SHAPE_CATEGORIES: readonly { name: string; items: readonly PaletteItem[] }[] = [
  {
    name: 'Basic',
    // No Person tile (the user's request, 2026-12-25): the Icons have one. The kind stays, for text and for shapes that are one.
    // An icon is dragged from the Icons and Technologies palettes, its picture chosen; listed here for the Kind list.
    items: [...['rectangle', 'rounded', 'circle', 'oval', 'diamond', 'hexagon', 'cylinder', 'parallelogram', 'document', 'cloud', 'package', 'queue', 'note', 'text', 'container'].map((kind) => ({ kind })), { kind: 'icon', tile: false as const }, { kind: 'person', tile: false as const }],
  },
  {
    // draw.io's Flowchart library, with the names these shapes have there.
    name: 'Flowchart',
    items: [
      { kind: 'oval', label: 'Start / end' },
      { kind: 'rounded', label: 'Step' },
      { kind: 'diamond', label: 'Decision' },
      { kind: 'parallelogram', label: 'Input / output' },
      { kind: 'document' },
      { kind: 'lane' },
    ],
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
      { kind: 'class', label: 'Data class', stereotype: 'data' },
      { kind: 'class', label: 'Exception', stereotype: 'exception' },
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
    // Its lines are tiles too: the editor's left panel adds them (ADR-0044).
    name: 'Entities',
    items: [{ kind: 'entity' }, { kind: 'link-table' }],
  },
  {
    name: 'Sequence',
    // No tiles (the user's request, 2026-12-24): any shape dropped on a sequence is a participant, an
    // arrow a message, and frames are put around messages. A sequence itself is made with New page
    // (ADR-0028). These stay in the Kind list, for an element that is one of them.
    items: ['sequence', 'loop', 'alt', 'opt', 'par', 'break', 'critical', 'case', 'lifeline', 'actor-lifeline', 'activation', 'fragment', 'destroy'].map((kind) => ({ kind, tile: false as const })),
  },
];

/** An `icon` that names a picture of the project (`images/plan.png`) rather than a built-in icon. */
export const isImagePath = (icon: string | undefined): icon is string => !!icon && /\.(png|jpe?g|gif|webp|svg)$/i.test(icon);

/** The kinds of the Advanced palette. */
export const ADVANCED_SHAPES: readonly string[] = SHAPE_CATEGORIES.find((c) => c.name === 'Advanced')!.items.map((i) => i.kind);

export function coreKinds(): Record<string, KindInfo> {
  const kinds: Record<string, KindInfo> = Object.create(null);
  for (const [name, label] of Object.entries(CORE_SHAPES)) {
    kinds[name] = { name, label, shape: SHAPE_OF[name] ?? name, ...(ICON_OF[name] ? { icon: ICON_OF[name] } : {}), style: {} };
  }
  return kinds;
}

/** Built-in attribute keys. Anything else belongs in `metadata { }` (ADR-0009). */
export const ELEMENT_KEYS = ['description', 'tech', 'link', 'tooltip', 'collapsed', 'tags', 'style', 'metadata', 'fields', 'methods', 'stereotype', 'icon', 'numbered', 'side'];
export const CONNECTION_KEYS = ['type', 'relation', 'message', 'from-label', 'to-label', 'description', 'link', 'tooltip', 'tags', 'style', 'metadata'];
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
