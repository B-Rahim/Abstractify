import { CLASS_SHAPES, lineLook, walkElements, withDefinitions, type AttrValue, type Connection, type Diagnostic, type Element, type LineLook, type Member, type PageType, type Project, type StyleMap } from '@abstractify/core';
import { classLayout, noteFontSize } from './measure.js';
import { layoutDiagram, type Sidecar } from './index.js';
import type { ShowSetup } from './types.js';
import type { Expansions } from './expand.js';
import type { View } from './types.js';

/**
 * Everything the viewer needs, as one JSON document embedded in the exported
 * HTML. Keys: views `file#viewId`, elements and connections `file#path`.
 */
export interface ViewerBundle {
  version: 1;
  project: string;
  /** `modulesOnly`: the file defines modules and has nothing of its own, so its page is blank (ADR-0025). */
  diagrams: { file: string; title: string; page?: PageType; modulesOnly?: true }[];
  views: Record<string, View>;
  elements: Record<string, ElementInfo>;
  connections: Record<string, ConnectionInfo>;
  diagnostics: Diagnostic[];
  /** Pictures the diagrams name in `icon:` (`images/plan.png`), as URLs or data URIs. Set by the export and the editor. */
  images?: Record<string, string>;
  /** What the viewer needs to expand closed containers in place (ADR-0011). Set by the export. */
  expansions?: Expansions;
  /** Per diagram file: what the author changed about its presentation (ADR-0053). */
  present?: Record<string, ShowSetup>;
}

export interface ElementInfo {
  path: string;
  label: string;
  kind: string;
  kindLabel: string;
  library?: string;
  shape: string;
  description?: string;
  tech?: string;
  link?: string;
  tooltip?: string;
  /** A built-in icon's name, drawn on the shape (or as the whole shape for `icon`). */
  icon?: string;
  tags: string[];
  /** Effective style: kind < tags < inline. */
  style: StyleMap;
  /** Its fill and line colours were given to it, not picked: an open container shows them only faintly. */
  autoColor?: boolean;
  metadata: Record<string, AttrValue>;
  instanceOf?: string;
  /** Set on a module's definition: the element named after the module, whose view is where the module is edited. */
  definition?: boolean;
  collapsed: boolean;
  children: string[];
  ports: { id: string; label: string; description?: string }[];
  /** A class box's rows and where its parts start (ADR-0026); set on class-like shapes. */
  classBox?: {
    stereotype?: string;
    fields: Member[];
    methods: Member[];
    head: number;
    row: number;
    fieldsTop: number;
    methodsTop: number;
    divider: number;
    /** The room for the key marks in front of a table's rows (ADR-0044). */
    keys?: number;
  };
  /** The view this element is shown in by default: its nearest collapsed ancestor's, or the top level. */
  home: string;
  source: { file: string; line: number };
}

export interface ConnectionInfo {
  id: string;
  from: string;
  fromPort?: string;
  to: string;
  toPort?: string;
  direction: 'forward' | 'both' | 'none';
  label?: string;
  type?: string;
  relation?: string;
  /** In a sequence: `call`, `return` or `async` (ADR-0027). */
  message?: string;
  fromLabel?: string;
  toLabel?: string;
  /** Its heads and line, from its relation, direction and style (ADR-0026). */
  look: LineLook;
  description?: string;
  tags: string[];
  style: StyleMap;
  metadata: Record<string, AttrValue>;
  source: { file: string; line: number };
}

export const viewKey = (file: string, id: string) => `${file}#${id}`;

/** Hues kept apart from the built-in library kinds, so groups and parts differ. */
const GROUP_COLORS: StyleMap[] = [
  { fill: '#fde7ef', stroke: '#d6336c' },
  { fill: '#e7f0d9', stroke: '#5c8a1e' },
  { fill: '#e4ecf7', stroke: '#3b5b8c' },
  { fill: '#fbeadf', stroke: '#b8572a' },
  { fill: '#e1f3f7', stroke: '#1d7f99' },
  { fill: '#efe6f6', stroke: '#8547b0' },
  { fill: '#f7f0d7', stroke: '#9a7a12' },
  { fill: '#e8e6f9', stroke: '#5a4fc4' },
];

/** `redraw`: the diagrams whose text was changed outside the editor (see `layoutDiagram`); `true` for all. */
export async function buildBundle(project: Project, sidecars: Record<string, Sidecar | undefined> = {}, { redraw }: { redraw?: true | ReadonlySet<string> } = {}): Promise<{ bundle: ViewerBundle; sidecars: Record<string, Sidecar> }> {
  const bundle: ViewerBundle = { version: 1, project: project.name, diagrams: [], views: {}, elements: {}, connections: {}, diagnostics: project.diagnostics };
  const outSidecars: Record<string, Sidecar> = {};
  const groupColors = new Map<string, StyleMap>();
  const groupColor = (key: string): StyleMap => {
    let c = groupColors.get(key);
    if (!c) groupColors.set(key, (c = GROUP_COLORS[groupColors.size % GROUP_COLORS.length]!));
    return c;
  };
  // Root diagram first.
  const diagrams = [...project.diagrams].sort((a, b) => Number(b.file === project.root) - Number(a.file === project.root));
  for (const written of diagrams) {
    const d = withDefinitions(written);
    const modulesOnly = !written.elements.length && !!written.definitions?.length;
    bundle.diagrams.push({ file: d.file, title: d.title, ...(d.page ? { page: d.page } : {}), ...(modulesOnly ? { modulesOnly } : {}) });
    // Kind < tags < inline (ADR-0010).
    const styleOf = (el: Element): StyleMap => Object.assign({}, project.kinds[el.kind]?.style, ...el.tags.map((t) => d.tagStyles[t]), el.style);
    for (const el of walkElements(d.elements)) noteFontSize(el, styleOf(el)['font-size']);
    const lineStyle = (c: Connection): StyleMap => Object.assign({}, ...c.tags.map((t) => d.tagStyles[t]), c.style);
    for (const c of d.connections) noteFontSize(c, lineStyle(c)['font-size']);
    const { views, sidecar } = await layoutDiagram(written, sidecars[d.file], { redraw: redraw === true || !!redraw?.has(d.file) });
    outSidecars[d.file] = sidecar;
    if (sidecar.present) (bundle.present ??= {})[d.file] = sidecar.present;
    for (const v of views) bundle.views[viewKey(d.file, v.id)] = sidecar.views[v.id]?.lines === 'grouped' ? { ...v, grouped: true } : v;

    const home = new Map<string, string>();
    const assignHome = (els: typeof d.elements, view: string) => {
      for (const el of els) {
        home.set(el.path, view);
        const open = el.children.length > 0 && (!el.collapsed || (el.kind === 'lane' && !el.path.includes('.')));
        assignHome(el.children, open ? view : el.path);
      }
    };
    assignHome(d.elements, '');

    for (const el of walkElements(d.elements)) {
      const kind = project.kinds[el.kind];
      const style = styleOf(el);
      // Modules and containers have no kind colour: give each one its own, the
      // same for every instance of a module. Anything set explicitly wins.
      const autoColor = style.fill === undefined && style.stroke === undefined && !!(el.instanceOf || (el.children.length && el.kind !== 'lane'));
      if (autoColor) {
        Object.assign(style, groupColor(el.instanceOf ?? (el.definition ? el.kind : `${d.file}#${el.path}`)));
      }
      const info: ElementInfo = {
        path: el.path,
        label: el.label,
        kind: el.kind,
        kindLabel: el.kindLabel,
        shape: el.shape,
        tags: el.tags,
        style,
        metadata: el.metadata,
        collapsed: el.collapsed,
        children: el.children.map((c) => c.path),
        ports: el.ports,
        home: home.get(el.path) ?? '',
        source: { file: el.span.file, line: el.span.line },
      };
      if (autoColor) info.autoColor = true;
      if (kind?.library) info.library = kind.library;
      if (el.definition) info.definition = true;
      if (CLASS_SHAPES.has(el.shape)) {
        const { contentWidth: _, height: __, ...box } = classLayout(el);
        info.classBox = box;
      }
      for (const k of ['description', 'tech', 'link', 'tooltip', 'icon', 'instanceOf'] as const) if (el[k] !== undefined) info[k] = el[k]!;
      bundle.elements[viewKey(d.file, el.path)] = info;
    }
    for (const c of d.connections) {
      const style = lineStyle(c);
      const info: ConnectionInfo = {
        id: c.id,
        from: c.from.path,
        to: c.to.path,
        direction: c.direction,
        look: lineLook(c.direction, c.relation, style, c.message),
        tags: c.tags,
        style,
        metadata: c.metadata,
        source: { file: c.span.file, line: c.span.line },
      };
      if (c.from.port) info.fromPort = c.from.port;
      if (c.to.port) info.toPort = c.to.port;
      for (const k of ['label', 'type', 'relation', 'message', 'fromLabel', 'toLabel', 'description'] as const) if (c[k] !== undefined) info[k] = c[k]!;
      bundle.connections[viewKey(d.file, c.id)] = info;
    }
  }
  return { bundle, sidecars: outSidecars };
}
