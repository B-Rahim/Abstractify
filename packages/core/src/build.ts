import type { AstNode } from 'langium';
import * as ast from './generated/ast.js';
import { didYouMean, type Diagnostic, type SourceSpan } from './diagnostics.js';
import { ICON_NAMES } from './icon-names.js';
import { CONNECTION_KEYS, coreKinds, ELEMENT_KEYS, FRAGMENT_KINDS, isImagePath, KIND_KEYS, MESSAGE_KINDS, NOTE_SIDES, PAGE_TYPES, PORT_KEYS, STYLE_KEYS, type PageType } from './kinds.js';
import { CLASS_SHAPES, ENTITY_SHAPES, parseColumn, RELATIONS } from './members.js';
import { walkElements, type AttrValue, type Connection, type Diagram, type Element, type Endpoint, type KindInfo, type Port, type Project, type StyleMap } from './model.js';
import { parseFile, spanOf, type ParsedFile } from './parse.js';

export interface SourceFile {
  file: string;
  text: string;
}

export interface ProjectInput {
  name: string;
  /** File of the root diagram. */
  root: string;
  files: SourceFile[];
  /** Names of enabled libraries. */
  libraries: string[];
  /** Where to report problems found in the project settings. */
  configFile?: string;
  /** Whether the project has this picture (a path from its folder). Without it, pictures are not checked. */
  hasPicture?: (path: string) => boolean;
}

interface ModuleDef {
  name: string;
  node: ast.Module;
  pf: ParsedFile;
}

/** A naming scope: an element's children, or the top level of a diagram. */
interface Scope {
  element?: Element;
  children: Element[];
  /** Set on a module instance: its ports are visible by bare name inside the module. */
  ports?: Port[];
}

interface PendingConnection {
  node: ast.Connection;
  pf: ParsedFile;
  /** Innermost scope first. Stops at a module instance: modules are self-contained. */
  chain: Scope[];
  owner: string;
}

/**
 * Builds the project model from source text: resolves kinds, modules and
 * connection paths, and reports every problem as a diagnostic. Never throws
 * on bad input. Pure: no file system access.
 */
export function buildProject(input: ProjectInput): Project {
  return new Builder({ ...input, root: normalizePath(input.root) }).build();
}

/** A table's name to compare: `Order lines`, `order_line` and `OrderLine` are the same. */
const tableName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/s$/, '');

/** Shapes other than a decision that a flow leaves by several ways: a fork, and draw.io's junctions. */
const ICONS: ReadonlySet<string> = new Set(ICON_NAMES);
const SPLITS: ReadonlySet<string> = new Set(['bar', 'or', 'sum', 'switch', 'sort', 'collate']);

class Builder {
  private diagnostics: Diagnostic[] = [];
  private kinds: Record<string, KindInfo> = coreKinds();
  /** Bare kind names defined by more than one library: they must be qualified. */
  private ambiguousKinds = new Map<string, string[]>();
  private modules = new Map<string, ModuleDef>();
  private parsed: ParsedFile[] = [];

  constructor(private input: ProjectInput) {}

  build(): Project {
    this.parsed = this.input.files.map((f) => parseFile(f.file, f.text));
    for (const pf of this.parsed) this.diagnostics.push(...pf.diagnostics);

    this.collectLibraries();
    this.collectModules();

    const diagrams: Diagram[] = [];
    for (const pf of this.parsed) {
      // A file of modules only is a diagram too: its modules are its pages (shown and edited there).
      // So is a page with nothing on it yet (a new blank page): it has a title or a page type (ADR-0028),
      // or nothing at all once its last shape or module is deleted.
      const isDiagram =
        (!pf.ast.items.length && !pf.diagnostics.length) ||
        pf.ast.items.some((i) => ast.isElement(i) || ast.isConnection(i) || ast.isModule(i) || (ast.isAttribute(i) && (i.key === 'title' || i.key === 'page'))) || pf.file === this.input.root;
      if (isDiagram) diagrams.push(this.buildDiagram(pf));
      else this.checkNonDiagramFile(pf);
    }
    if (!this.parsed.some((p) => p.file === this.input.root)) {
      this.error(this.configSpan(), 'missing-root', `the root diagram \`${this.input.root}\` does not exist`, 'Set `root:` in abstractify.yml to an existing .abs file.');
    }

    return {
      name: this.input.name,
      root: this.input.root,
      // The root diagram first; files of modules are diagrams too.
      diagrams: [...diagrams].sort((a, b) => Number(b.file === this.input.root) - Number(a.file === this.input.root)),
      kinds: this.kinds,
      modules: [...this.modules.keys()],
      diagnostics: sortDiagnostics(this.diagnostics),
    };
  }

  // ---------------------------------------------------------------- libraries

  private collectLibraries(): void {
    const enabled = new Set(this.input.libraries);
    const found = new Set<string>();
    // Libraries are the project's own: nothing is built in (ADR-0008).
    for (const pf of this.parsed) {
      for (const item of pf.ast.items) {
        if (!ast.isLibrary(item)) continue;
        found.add(item.name);
        if (!enabled.has(item.name)) continue;
        for (const k of item.kinds) this.addKind(item, k, pf);
      }
    }
    for (const name of enabled) {
      if (!found.has(name)) {
        this.error(this.configSpan(), 'unknown-library', `library \`${name}\` is enabled in abstractify.yml but not defined.${didYouMean(name, found)}`, `Available libraries: ${[...found].join(', ') || 'none'}.`);
      }
    }
  }

  private addKind(lib: ast.Library, k: ast.KindDef, pf: ParsedFile): void {
    const attrs = this.readBlock(k.body, KIND_KEYS, pf, 'kind');
    const shape = typeof attrs.shape === 'string' ? attrs.shape : 'rectangle';
    if (!coreKinds()[shape] || shape === 'container') {
      this.error(spanOf(pf.file, pf.text, k), 'unknown-shape', `kind \`${k.name}\` uses unknown shape \`${shape}\`.${didYouMean(shape, Object.keys(coreKinds()))}`);
    }
    const info: KindInfo = {
      name: `${lib.name}.${k.name}`,
      label: k.label ?? k.name,
      library: lib.name,
      shape,
      style: this.asStyle(attrs.style),
    };
    // `shape: person` is a person as drawn: the Icon, with its picture.
    const core = coreKinds()[shape];
    if (core?.icon) Object.assign(info, { shape: core.shape, icon: core.icon });
    if (typeof attrs.icon === 'string') {
      info.icon = attrs.icon;
      this.checkIcon(attrs.icon, this.span(pf, k.body!.entries.find((a) => a.key === 'icon')!));
    }
    this.kinds[info.name] = info;

    const bare = this.kinds[k.name];
    if (bare && !bare.library) {
      this.error(spanOf(pf.file, pf.text, k), 'kind-shadows-shape', `kind \`${k.name}\` has the same name as a core shape`, `Rename it, or use the core shape \`${k.name}\` directly.`);
    } else if (bare || this.ambiguousKinds.has(k.name)) {
      const libs = this.ambiguousKinds.get(k.name) ?? [bare!.library!];
      libs.push(lib.name);
      this.ambiguousKinds.set(k.name, libs);
      delete this.kinds[k.name];
    } else {
      this.kinds[k.name] = info;
    }
  }

  // ------------------------------------------------------------------ modules

  private collectModules(): void {
    for (const pf of this.parsed) {
      for (const item of pf.ast.items) {
        if (!ast.isModule(item)) continue;
        const span = spanOf(pf.file, pf.text, item);
        if (this.modules.has(item.name)) {
          const other = this.modules.get(item.name)!;
          this.error(span, 'duplicate-module', `module \`${item.name}\` is already defined in ${other.pf.file}`, 'Module names are project-wide; rename one of them.');
        } else if (this.kinds[item.name]) {
          this.error(span, 'module-shadows-kind', `module \`${item.name}\` has the same name as a kind`, 'Rename the module.');
        } else {
          this.modules.set(item.name, { name: item.name, node: item, pf });
        }
      }
    }
  }

  // ----------------------------------------------------------------- diagrams

  private buildDiagram(pf: ParsedFile): Diagram {
    const pending: PendingConnection[] = [];
    const root: Scope = { children: [] };
    let title = '';
    let page: PageType | undefined;
    const tagStyles: Record<string, StyleMap> = {};

    for (const item of pf.ast.items) {
      if (ast.isAttribute(item)) {
        if (item.key === 'title') title = this.expectString(item, pf) ?? '';
        else if (item.key === 'page') {
          const v = this.value(item.value);
          if (typeof v === 'string' && (PAGE_TYPES as readonly string[]).includes(v)) page = v as PageType;
          else this.error(this.span(pf, item), 'invalid-value', `unknown page type \`${String(typeof v === 'object' ? '' : v)}\`.${didYouMean(String(v), PAGE_TYPES)}`, `Page types: ${PAGE_TYPES.join(', ')} (leave it out for a general page). Write it without quotes, e.g. \`page: sequence\`.`);
        } else this.error(this.span(pf, item), 'unknown-attribute', `\`${item.key}\` is not allowed at the top level of a file`, 'Only `title:` and `page:` may appear at the top level. Attributes belong inside an element\'s braces.');
      } else if (ast.isElement(item)) {
        this.addChild(root, this.buildElement(item, '', pf, pending, [root], []), pf, item);
      } else if (ast.isConnection(item)) {
        pending.push({ node: item, pf, chain: [root], owner: '' });
      } else if (ast.isStyles(item)) {
        Object.assign(tagStyles, this.readStyles(item, pf));
      } else if (ast.isPort(item)) {
        this.portOutsideModule(item, pf);
      }
    }

    const connections = this.resolveConnections(pending);
    const diagram: Diagram = { file: pf.file, title: title || pf.file.replace(/\.abs$/, ''), elements: root.children, connections, tagStyles, ...(page ? { page } : {}) };
    const defs = this.buildDefinitions(pf, new Set(root.children.map((e) => e.id)));
    this.checkEntities(diagram);
    if (page === 'flowchart') this.checkFlowchart(diagram);
    else {
      const lane = diagram.elements.find((e) => e.kind === 'lane');
      if (lane) this.warn(lane.span, 'lane-outside-flowchart', 'this file has lanes but is not a flowchart page', 'Add `page: flowchart` under the title, or use a `container` when it is not a process.');
    }
    if (defs.definitions.length) {
      diagram.definitions = defs.definitions;
      diagram.definitionConnections = defs.connections;
    }
    return diagram;
  }

  /**
   * What makes a flowchart hard to read, as warnings (ADR-0041): an answer of a
   * decision without its label, and a choice that is not drawn as a decision.
   */
  private checkFlowchart(d: Diagram): void {
    const exits = new Map<string, Connection[]>();
    for (const c of d.connections) if (c.direction === 'forward' && c.from.path !== c.to.path) exits.set(c.from.path, [...(exits.get(c.from.path) ?? []), c]);
    for (const el of walkElements(d.elements)) {
      const out = exits.get(el.path) ?? [];
      if (out.length < 2 || el.children.length) continue;
      if (el.shape === 'diamond') {
        for (const c of out) if (!c.label) this.warn(c.span, 'unlabelled-answer', `this way out of the decision \`${el.id}\` has no label`, `Say which answer it is: \`${c.from.path} -> ${c.to.path} "yes"\`.`);
      } else if (!SPLITS.has(el.shape)) {
        this.warn(el.span, 'split-without-decision', `\`${el.id}\` has ${out.length} ways out but is not a decision`, 'Put a `diamond` with the question after it and label each answer, or a `bar` when all of them happen at once.');
      }
    }
  }

  /**
   * A foreign key says that a line belongs there (ADR-0044). The table it
   * points to is known when it is named after it (`customer_id`); any other
   * needs a line to some table.
   */
  private checkEntities(d: Diagram): void {
    const tables = [...walkElements(d.elements)].filter((e) => ENTITY_SHAPES.has(e.shape));
    const linked = (a: string, b?: string) => d.connections.some((c) => (c.from.path === a && (b === undefined || c.to.path === b)) || (c.to.path === a && (b === undefined || c.from.path === b)));
    for (const el of tables) {
      for (const f of (el.fields ?? []).map(parseColumn)) {
        if (!f.keys?.includes('FK')) continue;
        const named = tableName(f.name.replace(/_?id$/i, ''));
        const to = named ? tables.find((t) => tableName(t.id) === named || tableName(t.label) === named) : undefined;
        if (linked(el.path, to?.path)) continue;
        const from = to?.path ?? 'the_other_table';
        this.warn(el.span, 'foreign-key-without-line', `\`${el.id}\` has the foreign key \`${f.name}\` but no line to ${to ? `\`${to.path}\`` : 'another table'}`, `Draw it from the one to the many: \`${from} -> ${el.path} { relation: one-to-many }\`.`);
      }
    }
  }

  /**
   * The modules defined in a file, each as an element named after the module
   * whose children are its parts. Built like an instance (which also checks
   * modules nobody places), outside the file's scope: nothing refers to them.
   */
  private buildDefinitions(pf: ParsedFile, taken: Set<string>): { definitions: Element[]; connections: Connection[] } {
    const definitions: Element[] = [];
    const pending: PendingConnection[] = [];
    for (const item of pf.ast.items) {
      if (!ast.isModule(item) || this.modules.get(item.name)?.node !== item) continue;
      if (taken.has(item.name)) {
        this.error(this.span(pf, item), 'module-name-taken', `module \`${item.name}\` has the same name as an element of ${pf.file}`, 'Rename the module or the element.');
        continue;
      }
      const probe = { $type: 'Element', name: item.name, kind: item.name, $cstNode: item.$cstNode } as unknown as ast.Element;
      const el = this.buildElement(probe, '', pf, pending, [{ children: [] }], []);
      delete el.instanceOf;
      el.definition = true;
      el.label = el.kindLabel; // the module's label
      definitions.push(el);
    }
    return { definitions, connections: this.resolveConnections(pending) };
  }

  private checkNonDiagramFile(pf: ParsedFile): void {
    for (const item of pf.ast.items) {
      if (ast.isAttribute(item) && item.key !== 'title' && item.key !== 'page') {
        this.error(this.span(pf, item), 'unknown-attribute', `\`${item.key}\` is not allowed at the top level of a file`);
      }
      if (ast.isPort(item)) this.portOutsideModule(item, pf);
    }
  }

  private buildElement(
    node: ast.Element,
    parent: string,
    pf: ParsedFile,
    pending: PendingConnection[],
    chain: Scope[],
    moduleStack: string[],
  ): Element {
    const path = parent ? `${parent}.${node.name}` : node.name;
    const span = this.span(pf, node);
    const el: Element = {
      id: node.name,
      path,
      kind: node.kind,
      kindLabel: node.kind,
      shape: 'rectangle',
      label: node.label ?? node.name,
      tags: [],
      style: {},
      metadata: {},
      collapsed: false,
      ports: [],
      children: [],
      span,
    };

    const mod = this.modules.get(node.kind);
    const kind = mod ? undefined : this.resolveKind(node, pf);
    if (kind) {
      el.kindLabel = kind.label;
      el.shape = kind.shape;
      if (kind.icon) el.icon = kind.icon;
    }
    if (node.kind === 'lane' && parent) this.error(span, 'misplaced-lane', `the lane \`${node.name}\` is inside \`${parent}\``, 'Lanes stand side by side at the top level of a file. Put the steps in the lane, and the lane in nothing.');
    // A sequence is one block in its parent's view; opening it shows the sequence (ADR-0027).
    if (node.kind === 'sequence') el.collapsed = true;
    if (node.label !== undefined && (node.kind === 'case' || FRAGMENT_KINDS.has(node.kind))) el.guard = node.label;

    const scope: Scope = { element: el, children: el.children };

    if (mod) {
      el.instanceOf = mod.name;
      el.kindLabel = mod.node.label ?? mod.name;
      el.collapsed = true;
      if (moduleStack.includes(mod.name)) {
        this.error(span, 'module-cycle', `module \`${mod.name}\` contains itself (${[...moduleStack, mod.name].join(' → ')})`, 'A module cannot place an instance of itself, directly or indirectly.');
      } else {
        // The module body is instantiated under this element. Its scope chain
        // starts fresh: names outside the module are not visible inside it.
        scope.ports = el.ports;
        this.fillBody(el, mod.node.body, mod.pf, pending, [scope], [...moduleStack, mod.name], true);
      }
      // The instance's own body may only set attributes.
      if (node.body) {
        for (const item of node.body.items) {
          if (ast.isAttribute(item)) continue;
          this.error(this.span(pf, item), 'instance-body', `\`${node.name}\` is an instance of module \`${mod.name}\`; an instance body may only set attributes`, `Add parts to the module \`${mod.name}\` instead.`);
        }
        this.applyAttributes(el, node.body.items.filter(ast.isAttribute), pf);
      }
    } else if (node.body) {
      this.fillBody(el, node.body, pf, pending, [scope, ...chain], moduleStack, false);
    }
    return el;
  }

  /** Adds the children, ports, attributes and connections of a body to `el`. */
  private fillBody(
    el: Element,
    body: ast.Body,
    pf: ParsedFile,
    pending: PendingConnection[],
    chain: Scope[],
    moduleStack: string[],
    isModule: boolean,
  ): void {
    const attrs: ast.Attribute[] = [];
    for (const item of body.items) {
      if (ast.isAttribute(item)) attrs.push(item);
      else if (ast.isElement(item)) this.addChild(chain[0]!, this.buildElement(item, el.path, pf, pending, chain, moduleStack), pf, item);
      else if (ast.isConnection(item)) pending.push({ node: item, pf, chain, owner: el.path });
      else if (ast.isPort(item)) {
        if (!isModule) this.portOutsideModule(item, pf);
        else if (el.ports.some((p) => p.id === item.name) || el.children.some((c) => c.id === item.name)) {
          this.error(this.span(pf, item), 'duplicate-id', `\`${item.name}\` is already declared in module \`${el.instanceOf}\``);
        } else {
          const port: Port = { id: item.name, label: item.label ?? item.name };
          const pattrs = this.readBlock(item.body, PORT_KEYS, pf, 'port');
          if (typeof pattrs.description === 'string') port.description = pattrs.description;
          el.ports.push(port);
        }
      } else if (ast.isStyles(item)) {
        this.error(this.span(pf, item), 'misplaced-styles', '`styles { }` must be at the top level of a file');
      }
    }
    this.applyAttributes(el, attrs, pf);
  }

  private addChild(scope: Scope, child: Element, pf: ParsedFile, node: AstNode): void {
    const where = scope.element ? `\`${scope.element.path}\`` : 'this file';
    if (scope.children.some((c) => c.id === child.id) || scope.ports?.some((p) => p.id === child.id)) {
      this.error(this.span(pf, node), 'duplicate-id', `\`${child.id}\` is already declared in ${where}`, 'Ids must be unique within their container. Rename one of them.');
      return;
    }
    scope.children.push(child);
  }

  private resolveKind(node: ast.Element, pf: ParsedFile): KindInfo | undefined {
    const k = this.kinds[node.kind];
    if (k) return k;
    const span = this.kindSpan(pf, node);
    const libs = this.ambiguousKinds.get(node.kind);
    if (libs) {
      this.error(span, 'ambiguous-kind', `kind \`${node.kind}\` is defined by several libraries (${libs.join(', ')})`, `Qualify it, e.g. \`${libs[0]}.${node.kind}\`.`);
      return undefined;
    }
    const candidates = [...Object.keys(this.kinds).filter((n) => !n.includes('.')), ...this.modules.keys()];
    this.error(
      span,
      'unknown-kind',
      `unknown kind \`${node.kind}\`.${didYouMean(node.kind, candidates)}`,
      `Kinds are core shapes (${Object.keys(coreKinds()).join(', ')}), kinds from enabled libraries, or modules.`,
    );
    return undefined;
  }

  // --------------------------------------------------------------- attributes

  /** Connection attributes, type-checked like element attributes. */
  private readConnectionAttributes(block: ast.Block | undefined, pf: ParsedFile) {
    const out: { type?: string; message?: string; relation?: string; fromLabel?: string; toLabel?: string; description?: string; tags: string[]; style: StyleMap; metadata: Record<string, AttrValue> } = { tags: [], style: {}, metadata: {} };
    const seen = new Set<string>();
    for (const a of block?.entries ?? []) {
      if (seen.has(a.key)) this.error(this.span(pf, a), 'duplicate-attribute', `\`${a.key}\` is set twice`);
      seen.add(a.key);
      switch (a.key) {
        case 'type':
        case 'description': {
          const v = this.expectString(a, pf);
          if (v !== undefined) out[a.key] = v;
          break;
        }
        case 'relation': {
          const v = this.value(a.value);
          if (typeof v === 'string' && (RELATIONS as readonly string[]).includes(v)) out.relation = v;
          else
            this.error(
              this.span(pf, a),
              'invalid-value',
              `unknown relation \`${String(typeof v === 'object' ? '' : v)}\`.${v === 'many-to-one' ? '' : didYouMean(String(v), RELATIONS)}`,
              v === 'many-to-one'
                ? 'Turn the line around: write it from the one to the many, with `relation: one-to-many`.'
                : `Relations: ${RELATIONS.join(', ')}. Write it without quotes, e.g. \`relation: composition\`.`,
            );
          break;
        }
        case 'message': {
          const v = this.value(a.value);
          if (typeof v === 'string' && (MESSAGE_KINDS as readonly string[]).includes(v)) out.message = v;
          else
            this.error(
              this.span(pf, a),
              'invalid-value',
              `unknown message kind \`${String(typeof v === 'object' ? '' : v)}\`.${didYouMean(String(v), MESSAGE_KINDS)}`,
              `Message kinds: ${MESSAGE_KINDS.join(', ')}. Write it without quotes, e.g. \`message: return\`.`,
            );
          break;
        }
        case 'from-label':
        case 'to-label': {
          const v = this.expectString(a, pf);
          if (v !== undefined) out[a.key === 'from-label' ? 'fromLabel' : 'toLabel'] = v;
          break;
        }
        case 'link':
        case 'tooltip':
          this.expectString(a, pf);
          break;
        case 'tags':
          out.tags = this.expectTags(a, pf);
          break;
        case 'style':
          out.style = this.readStyleBlock(a, pf);
          break;
        case 'metadata':
          out.metadata = this.expectMetadata(a, pf);
          break;
        default:
          this.unknownKey(a, CONNECTION_KEYS, pf, 'connection');
      }
    }
    return out;
  }

  private applyAttributes(el: Element, attrs: ast.Attribute[], pf: ParsedFile): void {
    const seen = new Set<string>();
    for (const a of attrs) {
      if (seen.has(a.key)) this.error(this.span(pf, a), 'duplicate-attribute', `\`${a.key}\` is set twice`);
      seen.add(a.key);
      switch (a.key) {
        case 'description':
        case 'tech':
        case 'link':
        case 'tooltip': {
          const s = this.expectString(a, pf);
          if (s !== undefined) el[a.key] = s;
          break;
        }
        case 'collapsed': {
          const b = this.expectBoolean(a, pf);
          if (b !== undefined) el.collapsed = b;
          break;
        }
        case 'numbered': {
          if (el.kind !== 'sequence') {
            this.error(this.span(pf, a), 'invalid-attribute', `\`numbered\` numbers the messages of a sequence, and \`${el.id}\` is a ${el.kind}`, 'Write it in the `sequence` itself: `numbered: true`.');
            break;
          }
          const b = this.expectBoolean(a, pf);
          if (b !== undefined) el.numbered = b;
          break;
        }
        case 'side': {
          if (el.kind !== 'note') {
            this.error(this.span(pf, a), 'invalid-attribute', `\`side\` places a note in a sequence, and \`${el.id}\` is a ${el.kind}`);
            break;
          }
          const v = this.value(a.value);
          if (typeof v === 'string' && (NOTE_SIDES as readonly string[]).includes(v)) el.side = v;
          else this.error(this.span(pf, a), 'invalid-value', `unknown side \`${String(typeof v === 'object' ? '' : v)}\`.${didYouMean(String(v), NOTE_SIDES)}`, `Sides: ${NOTE_SIDES.join(', ')}. Write it without quotes, e.g. \`side: left\`.`);
          break;
        }
        case 'fields':
        case 'methods': {
          if (!CLASS_SHAPES.has(el.shape)) {
            this.error(this.span(pf, a), 'invalid-attribute', `\`${a.key}\` is drawn only on a class box, and \`${el.id}\` is a ${el.shape}`, `Use a class-like kind (${[...CLASS_SHAPES].join(', ')}), or put the text in \`description\`.`);
            break;
          }
          if (a.key === 'methods' && ENTITY_SHAPES.has(el.shape)) {
            this.error(this.span(pf, a), 'invalid-attribute', `\`${el.id}\` is a table, which has only \`fields\``, 'Use a `class` for something with methods.');
            break;
          }
          const v = this.value(a.value);
          const list = Array.isArray(v) ? v : [v];
          if (list.every((x) => typeof x === 'string')) el[a.key] = list as string[];
          else this.error(this.span(pf, a), 'invalid-value', `\`${a.key}\` needs a list of quoted rows, e.g. \`${a.key}: ["${a.key === 'fields' ? '-id: int' : '+total(): Money'}"]\``);
          break;
        }
        case 'stereotype': {
          const s = this.expectString(a, pf);
          if (s !== undefined) el.stereotype = s;
          break;
        }
        case 'icon': {
          const s = this.expectString(a, pf);
          if (s !== undefined) {
            el.icon = s;
            this.checkIcon(s, this.span(pf, a));
          }
          break;
        }
        case 'tags':
          el.tags = this.expectTags(a, pf);
          break;
        case 'style':
          Object.assign(el.style, this.readStyleBlock(a, pf));
          break;
        case 'metadata':
          el.metadata = this.expectMetadata(a, pf);
          break;
        default:
          this.unknownKey(a, ELEMENT_KEYS, pf, 'element');
      }
    }
  }

  private readBlock(block: ast.Block | undefined, keys: string[], pf: ParsedFile, what: string): Record<string, AttrValue> {
    const out: Record<string, AttrValue> = {};
    for (const a of block?.entries ?? []) {
      if (!keys.includes(a.key)) {
        this.unknownKey(a, keys, pf, what);
        continue;
      }
      out[a.key] = a.key === 'style' ? this.readStyleBlock(a, pf) : this.value(a.value);
    }
    return out;
  }

  private unknownKey(a: ast.Attribute, keys: string[], pf: ParsedFile, what: string): void {
    this.error(
      this.span(pf, a),
      'unknown-attribute',
      `unknown ${what} attribute \`${a.key}\`.${didYouMean(a.key, keys)}`,
      `Built-in ${what} attributes: ${keys.join(', ')}.${keys.includes('metadata') ? ` Put your own keys inside \`metadata { ${a.key}: ... }\`.` : ''}`,
    );
  }

  private readStyleBlock(a: ast.Attribute, pf: ParsedFile): StyleMap {
    if (!ast.isBlock(a.value)) {
      this.error(this.span(pf, a), 'invalid-value', '`style` needs a block, e.g. `style { fill: "#eef" }`');
      return {};
    }
    return this.readStyleEntries(a.value, pf);
  }

  private readStyleEntries(block: ast.Block, pf: ParsedFile): StyleMap {
    const out: StyleMap = {};
    for (const e of block.entries) {
      if (!STYLE_KEYS.includes(e.key)) {
        this.error(this.span(pf, e), 'unknown-style', `unknown style key \`${e.key}\`.${didYouMean(e.key, STYLE_KEYS)}`, `Style keys: ${STYLE_KEYS.join(', ')}.`);
        continue;
      }
      const v = this.value(e.value);
      if (typeof v === 'object') {
        this.error(this.span(pf, e), 'invalid-value', `style \`${e.key}\` needs a single value`);
        continue;
      }
      out[e.key] = v;
    }
    return out;
  }

  private readStyles(node: ast.Styles, pf: ParsedFile): Record<string, StyleMap> {
    const out: Record<string, StyleMap> = {};
    for (const rule of node.rules) out[rule.name] = this.readStyleEntries(rule.body, pf);
    return out;
  }

  private asStyle(v: AttrValue | undefined): StyleMap {
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as StyleMap) : {};
  }

  private value(v: ast.Value | undefined): AttrValue {
    if (!v) return '';
    if (ast.isStringValue(v)) return v.value;
    if (ast.isNumberValue(v)) return v.value;
    if (ast.isIdValue(v)) return v.value === 'true' ? true : v.value === 'false' ? false : v.value;
    if (ast.isListValue(v)) return v.items.map((i) => this.value(i));
    const obj: Record<string, AttrValue> = {};
    for (const e of v.entries) obj[e.key] = this.value(e.value);
    return obj;
  }

  private expectString(a: ast.Attribute, pf: ParsedFile): string | undefined {
    if (ast.isStringValue(a.value)) return a.value.value;
    this.error(this.span(pf, a), 'invalid-value', `\`${a.key}\` needs a quoted string, e.g. \`${a.key}: "..."\``);
    return undefined;
  }

  private expectBoolean(a: ast.Attribute, pf: ParsedFile): boolean | undefined {
    const v = this.value(a.value);
    if (typeof v === 'boolean') return v;
    this.error(this.span(pf, a), 'invalid-value', `\`${a.key}\` must be \`true\` or \`false\``);
    return undefined;
  }

  private expectTags(a: ast.Attribute, pf: ParsedFile): string[] {
    const v = this.value(a.value);
    const list = Array.isArray(v) ? v : [v];
    if (list.every((t) => typeof t === 'string')) return list as string[];
    this.error(this.span(pf, a), 'invalid-value', '`tags` needs a list of names, e.g. `tags: [critical, external]`');
    return [];
  }

  private expectMetadata(a: ast.Attribute, pf: ParsedFile): Record<string, AttrValue> {
    const v = this.value(a.value);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    this.error(this.span(pf, a), 'invalid-value', '`metadata` needs a block, e.g. `metadata { owner: "team-a" }`');
    return {};
  }

  // -------------------------------------------------------------- connections

  private resolveConnections(pending: PendingConnection[]): Connection[] {
    const out: Connection[] = [];
    const ids = new Map<string, number>();
    for (const p of pending) {
      const { node, pf } = p;
      const span = this.span(pf, node);
      const ends: (Endpoint | undefined)[] = [this.resolveEndpoint(node.from, p, span)];
      for (const step of node.steps) ends.push(this.resolveEndpoint(step.to, p, span));
      const attrs = this.readConnectionAttributes(node.body, pf);

      node.steps.forEach((step, i) => {
        let from = ends[i];
        let to = ends[i + 1];
        if (!from || !to) return;
        if (step.op === '<-') [from, to] = [to, from];
        const direction = step.op === '<->' ? 'both' : step.op === '--' ? 'none' : 'forward';
        const name = node.steps.length === 1 ? node.name : undefined;
        if (node.name && node.steps.length > 1 && i === 0) {
          this.error(span, 'named-chain', `a named connection must have exactly two ends`, `Split the chain, or remove the name \`${node.name}\`.`);
        }
        let id = name ? (p.owner ? `${p.owner}.${name}` : name) : `${endpointKey(from)}${step.op === '<-' ? '->' : step.op}${endpointKey(to)}`;
        const n = ids.get(id) ?? 0;
        ids.set(id, n + 1);
        if (n > 0) {
          if (name) this.error(span, 'duplicate-id', `connection name \`${name}\` is already used in this container`);
          id = `${id}#${n + 1}`;
        }
        const c: Connection = { id, from, to, direction, tags: [], style: {}, metadata: {}, owner: p.owner, span };
        if (name) c.name = name;
        if (node.label !== undefined) c.label = node.label;
        if (attrs.type !== undefined) c.type = attrs.type;
        if (attrs.relation !== undefined) c.relation = attrs.relation;
        if (attrs.message !== undefined) c.message = attrs.message;
        if (attrs.fromLabel !== undefined) c.fromLabel = attrs.fromLabel;
        if (attrs.toLabel !== undefined) c.toLabel = attrs.toLabel;
        if (attrs.description !== undefined) c.description = attrs.description;
        c.tags = [...attrs.tags];
        c.style = { ...attrs.style };
        c.metadata = { ...attrs.metadata };
        out.push(c);
      });
    }
    return out;
  }

  private resolveEndpoint(ref: string, p: PendingConnection, span: SourceSpan): Endpoint | undefined {
    const segs = ref.split('.');
    const first = segs[0]!;
    let current: Element | undefined;
    let port: Port | undefined;

    for (const scope of p.chain) {
      current = scope.children.find((c) => c.id === first);
      if (current) break;
      port = scope.ports?.find((pt) => pt.id === first);
      if (port) {
        if (segs.length > 1) {
          this.error(span, 'unknown-reference', `\`${first}\` is a port; \`${ref}\` cannot go inside it`);
          return undefined;
        }
        return { path: scope.element!.path, port: port.id };
      }
    }
    if (!current) {
      const visible = p.chain.flatMap((s) => [...s.children.map((c) => c.id), ...(s.ports ?? []).map((pt) => pt.id)]);
      const insideModule = p.chain[p.chain.length - 1]!.ports !== undefined;
      this.error(
        span,
        'unknown-reference',
        `\`${first}\` is not declared${ref.includes('.') ? ` (in \`${ref}\`)` : ''}.${didYouMean(first, visible)}`,
        insideModule
          ? 'Inside a module, only its own ports and parts are visible.'
          : 'Declare it first, e.g. `' + first + ' = rectangle "' + first + '"`. Elements are local to their file; use a module to share a part.',
      );
      return undefined;
    }

    const enclosing = new Set(p.chain.map((s) => s.element).filter(Boolean));
    for (let i = 1; i < segs.length; i++) {
      const seg = segs[i]!;
      const isLast = i === segs.length - 1;
      if (current.instanceOf && !enclosing.has(current)) {
        const pt = current.ports.find((x) => x.id === seg);
        if (pt && isLast) return { path: current.path, port: pt.id };
        const portList = current.ports.map((x) => `\`${x.id}\``).join(', ') || 'none';
        if (current.children.some((c) => c.id === seg)) {
          this.error(span, 'module-internal', `\`${current.path}\` is an instance of module \`${current.instanceOf}\`; connect through one of its ports instead of \`${seg}\``, `Ports of ${current.instanceOf}: ${portList}.`);
        } else {
          this.error(span, 'unknown-port', `module \`${current.instanceOf}\` has no port \`${seg}\`.${didYouMean(seg, current.ports.map((x) => x.id))}`, `Ports of ${current.instanceOf}: ${portList}.`);
        }
        return undefined;
      }
      const next: Element | undefined = current.children.find((c) => c.id === seg);
      if (!next) {
        this.error(span, 'unknown-reference', `\`${current.path}\` has no element \`${seg}\`.${didYouMean(seg, current.children.map((c) => c.id))}`, current.children.length ? `It contains: ${current.children.map((c) => c.id).join(', ')}.` : `\`${current.path}\` has no children.`);
        return undefined;
      }
      current = next;
    }
    return { path: current.path };
  }

  // ------------------------------------------------------------------ helpers

  private portOutsideModule(item: ast.Port, pf: ParsedFile): void {
    this.error(this.span(pf, item), 'port-outside-module', '`port` is only allowed inside a `module`', 'Containers get their ports automatically from the connections that cross their border.');
  }

  private span(pf: ParsedFile, node: AstNode): SourceSpan {
    return spanOf(pf.file, pf.text, node);
  }

  /** Points at the kind in `id = kind`, so the caret lands on the typo. */
  private kindSpan(pf: ParsedFile, node: ast.Element): SourceSpan {
    const full = this.span(pf, node);
    const text = pf.text.slice(full.offset, full.endOffset);
    const m = text.match(/^\S+\s*=\s*/);
    if (!m) return full;
    const start = full.offset + m[0].length;
    return { ...full, column: full.column + m[0].length, offset: start, endOffset: start + node.kind.length, endLine: full.line, endColumn: full.column + m[0].length + node.kind.length };
  }

  private configSpan(): SourceSpan {
    const file = this.input.configFile ?? 'abstractify.yml';
    return { file, line: 1, column: 1, endLine: 1, endColumn: 1, offset: 0, endOffset: 0 };
  }

  /** A wrong name is drawn as a `?`, a picture that is not there as an empty box: say so, but the diagram stands. */
  private checkIcon(icon: string, span: SourceSpan): void {
    if (isImagePath(icon)) {
      if (this.input.hasPicture?.(icon) === false) this.warn(span, 'missing-picture', `there is no picture \`${icon}\` in the project`, 'Write its path from the project folder, e.g. `icon: "images/plan.png"`.');
    } else if (!ICONS.has(icon)) {
      this.warn(span, 'unknown-icon', `there is no icon \`${icon}\`.${didYouMean(icon, ICONS)}`, '`abstract guide` lists the names. For a picture of your own, write its path: png, jpg, gif, webp or svg.');
    }
  }

  private warn(span: SourceSpan, code: string, message: string, help: string): void {
    this.diagnostics.push({ severity: 'warning', code, message, span, help });
  }

  private error(span: SourceSpan, code: string, message: string, help?: string): void {
    const d: Diagnostic = { severity: 'error', code, message, span };
    if (help) d.help = help;
    this.diagnostics.push(d);
  }
}

function endpointKey(e: Endpoint): string {
  return e.port ? `${e.path}.${e.port}` : e.path;
}

/** Sorted by position, without duplicates (a module placed twice reports its errors once). */
function sortDiagnostics(ds: Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  ds = ds.filter((d) => {
    const key = `${d.span.file}:${d.span.offset}:${d.code}:${d.message}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
  return ds.sort((a, b) => a.span.file.localeCompare(b.span.file) || a.span.offset - b.span.offset);
}

/** `./a/b.abs` and `a\\b.abs` name the same file as `a/b.abs`. */
export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
}
