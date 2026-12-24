import { AstUtils, CstUtils, GrammarUtils, isLeafCstNode, type AstNode } from 'langium';
import { FRAGMENT_KINDS, MESSAGE_KINDS, NOTE_SIDES } from './kinds.js';
import { RELATIONS } from './members.js';
import { buildProject, type ProjectInput } from './build.js';
import { formatText } from './format.js';
import * as ast from './generated/ast.js';
import { walkElements, withDefinitions, type AttrValue, type Connection, type Diagram, type Element, type Endpoint, type Project } from './model.js';
import { parseFile } from './parse.js';

/**
 * Edits made on the canvas, written back into a diagram file (ADR-0020).
 *
 * Element paths are full dotted paths (`node.pwr.batt`); `''` is the diagram's
 * top level. Connections are addressed by their model id. Values are model
 * values: strings, numbers, booleans, lists and nested blocks.
 */
export type EditOp =
  | { op: 'addElement'; parent: string; id: string; kind: string; label?: string }
  | { op: 'setLabel'; path: string; label?: string }
  | { op: 'setKind'; path: string; kind: string }
  /** `key` is an attribute name, or `style.<key>` / `metadata.<key>`. No value removes it. Path `''` sets a diagram attribute such as `title`. */
  | { op: 'setAttribute'; path: string; key: string; value?: AttrValue }
  | { op: 'rename'; path: string; id: string }
  | { op: 'move'; path: string; parent: string }
  | { op: 'deleteElement'; path: string }
  /** `relation` (ADR-0026) is written in the new connection's block: one edit, so one undo step. */
  | { op: 'connect'; from: Endpoint; to: Endpoint; label?: string; direction?: Connection['direction']; relation?: string }
  | { op: 'reconnect'; id: string; from?: Endpoint; to?: Endpoint }
  | { op: 'setConnectionLabel'; id: string; label?: string }
  | { op: 'setConnectionAttribute'; id: string; key: string; value?: AttrValue }
  | { op: 'deleteConnection'; id: string }
  /**
   * Turns an element into an instance of a new module `name` (defined at the
   * end of the file) holding its parts. Connections that cross its border go
   * through new ports of the module.
   */
  | { op: 'makeModule'; path: string; name: string }
  /** A new port of a module, in the file that defines it (ADR-0033). */
  | { op: 'addPort'; module: string; id: string; label?: string }
  /**
   * Adds DSL text (elements and the connections between them, as `copyElements`
   * gives it, or typed by hand) into `parent`. A top-level id that is taken
   * there gets a free one (`mcu_2`), and the text's connections follow it.
   */
  | { op: 'paste'; parent: string; text: string }
  /**
   * Sequence diagrams (ADR-0027): a message put at a place in time, in `at.owner`
   * (the sequence, a fragment or a case) before the statement `at.before` (a
   * connection id or an element path), or at the end of that body.
   */
  | { op: 'insertMessage'; from: Endpoint; to: Endpoint; label?: string; message?: string; at: SequenceSpot }
  /** Moves a message to another place in time (possibly into or out of a fragment of the same sequence). */
  | { op: 'moveMessage'; id: string; at: SequenceSpot }
  /** Puts consecutive messages of one body into a new fragment `name` of `kind` (an `alt` gets one `case`). */
  | { op: 'wrapMessages'; ids: string[]; kind: string; name: string; label?: string }
  /** Moves a participant's column, or a group's, among those written beside it: its statement goes before `before`, or after the last one (ADR-0027). */
  | { op: 'moveParticipant'; path: string; before?: string }
  /** A note at a place in time, linked to a participant, or over several. */
  | { op: 'addNote'; id: string; label: string; on: string | string[]; at: SequenceSpot }
  /** Links a sequence's note to these participants instead, on this side of the one (default: right). */
  | { op: 'placeNote'; path: string; on: string[]; side?: string }
  /** An empty fragment `name` of `kind` at a place in time, to drag messages into (an `alt` or `par` gets one `case`). */
  | { op: 'insertFragment'; kind: string; name: string; label?: string; at: SequenceSpot };

/** A place in a sequence's time: in a body, before one of its statements or at its end. */
export interface SequenceSpot {
  owner: string;
  before?: string;
}

export interface EditSuccess {
  ok: true;
  /** The new file text, in canonical form. */
  text: string;
  /** False when the edit changed nothing (the text may still differ by formatting). */
  changed: boolean;
  /** Old element path -> new path, for every element whose path changed. Deleted ones map to `null`. */
  idDeltas: Record<string, string | null>;
  /** Old connection id -> new id, for every connection whose id changed. Deleted ones map to `null`. */
  connectionDeltas: Record<string, string | null>;
  /** Comments removed together with deleted statements. */
  droppedComments: string[];
  /** Element paths and connection ids the edit added (not ones it only renamed or moved). */
  created: { elements: string[]; connections: string[] };
  /** For a paste: each top-level id of the pasted text -> the path it got. */
  pasted?: Record<string, string>;
}

export interface EditFailure {
  ok: false;
  error: string;
}

export type EditResult = EditSuccess | EditFailure;

/** Applies one edit to `file` of the project. Nothing is written: the caller saves `text`. */
export function applyEdit(project: ProjectInput, file: string, op: EditOp): EditResult {
  return applyEdits(project, file, [op]);
}

/** Applies several edits in order, all or nothing. Deltas are composed across the edits. */
export function applyEdits(project: ProjectInput, file: string, ops: EditOp[]): EditResult {
  const src = project.files.find((f) => f.file === file);
  if (!src) return fail(`no file \`${file}\` in the project`);
  let text = src.text;
  let idDeltas: Record<string, string | null> = {};
  let connectionDeltas: Record<string, string | null> = {};
  const dropped: string[] = [];
  let changed = false;
  let pasted: Record<string, string> | undefined;
  // The project as it was before the first edit and after the last: each edit builds both anyway.
  let first: Project | undefined;
  let last: Project | undefined;
  for (const raw of ops) {
    const op = withUnixNewlines(raw);
    let r: EditResult;
    try {
      const once = editOnce(project, file, text, op);
      r = once.result;
      first ??= once.before;
      last = once.after;
    } catch (e) {
      if (e instanceof EditError) r = fail(e.message);
      else throw e;
    }
    if (!r.ok) return r;
    text = r.text;
    idDeltas = compose(idDeltas, r.idDeltas);
    connectionDeltas = compose(connectionDeltas, r.connectionDeltas);
    dropped.push(...r.droppedComments);
    changed ||= r.changed;
    if (r.pasted) pasted = r.pasted;
    else if (pasted) pasted = Object.fromEntries(Object.entries(pasted).map(([k, v]) => [k, r.idDeltas[v] ?? v]).filter(([, v]) => v !== null));
  }
  // Report only what changed for things that existed before the batch.
  const found = (first ?? build(project, file, src.text)).diagrams.find((d) => d.file === file);
  const before = found && withDefinitions(found);
  const paths = new Set(before ? [...walkElements(before.elements)].map((e) => e.path) : []);
  const ids = new Set(before?.connections.map((c) => c.id) ?? []);
  const keep = <T>(d: Record<string, T>, known: Set<string>) => Object.fromEntries(Object.entries(d).filter(([k, v]) => known.has(k) && v !== k));
  const outIds = keep(idDeltas, paths);
  const outConns = keep(connectionDeltas, ids);
  const lastDiagram = last?.diagrams.find((d) => d.file === file);
  const after = last ? lastDiagram && withDefinitions(lastDiagram) : before;
  const movedTo = new Set(Object.values(outIds));
  const renamedTo = new Set(Object.values(outConns));
  // Parts of instances mirror their module: they are not what the edit added.
  const mirror = after ? mirrored(after) : undefined;
  const created = {
    elements: after ? [...walkElements(after.elements)].map((e) => e.path).filter((p) => !paths.has(p) && !movedTo.has(p) && !mirror!.path(p)) : [],
    connections: after ? after.connections.filter((c) => !ids.has(c.id) && !renamedTo.has(c.id) && !mirror!.connection(c)).map((c) => c.id) : [],
  };
  return { ok: true, text, changed, idDeltas: outIds, connectionDeltas: outConns, droppedComments: dropped, created, ...(pasted ? { pasted } : {}) };
}

/** Pasted text may carry `\r\n`; the DSL stores `\n`. */
function withUnixNewlines<T>(v: T): T {
  if (typeof v === 'string') return v.replace(/\r\n?/g, '\n') as T;
  if (Array.isArray(v)) return v.map(withUnixNewlines) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withUnixNewlines(x)])) as T;
  return v;
}

function compose<T extends string | null>(a: Record<string, T>, b: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(a)) out[k] = v !== null && v in b ? b[v]! : v;
  for (const [k, v] of Object.entries(b)) if (!Object.values(a).includes(k as T) && !(k in out)) out[k] = v;
  return out;
}

/**
 * The parts of module instances and the connections between them: copies of
 * the module, written in its definition, so never edited through an instance.
 */
function mirrored(d: Diagram): { path: (p: string) => boolean; connection: (c: Connection) => boolean } {
  const instances = [...walkElements(d.elements)].filter((e) => e.instanceOf).map((e) => e.path);
  const under = (p: string) => instances.some((i) => p.startsWith(i + '.'));
  return { path: under, connection: (c) => instances.some((i) => c.owner === i) || under(c.owner) };
}

class EditError extends Error {}

function fail(error: string): EditFailure {
  return { ok: false, error };
}

// ====================================================================== one edit

interface Plan {
  text: string;
  idDeltas: Record<string, string | null>;
  dropped: string[];
  expect: Expectation;
  pasted?: Record<string, string>;
  /** Comments the edit brings in (a paste's). */
  addedComments?: string[];
}

function editOnce(project: ProjectInput, file: string, source: string, op: EditOp): { result: EditResult; before?: Project; after?: Project } {
  const norm = formatText(file, source);
  if (norm.error) return { result: fail(norm.error) };
  const before = build(project, file, norm.text!);
  const idx = new Index(file, norm.text!, before);
  const plan = planEdit(idx, op);

  const printed = formatText(file, plan.text);
  if (printed.error) return { result: fail(`internal: the edit produced text the formatter refuses (${printed.error}); nothing was changed`) };
  const text = printed.text!;
  const after = build(project, file, text);
  const connectionDeltas = verify(idx, plan, file, text, after);
  return {
    result: {
      ok: true,
      text,
      changed: text !== norm.text,
      idDeltas: plan.idDeltas,
      connectionDeltas,
      droppedComments: plan.dropped,
      created: { elements: [], connections: [] },
      ...(plan.pasted ? { pasted: plan.pasted } : {}),
    },
    before,
    after,
  };
}

function build(project: ProjectInput, file: string, text: string): Project {
  return buildProject({ ...project, files: project.files.map((f) => (f.file === file ? { file, text } : f)) });
}

// ====================================================================== index

interface ElemInfo {
  node: ast.Element;
  path: string;
  parent: string;
}

interface ConnInfo {
  node: ast.Connection;
  model: Connection;
  /** Model ends in the order written: `a <- b` is stored as `b -> a`. */
  written: [Endpoint, Endpoint];
}

/** The normalized file: its syntax tree, its elements by path, its connections with their model. */
class Index {
  doc: ast.Document;
  elems = new Map<string, ElemInfo>();
  conns: ConnInfo[] = [];
  modules: Set<string>;
  /** Modules defined in this file: edited as top-level elements named after the module. */
  defs = new Set<string>();
  /** The elements the file's text defines (instance parts left out: they mirror their module). */
  diagramElements: Element[];
  /** Every element, instance parts included: their paths follow a move or rename too (layout ids). */
  allElements: Element[];
  diagramConnections: Connection[];

  constructor(
    public file: string,
    public text: string,
    public project: Project,
  ) {
    const pf = parseFile(file, text);
    if (pf.diagnostics.length) throw new EditError(`internal: ${file} does not parse after formatting`);
    this.doc = pf.ast;
    this.modules = new Set(project.modules);
    const found = project.diagrams.find((d) => d.file === file);
    if (!found) throw new EditError(`\`${file}\` is not a diagram file; edit diagrams only`);
    const diagram = withDefinitions(found);
    const mirror = mirrored(diagram);
    this.allElements = [...walkElements(diagram.elements)];
    this.diagramElements = this.allElements.filter((e) => !mirror.path(e.path));
    this.diagramConnections = diagram.connections.filter((c) => !mirror.connection(c));
    for (const d of found.definitions ?? []) this.defs.add(d.path);
    this.walk(this.doc.items, '');
    const byOffset = new Map<number, ast.Connection>();
    for (const n of CstUtils.streamCst(this.doc.$cstNode!)) {
      if (ast.isConnection(n.astNode) && n.astNode.$cstNode === n) byOffset.set(n.offset, n.astNode);
    }
    // A connection inside a module definition is the definition's (an instance only mirrors it).
    for (const c of this.diagramConnections) {
      if (c.span.file !== file) continue;
      const node = byOffset.get(c.span.offset);
      if (!node || node.steps.length !== 1) continue;
      const written: [Endpoint, Endpoint] = node.steps[0]!.op === '<-' ? [c.to, c.from] : [c.from, c.to];
      this.conns.push({ node, model: c, written });
    }
  }

  private walk(items: (ast.TopItem | ast.BodyItem)[], parent: string): void {
    for (const it of items) {
      if (!parent && ast.isModule(it) && this.defs.has(it.name)) {
        // The module's own body, under its name: `RadioLink.tx`.
        this.elems.set(it.name, { node: it as unknown as ast.Element, path: it.name, parent: '' });
        this.walk(it.body.items, it.name);
        continue;
      }
      if (!ast.isElement(it)) continue;
      const path = join(parent, it.name);
      this.elems.set(path, { node: it, path, parent });
      if (it.body) this.walk(it.body.items, path);
    }
  }

  element(path: string): ElemInfo {
    const e = this.elems.get(path);
    if (e) return e;
    const inside = [...this.elems.values()].find((x) => this.modules.has(x.node.kind) && path.startsWith(x.path + '.'));
    if (inside) throw new EditError(`\`${path}\` is part of module \`${inside.node.kind}\`; edit the module instead`);
    throw new EditError(`no element \`${path}\` in ${this.file}`);
  }

  connection(id: string): ConnInfo {
    const c = this.conns.find((x) => x.model.id === id);
    if (c) return c;
    if (this.diagramConnections.some((x) => x.id === id)) throw new EditError(`connection \`${id}\` is part of a module; edit the module instead`);
    throw new EditError(`no connection \`${id}\` in ${this.file}`);
  }

  isInstance(e: ElemInfo): boolean {
    return !this.defs.has(e.path) && this.modules.has(e.node.kind);
  }

  /** The module definition a path is in (or is), if any. */
  defOf(path: string): string | undefined {
    const first = path.split('.')[0]!;
    return this.defs.has(first) ? first : undefined;
  }

  /** The container a connection between two ends belongs in. */
  ownerOf(ends: [Endpoint, Endpoint]): string {
    return commonOwner(ends, this.defs);
  }

  /** A statement's span with the comments that belong to it (see the formatter's rule). */
  stmtRange(node: AstNode): { start: number; end: number } {
    const t = this.text;
    let start = node.$cstNode!.offset;
    let end = node.$cstNode!.end;
    const lineStart = start < 1 ? 0 : t.lastIndexOf('\n', start - 1) + 1;
    if (t.slice(lineStart, start).trim() === '') start = lineStart;
    while (start > 0) {
      const prevStart = start < 2 ? 0 : t.lastIndexOf('\n', start - 2) + 1;
      if (!this.isCommentLine(prevStart)) break;
      start = prevStart;
    }
    const eol = lineEnd(t, end);
    const rest = t.slice(end, eol);
    const restLead = rest.length - rest.trimStart().length;
    if (rest.trim() === '' || comments(this.doc).some((c) => c.offset === end + restLead)) end = Math.min(t.length, eol + 1);
    return { start, end };
  }

  /** Offsets of comment tokens, to tell comment lines from `#` inside a string. */
  private commentStarts?: Set<number>;

  /** Whether the line starting at `lineStart` holds only a comment. */
  isCommentLine(lineStart: number): boolean {
    this.commentStarts ??= new Set(comments(this.doc).map((c) => c.offset));
    const line = this.text.slice(lineStart, lineEnd(this.text, lineStart));
    const lead = line.length - line.trimStart().length;
    return line.trim() !== '' && this.commentStarts.has(lineStart + lead);
  }

  commentsIn(start: number, end: number): string[] {
    return comments(this.doc).filter((c) => c.offset >= start && c.offset < end).map((c) => c.text);
  }
}

/** Every comment of a parsed file, in order. */
export function comments(doc: ast.Document): { offset: number; text: string }[] {
  if (!doc.$cstNode) return [];
  return [...CstUtils.streamCst(doc.$cstNode)]
    .filter((n) => isLeafCstNode(n) && n.hidden && n.tokenType.name === 'COMMENT')
    .map((n) => ({ offset: n.offset, text: n.text.trimEnd() }));
}

// ====================================================================== text helpers

interface Splice {
  start: number;
  end: number;
  text: string;
}

function join(a: string, b: string): string {
  return a ? `${a}.${b}` : b;
}

function lineEnd(t: string, from: number): number {
  const i = t.indexOf('\n', from);
  return i < 0 ? t.length : i;
}

function splice(text: string, edits: Splice[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.end > sorted[i - 1]!.start) throw new EditError('internal: overlapping text edits');
  }
  return sorted.reduce((t, e) => t.slice(0, e.start) + e.text + t.slice(e.end), text);
}

/**
 * Where a new statement goes: before the closing brace of the container's body,
 * but above any comments that end the body (they stay last). A container
 * without a body gets one, on its own line so its trailing comment stays its own.
 */
function insertInto(idx: Index, parent: string, stmt: string, what: 'part' | 'attribute' | 'connection'): Splice[] {
  const t = idx.text;
  if (!parent) return [insertBefore(idx, t, t.length, stmt)];
  const p = idx.element(parent);
  if (what === 'part' && idx.isInstance(p)) throw new EditError(`\`${parent}\` is an instance of module \`${p.node.kind}\`; add parts to the module instead`);
  const cst = p.node.$cstNode!;
  if (p.node.body) {
    return [insertBefore(idx, t, p.node.body.$cstNode!.end - 1, stmt)];
  }
  // `a = k "A" # note` becomes `a = k "A" { stmt } # note`: the formatter keeps
  // the comment with `a` (trailing, or above it if the body spans lines).
  // A statement that may hold a comment goes on its own lines: the comment would swallow the `}`.
  return [{ start: cst.end, end: cst.end, text: stmt.includes('\n') || stmt.includes('#') ? ` {\n${stmt}\n}` : ` { ${stmt} }` }];
}

/**
 * Where to insert a statement before `at` (a closing brace, or the end of the
 * file): at the start of `at`'s line when only indentation precedes it, moved up
 * above any comment-only and blank lines directly before, so comments that end
 * a body or the file stay last. Returns the offset and whether it is a line start.
 */
function insertionPoint(idx: Index, t: string, at: number): { at: number; lineStart: boolean } {
  const lineStart = at < 1 ? 0 : t.lastIndexOf('\n', at - 1) + 1;
  if (t.slice(lineStart, at).trim() !== '') return { at, lineStart: false };
  let best = lineStart;
  let ls = lineStart;
  while (ls > 0) {
    const prevStart = ls < 2 ? 0 : t.lastIndexOf('\n', ls - 2) + 1;
    const line = t.slice(prevStart, ls - 1).trim();
    const isComment = idx.isCommentLine(prevStart);
    if (line !== '' && !isComment) break;
    if (isComment) best = prevStart;
    ls = prevStart;
  }
  return { at: best, lineStart: true };
}

function insertBefore(idx: Index, t: string, at: number, stmt: string): Splice {
  const p = insertionPoint(idx, t, at);
  return { start: p.at, end: p.at, text: p.lineStart ? `${stmt}\n` : `\n${stmt}\n` };
}

// ====================================================================== values

const ID = /^[A-Za-z_][A-Za-z0-9_]*(-[A-Za-z0-9_]+)*$/;
const PATH = /^[A-Za-z_][A-Za-z0-9_]*(-[A-Za-z0-9_]+)*(\.[A-Za-z_][A-Za-z0-9_]*(-[A-Za-z0-9_]+)*)*$/;

function checkId(id: string): void {
  if (!ID.test(id)) throw new EditError(`\`${id}\` is not a valid id: use letters, digits, \`_\` and inner \`-\`, starting with a letter or \`_\``);
}

function checkKind(kind: string): void {
  if (!PATH.test(kind)) throw new EditError(`\`${kind}\` is not a valid kind name`);
}

/** A DSL string literal. Control characters other than newline and tab cannot be written. */
export function quote(s: string): string {
  s = s.replace(/\r\n?/g, '\n');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s)) throw new EditError('text may not contain control characters other than newline and tab');
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"';
}

function valueText(v: AttrValue): string {
  if (typeof v === 'string') return quote(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new EditError('numbers must be finite');
    const s = String(v);
    return /e/i.test(s) ? v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : s;
  }
  if (Array.isArray(v)) return `[${v.map(valueText).join(', ')}]`;
  const entries = Object.entries(v);
  for (const [k] of entries) checkId(k);
  return entries.length ? `{ ${entries.map(([k, x]) => attrText(k, x)).join(' ')} }` : '{ }';
}

function attrText(key: string, v: AttrValue): string {
  // Tags are names, written bare as in the docs (`tags: [critical]`) when they can be.
  if (key === 'tags' && Array.isArray(v) && v.every((t) => typeof t === 'string' && ID.test(t))) return `tags: [${v.join(', ')}]`;
  // A relation is a word of the language, written bare (`relation: composition`, ADR-0026).
  if ((key === 'relation' || key === 'message' || key === 'page' || key === 'side') && typeof v === 'string' && ID.test(v)) return `${key}: ${v}`;
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? `${key} ${valueText(v)}` : `${key}: ${valueText(v)}`;
}

function splitKey(key: string): [string, string | undefined] {
  const parts = key.split('.');
  if (parts.length > 2 || !parts.every((p) => ID.test(p))) throw new EditError(`\`${key}\` is not a valid attribute key; use \`name\` or \`block.name\``);
  return [parts[0]!, parts[1]];
}

// ====================================================================== planning

function planEdit(idx: Index, op: EditOp): Plan {
  const none = { idDeltas: {}, dropped: [] };
  if ('path' in op && op.op !== 'deleteElement' && idx.defs.has(op.path)) throw new EditError(`\`${op.path}\` is the module itself; change its parts, or its name in the text`);
  switch (op.op) {
    case 'addElement': {
      checkId(op.id);
      checkKind(op.kind);
      const path = join(op.parent, op.id);
      if (idx.elems.has(path)) throw new EditError(`\`${path}\` already exists`);
      const stmt = `${op.id} = ${op.kind}${op.label !== undefined ? ' ' + quote(op.label) : ''}`;
      if (op.parent) idx.element(op.parent);
      return rewriteConnections(
        idx,
        (p) => p,
        (text) => {
          const idx2 = new Index(idx.file, text, idx.project);
          return splice(text, insertInto(idx2, op.parent, stmt, 'part'));
        },
        { idDeltas: {}, expect: { kind: 'addElement', path, op }, added: [path] },
      );
    }
    case 'paste':
      return paste(idx, op);
    case 'setLabel': {
      const e = idx.element(op.path);
      const lbl = GrammarUtils.findNodeForProperty(e.node.$cstNode, 'label');
      const kindNode = GrammarUtils.findNodeForProperty(e.node.$cstNode, 'kind')!;
      const edits: Splice[] =
        op.label === undefined
          ? lbl
            ? [{ start: kindNode.end, end: lbl.end, text: '' }]
            : []
          : lbl
            ? [{ start: lbl.offset, end: lbl.end, text: quote(op.label) }]
            : [{ start: kindNode.end, end: kindNode.end, text: ' ' + quote(op.label) }];
      return { text: splice(idx.text, edits), ...none, expect: { kind: 'element', path: op.path, field: 'label', value: op.label ?? e.node.name } };
    }
    case 'setKind': {
      checkKind(op.kind);
      const e = idx.element(op.path);
      const k = GrammarUtils.findNodeForProperty(e.node.$cstNode, 'kind')!;
      return { text: splice(idx.text, [{ start: k.offset, end: k.end, text: op.kind }]), ...none, expect: { kind: 'element', path: op.path, field: 'kind', value: op.kind, loose: true } };
    }
    case 'setAttribute':
      return setAttribute(idx, op.path, op.key, op.value);
    case 'rename':
    case 'move':
      return relocate(idx, op);
    case 'deleteElement':
      return deleteElement(idx, op.path);
    case 'connect': {
      for (const ep of [op.from, op.to]) idx.element(ep.path);
      if (idx.defOf(op.from.path) !== idx.defOf(op.to.path)) throw new EditError('a module is self-contained: connect its parts to each other or to its ports');
      const arrow = op.direction === 'both' ? '<->' : op.direction === 'none' ? '--' : '->';
      // Inside a module the connection goes in its body, its ends written from there.
      const owner = idx.defOf(op.from.path) ? idx.ownerOf([op.from, op.to]) : '';
      const rel = (e: Endpoint) => (owner ? endText(e).slice(owner.length + 1) : endText(e));
      if (op.relation !== undefined && !(RELATIONS as readonly string[]).includes(op.relation)) throw new EditError(`unknown relation \`${op.relation}\`; use one of ${RELATIONS.join(', ')}`);
      const stmt = `${rel(op.from)} ${arrow} ${rel(op.to)}${op.label !== undefined ? ' ' + quote(op.label) : ''}${op.relation ? ` { relation: ${op.relation} }` : ''}`;
      return {
        text: splice(idx.text, insertInto(idx, owner, stmt, 'connection')),
        ...none,
        expect: { kind: 'connect', sig: { from: op.from, to: op.to, direction: op.direction ?? 'forward', label: op.label, relation: op.relation } },
      };
    }
    case 'reconnect':
      return reconnect(idx, op);
    case 'setConnectionLabel': {
      const c = idx.connection(op.id);
      const lbl = GrammarUtils.findNodeForProperty(c.node.$cstNode, 'label');
      const lastEnd = GrammarUtils.findNodeForProperty(c.node.steps[0]!.$cstNode, 'to')!;
      const edits: Splice[] =
        op.label === undefined
          ? lbl
            ? [{ start: lastEnd.end, end: lbl.end, text: '' }]
            : []
          : lbl
            ? [{ start: lbl.offset, end: lbl.end, text: quote(op.label) }]
            : [{ start: lastEnd.end, end: lastEnd.end, text: ' ' + quote(op.label) }];
      return { text: splice(idx.text, edits), ...none, expect: { kind: 'connection', id: op.id, field: 'label', value: op.label } };
    }
    case 'setConnectionAttribute':
      return setConnectionAttribute(idx, op.id, op.key, op.value);
    case 'deleteConnection': {
      const c = idx.connection(op.id);
      const r = idx.stmtRange(c.node);
      return { text: splice(idx.text, [{ start: r.start, end: r.end, text: '' }]), idDeltas: {}, dropped: idx.commentsIn(r.start, r.end), expect: { kind: 'deleteConnection', id: op.id } };
    }
    case 'makeModule':
      return makeModule(idx, op);
    case 'addPort': {
      checkId(op.id);
      if (!idx.defs.has(op.module)) throw new EditError(`no module \`${op.module}\` in ${idx.file}`);
      const items = idx.element(op.module).node.body?.items ?? [];
      const ports = items.filter((it) => ast.isPort(it));
      if (idx.elems.has(join(op.module, op.id)) || ports.some((p) => p.name === op.id)) throw new EditError(`\`${op.id}\` is already used in module \`${op.module}\``);
      const stmt = `port ${op.id}${op.label !== undefined ? ' ' + quote(op.label) : ''}`;
      // With the other ports; without any, above the parts.
      const last = ports.at(-1);
      const first = items.find((it) => ast.isElement(it) || ast.isConnection(it));
      // Right under the last port's own line: a comment there stays its own, a blank line after it stays.
      const under = last && lineEnd(idx.text, last.$cstNode!.end);
      const at = first && idx.stmtRange(first).start;
      const edits: Splice[] =
        under !== undefined ? [{ start: under, end: under, text: `\n${stmt}` }] : at !== undefined ? [{ start: at, end: at, text: `${stmt}\n` }] : insertInto(idx, op.module, stmt, 'attribute');
      return { text: splice(idx.text, edits), ...none, expect: { kind: 'none' } };
    }
    case 'insertMessage': {
      const seq = sequenceOf(idx, op.at.owner);
      if (op.message !== undefined && !(MESSAGE_KINDS as readonly string[]).includes(op.message)) throw new EditError(`unknown message kind \`${op.message}\`; use one of ${MESSAGE_KINDS.join(', ')}`);
      for (const ep of [op.from, op.to]) idx.element(ep.path);
      const ref = (e: Endpoint) => (e.path.startsWith(seq + '.') ? endText(e).slice(seq.length + 1) : endText(e));
      const stmt = `${ref(op.from)} -> ${ref(op.to)}${op.label !== undefined ? ' ' + quote(op.label) : ''}${op.message && op.message !== 'call' ? ` { message: ${op.message} }` : ''}`;
      return {
        text: splice(idx.text, [atSpot(idx, op.at, stmt)]),
        ...none,
        expect: { kind: 'connect', sig: { from: op.from, to: op.to, direction: 'forward', label: op.label, ...(op.message && op.message !== 'call' ? { message: op.message } : {}) } },
      };
    }
    case 'moveMessage': {
      const c = idx.connection(op.id);
      sequenceOf(idx, c.model.owner);
      const seq = sequenceOf(idx, op.at.owner);
      if (sequenceOf(idx, c.model.owner) !== seq) throw new EditError('a message stays in its own sequence');
      if (op.at.before === op.id) return { text: idx.text, ...none, expect: { kind: 'remap', map: (p) => p } };
      const r = idx.stmtRange(c.node);
      const stmt = c.node.$cstNode!.text;
      return { text: splice(idx.text, [{ ...r, text: '' }, atSpot(idx, op.at, stmt, r)]), ...none, expect: { kind: 'remap', map: (p) => p } };
    }
    case 'wrapMessages': {
      checkId(op.name);
      if (!FRAGMENT_KINDS.has(op.kind)) throw new EditError(`\`${op.kind}\` is not a fragment; use one of ${[...FRAGMENT_KINDS].join(', ')}`);
      if (!op.ids.length) throw new EditError('wrap at least one message');
      const cs = op.ids.map((id) => idx.connection(id)).sort((a, b) => a.node.$cstNode!.offset - b.node.$cstNode!.offset);
      const owner = cs[0]!.model.owner;
      sequenceOf(idx, owner);
      if (cs.some((c) => c.model.owner !== owner)) throw new EditError('the messages to wrap must be in the same part of the sequence');
      const ranges = cs.map((c) => idx.stmtRange(c.node));
      for (let i = 1; i < ranges.length; i++) if (idx.text.slice(ranges[i - 1]!.end, ranges[i]!.start).trim() !== '') throw new EditError('the messages to wrap must follow each other');
      const path = join(owner, op.name);
      if (idx.elems.has(path)) throw new EditError(`\`${op.name}\` is already used here`);
      const body = cs.map((c) => c.node.$cstNode!.text).join('\n');
      const lbl = op.label !== undefined ? ' ' + quote(op.label) : '';
      const block = op.kind === 'alt' || op.kind === 'par' ? `${op.name} = ${op.kind} {\ncase1 = case${lbl} {\n${body}\n}\n}\n` : `${op.name} = ${op.kind}${lbl} {\n${body}\n}\n`;
      return { text: splice(idx.text, [{ start: ranges[0]!.start, end: ranges[ranges.length - 1]!.end, text: block }]), ...none, expect: { kind: 'paste', roots: [path] } };
    }
    case 'moveParticipant': {
      const el = idx.element(op.path);
      const seq = el.parent;
      // Written in the sequence itself, or in a group of it.
      const fragment = (p: string) => FRAGMENT_KINDS.has(idx.allElements.find((e) => e.path === p)?.kind ?? '');
      if (!seq || fragment(seq) || !idx.allElements.some((e) => e.kind === 'sequence' && (e.path === seq || seq.startsWith(e.path + '.')))) throw new EditError(`\`${op.path}\` is not a participant of a sequence`);
      if (op.before === op.path) return { text: idx.text, ...none, expect: { kind: 'remap', map: (p) => p } };
      const r = idx.stmtRange(el.node);
      const stmt = el.node.$cstNode!.text;
      let at: number;
      if (op.before) {
        const b = idx.element(op.before);
        if (b.parent !== seq) throw new EditError(`\`${op.before}\` is not beside \`${op.path}\` in the sequence`);
        at = idx.stmtRange(b.node).start;
      } else {
        // After the last participant: right after its statement.
        const parts = [...idx.elems.values()].filter((e) => e.parent === seq && e.path !== op.path && !FRAGMENT_KINDS.has(e.node.kind) && e.node.kind !== 'note');
        const last = parts.sort((a, b) => b.node.$cstNode!.offset - a.node.$cstNode!.offset)[0];
        if (!last) return { text: idx.text, ...none, expect: { kind: 'remap', map: (p) => p } };
        at = idx.stmtRange(last.node).end;
      }
      if (at >= r.start && at <= r.end) return { text: idx.text, ...none, expect: { kind: 'remap', map: (p) => p } };
      return { text: splice(idx.text, [{ ...r, text: '' }, { start: at, end: at, text: `${stmt}\n` }]), ...none, expect: { kind: 'remap', map: (p) => p } };
    }
    case 'addNote': {
      checkId(op.id);
      const seq = sequenceOf(idx, op.at.owner);
      const ons = typeof op.on === 'string' ? [op.on] : op.on;
      if (!ons.length) throw new EditError('a note is linked to at least one participant');
      for (const p of ons) idx.element(p);
      const path = join(op.at.owner, op.id);
      if (idx.elems.has(path)) throw new EditError(`\`${op.id}\` is already used here`);
      return { text: splice(idx.text, [atSpot(idx, op.at, [`${op.id} = note ${quote(op.label)}`, ...noteLinks(op.id, ons, seq)].join('\n'))]), ...none, expect: { kind: 'paste', roots: [path] } };
    }
    case 'placeNote': {
      const el = idx.element(op.path);
      if (el.node.kind !== 'note') throw new EditError(`\`${op.path}\` is not a note`);
      const seq = sequenceOf(idx, el.parent);
      if (!op.on.length) throw new EditError('a note is linked to at least one participant');
      for (const p of op.on) idx.element(p);
      if (op.side !== undefined && !(NOTE_SIDES as readonly string[]).includes(op.side)) throw new EditError(`unknown side \`${op.side}\`; use one of ${NOTE_SIDES.join(', ')}`);
      // Beside one participant is a side, its right unless said; over several needs none.
      const side = op.on.length > 1 || op.side === 'right' ? undefined : op.side;
      const old = idx.conns.filter((c) => c.model.from.path === op.path || c.model.to.path === op.path);
      if (old.some((c) => c.node.steps.length > 1)) throw new EditError('the note is linked in a chain of connections; write one line for each first');
      const cuts = old.map((c) => ({ ...idx.stmtRange(c.node), text: '' }));
      const at = idx.stmtRange(el.node).end;
      const text = noteLinks(op.path.split('.').pop()!, op.on, seq).join('\n') + '\n';
      // The links stand right under the note; one already there makes way for them at the same place.
      const under = cuts.find((c) => c.start === at);
      const links = under ? cuts.map((c) => (c === under ? { ...c, text } : c)) : [...cuts, { start: at, end: at, text }];
      const items = el.node.body?.items ?? [];
      const body = el.node.body?.$cstNode;
      // A body that held only the side goes with it.
      const emptied = side === undefined && body && items.length === 1 && ast.isAttribute(items[0]!) && items[0]!.key === 'side' && !idx.commentsIn(body.offset, body.end).length;
      const attr = emptied ? [{ start: body.offset, end: body.end, text: '' }] : setInBlock(idx, items.filter(ast.isAttribute), 'side', side, (stmt) => insertInto(idx, op.path, stmt, 'attribute'), (a) => (ast.isBlock(a.value) ? a.value : undefined));
      return { text: splice(idx.text, [...attr, ...links]), idDeltas: {}, dropped: droppedBy(idx, cuts), expect: { kind: 'note', path: op.path, side } };
    }
    case 'insertFragment': {
      checkId(op.name);
      if (!FRAGMENT_KINDS.has(op.kind)) throw new EditError(`\`${op.kind}\` is not a fragment; use one of ${[...FRAGMENT_KINDS].join(', ')}`);
      sequenceOf(idx, op.at.owner);
      const path = join(op.at.owner, op.name);
      if (idx.elems.has(path)) throw new EditError(`\`${op.name}\` is already used here`);
      const lbl = op.label !== undefined ? ' ' + quote(op.label) : '';
      const block = op.kind === 'alt' || op.kind === 'par' ? `${op.name} = ${op.kind} {\ncase1 = case${lbl} {\n}\n}` : `${op.name} = ${op.kind}${lbl} {\n}`;
      return { text: splice(idx.text, [atSpot(idx, op.at, block)]), ...none, expect: { kind: 'paste', roots: [path] } };
    }
  }
}

/** The sequence a body belongs to: the body itself, or the sequence around it (ADR-0027). */
function sequenceOf(idx: Index, owner: string): string {
  const seq = sequenceAround(idx, owner);
  if (seq) return seq;
  throw new EditError(`\`${owner || 'the top level'}\` is not inside a sequence`);
}

/** The sequence a body is, or lies in. */
function sequenceAround(idx: Index, owner: string): string | undefined {
  for (let p = owner; p; p = p.includes('.') ? p.slice(0, p.lastIndexOf('.')) : '') if (idx.allElements.find((e) => e.path === p)?.kind === 'sequence') return p;
  return undefined;
}

/** The lines that link a note to its participants, written from inside the sequence. */
function noteLinks(id: string, on: string[], seq: string): string[] {
  return on.map((p) => `${id} -- ${p.startsWith(seq + '.') ? p.slice(seq.length + 1) : p}`);
}

/** Where a statement goes at a place in time: on its own line before `before`, or at the end of the body. */
function atSpot(idx: Index, at: SequenceSpot, stmt: string, skip?: { start: number; end: number }): Splice {
  if (!at.before) return insertInto(idx, at.owner, stmt, 'connection')[0]!;
  const c = idx.conns.find((x) => x.model.id === at.before);
  const node = c ? c.node : idx.element(at.before).node;
  const start = idx.stmtRange(node).start;
  // A statement moved down past its own place: insert after the removed range, never inside it.
  const where = skip && start >= skip.start && start < skip.end ? skip.end : start;
  return { start: where, end: where, text: `${stmt}\n` };
}

function endText(e: Endpoint): string {
  return e.port ? `${e.path}.${e.port}` : e.path;
}

/** Sets or removes `key` (or `block.key`) in a body or block. */
function setInBlock(
  idx: Index,
  entries: ast.Attribute[],
  key: string,
  value: AttrValue | undefined,
  insert: (stmt: string) => Splice[],
  blockOf: (a: ast.Attribute) => ast.Block | undefined,
): Splice[] {
  const [k1, k2] = splitKey(key);
  // A key written twice is an error, but the model merges the copies: the new
  // value goes into the first copy and the key is removed from the others.
  const same = entries.filter((x) => x.key === k1);
  const cut = (n: AstNode): Splice => ({ ...rangeOfEntry(idx, n), text: '' });
  if (!k2) {
    if (!same.length) return value === undefined ? [] : insert(attrText(k1, value));
    const [first, ...rest] = same;
    return [{ ...rangeOfEntry(idx, first!), text: value === undefined ? '' : attrText(k1, value) }, ...rest.map(cut)];
  }
  const blocks = same.map((x) => {
    const b = blockOf(x);
    if (!b) throw new EditError(`\`${k1}\` is not a block, so \`${key}\` cannot be set`);
    return b;
  });
  if (!blocks.length) return value === undefined ? [] : insert(attrText(k1, { [k2]: value }));
  const hits = blocks.flatMap((b) => b.entries.filter((x) => x.key === k2));
  const edits = hits.map(cut);
  if (value === undefined) return edits;
  if (hits.length) return [{ ...rangeOfEntry(idx, hits[0]!), text: attrText(k2, value) }, ...edits.slice(1)];
  const close = blocks[0]!.$cstNode!.end - 1;
  return [{ start: close, end: close, text: ` ${attrText(k2, value)} ` }];
}

/** Comments inside replaced text (e.g. in a list) go with it. */
function droppedBy(idx: Index, edits: Splice[]): string[] {
  return edits.flatMap((e) => (e.end > e.start ? idx.commentsIn(e.start, e.end) : []));
}

/** An attribute's own text, with its trailing `,` if any, but not its comments. */
function rangeOfEntry(_idx: Index, a: AstNode): { start: number; end: number } {
  const cst = a.$cstNode!;
  return { start: cst.offset, end: cst.end };
}

/**
 * Removing the last key of a block (`style.fill` from `style { fill: "#eef" }`)
 * removes the whole attribute: an empty `style { }` would be noise. Returns the
 * key to remove instead, unless a comment inside would go with it.
 */
function emptiedKey(idx: Index, entries: ast.Attribute[], key: string, value: AttrValue | undefined): string {
  const [k1, k2] = splitKey(key);
  if (value !== undefined || !k2) return key;
  const same = entries.filter((x) => x.key === k1);
  const block = same.length === 1 && ast.isBlock(same[0]!.value) ? same[0]!.value : undefined;
  if (!block || !block.entries.every((x) => x.key === k2)) return key;
  const cst = same[0]!.$cstNode!;
  return idx.commentsIn(cst.offset, cst.end).length ? key : k1;
}

function setAttribute(idx: Index, path: string, key: string, value: AttrValue | undefined): Plan {
  const isBlock = (a: ast.Attribute) => (ast.isBlock(a.value) ? a.value : undefined);
  if (!path) {
    const entries = idx.doc.items.filter(ast.isAttribute);
    const edits = setInBlock(idx, entries, key, value, (stmt) => insertInto(idx, '', stmt, 'attribute'), isBlock);
    return { text: splice(idx.text, edits), idDeltas: {}, dropped: droppedBy(idx, edits), expect: { kind: 'diagram', field: key, value } };
  }
  const e = idx.element(path);
  const entries = (e.node.body?.items ?? []).filter(ast.isAttribute);
  key = emptiedKey(idx, entries, key, value);
  // Removing the only thing in a body removes the body: `x = k "X" {}` would be noise.
  const body = e.node.body;
  if (value === undefined && body && body.items.length === 1 && entries[0]?.key === key) {
    const cst = body.$cstNode!;
    if (!idx.commentsIn(cst.offset, cst.end).length) {
      let start = cst.offset;
      while (start > 0 && /[ \t]/.test(idx.text[start - 1]!)) start--;
      return { text: splice(idx.text, [{ start, end: cst.end, text: '' }]), idDeltas: {}, dropped: [], expect: { kind: 'element', path, field: key, value, loose: key === 'collapsed' } };
    }
  }
  const edits = setInBlock(idx, entries, key, value, (stmt) => insertInto(idx, path, stmt, 'attribute'), isBlock);
  return { text: splice(idx.text, edits), idDeltas: {}, dropped: droppedBy(idx, edits), expect: { kind: 'element', path, field: key, value, loose: key === 'collapsed' && value === undefined } };
}

function setConnectionAttribute(idx: Index, id: string, key: string, value: AttrValue | undefined): Plan {
  const c = idx.connection(id);
  const entries = c.node.body?.entries ?? [];
  key = emptiedKey(idx, entries, key, value);
  // Removing the only thing in a connection's body removes the body.
  const body = c.node.body;
  if (value === undefined && body && entries.length === 1 && entries[0]!.key === key) {
    const cst = body.$cstNode!;
    if (!idx.commentsIn(cst.offset, cst.end).length) {
      let start = cst.offset;
      while (start > 0 && /[ \t]/.test(idx.text[start - 1]!)) start--;
      return { text: splice(idx.text, [{ start, end: cst.end, text: '' }]), idDeltas: {}, dropped: [], expect: { kind: 'connection', id, field: key, value } };
    }
  }
  const insert = (stmt: string): Splice[] => {
    if (c.node.body) {
      const close = c.node.body.$cstNode!.end - 1;
      return [{ start: close, end: close, text: ` ${stmt} ` }];
    }
    const end = c.node.$cstNode!.end;
    return [{ start: end, end, text: ` { ${stmt} }` }];
  };
  const edits = setInBlock(idx, entries, key, value, insert, (a) => (ast.isBlock(a.value) ? a.value : undefined));
  return { text: splice(idx.text, edits), idDeltas: {}, dropped: droppedBy(idx, edits), expect: { kind: 'connection', id, field: key, value } };
}

/** Where a module is placed, project-wide: instances as written, not their copies inside other instances. */
export function placementsOf(project: Project, module: string): { label: string; file: string }[] {
  return project.diagrams.flatMap((d) => {
    const whole = withDefinitions(d);
    const mirror = mirrored(whole);
    return [...walkElements(whole.elements)].filter((e) => e.instanceOf === module && !mirror.path(e.path)).map((e) => ({ label: e.label, file: d.file }));
  });
}

function deleteElement(idx: Index, path: string): Plan {
  const el = idx.element(path);
  if (idx.defs.has(path)) {
    // A module goes only when nothing places it: its instances would be left without a kind.
    const uses = placementsOf(idx.project, path);
    if (uses.length) {
      const shown = uses.slice(0, 3).map((u) => `"${u.label}" in ${u.file}`).join(', ');
      const more = uses.length > 3 ? ` and ${uses.length - 3} more` : '';
      throw new EditError(`module \`${path}\` is still placed as ${shown}${more}; delete ${uses.length === 1 ? 'it' : 'them'} first`);
    }
  }
  const inside = (p: string) => p === path || p.startsWith(path + '.');
  const r = idx.stmtRange(el.node);
  const edits: Splice[] = [{ start: r.start, end: r.end, text: '' }];
  const dropped = idx.commentsIn(r.start, r.end);
  for (const c of idx.conns) {
    if (!inside(c.model.from.path) && !inside(c.model.to.path)) continue;
    const cr = idx.stmtRange(c.node);
    if (cr.start >= r.start && cr.end <= r.end) continue;
    edits.push({ start: cr.start, end: cr.end, text: '' });
    dropped.push(...idx.commentsIn(cr.start, cr.end));
  }
  const idDeltas: Record<string, null> = {};
  for (const e of idx.allElements) if (inside(e.path)) idDeltas[e.path] = null;
  return { text: splice(idx.text, edits), idDeltas, dropped, expect: { kind: 'deleteElement', path } };
}

/**
 * Rename and move. Every path under `path` maps to a new one; connections whose
 * endpoint text changes are rewritten in place when they stay in their
 * container, otherwise cut out and re-inserted into the container that holds
 * both their ends once the element has moved.
 */
function relocate(idx: Index, op: Extract<EditOp, { op: 'rename' } | { op: 'move' }>): Plan {
  const el = idx.element(op.path);
  const newParent = op.op === 'move' ? op.parent : el.parent;
  const newId = op.op === 'rename' ? op.id : el.node.name;
  checkId(newId);
  if (newParent) idx.element(newParent);
  if (newParent === op.path || newParent.startsWith(op.path + '.')) throw new EditError(`cannot move \`${op.path}\` into itself`);
  const newPath = join(newParent, newId);
  if (newPath === op.path) return { text: idx.text, idDeltas: {}, dropped: [], expect: { kind: 'none' } };
  if (idx.defOf(op.path) !== idx.defOf(newPath)) throw new EditError('a module is self-contained: its parts stay inside it');
  if (idx.elems.has(newPath)) throw new EditError(`\`${newPath}\` already exists`);
  if (op.op === 'move' && newParent && idx.isInstance(idx.element(newParent))) {
    throw new EditError(`\`${newParent}\` is an instance of module \`${idx.element(newParent).node.kind}\`; it cannot contain other elements`);
  }

  const map = (p: string) => (p === op.path ? newPath : p.startsWith(op.path + '.') ? newPath + p.slice(op.path.length) : p);
  const idDeltas: Record<string, string> = {};
  for (const e of idx.allElements) if (map(e.path) !== e.path) idDeltas[e.path] = map(e.path);

  return rewriteConnections(idx, map, (text) => {
    // The structural change itself, on the text with connections already rewritten.
    const idx2 = new Index(idx.file, text, idx.project);
    const el2 = idx2.element(op.path);
    if (op.op === 'rename') {
      const nameNode = GrammarUtils.findNodeForProperty(el2.node.$cstNode, 'name')!;
      return splice(text, [{ start: nameNode.offset, end: nameNode.end, text: newId }]);
    }
    const r = idx2.stmtRange(el2.node);
    const stmt = text.slice(r.start, r.end).trim();
    return splice(text, [{ start: r.start, end: r.end, text: '' }, ...insertInto(idx2, newParent, stmt, 'part')]);
  }, {
    idDeltas,
    // An element without a label shows its id, so its label follows a rename.
    expect: { kind: 'remap', map, ...(op.op === 'rename' && el.node.label === undefined ? { relabel: { path: newPath, label: newId } } : {}) },
  });
}

function reconnect(idx: Index, op: Extract<EditOp, { op: 'reconnect' }>): Plan {
  const c = idx.connection(op.id);
  for (const ep of [op.from, op.to]) if (ep) idx.element(ep.path);
  const from = op.from ?? c.model.from;
  const to = op.to ?? c.model.to;
  if (idx.defOf(from.path) !== idx.defOf(to.path)) throw new EditError('a module is self-contained: connect its parts to each other or to its ports');
  return rewriteConnections(
    idx,
    (p) => p,
    (t) => t,
    { idDeltas: {}, expect: { kind: 'reconnect', id: op.id, from, to } },
     (ci) => (ci === c ? (c.node.steps[0]!.op === '<-' ? [to, from] : [from, to]) : undefined),
  );
}

const MARK = ['\u0001A\u0001', '\u0001B\u0001'] as const;

/**
 * Make module: the element's parts and the connections between them move into
 * `module name "Label" { }` at the end of the file, and the element becomes its
 * instance (keeping its id, label and attributes). A connection crossing the
 * border is split at a new port: the inside half goes in the module, the
 * outside half ends on the instance's port.
 */
function makeModule(idx: Index, op: Extract<EditOp, { op: 'makeModule' }>): Plan {
  const el = idx.element(op.path);
  checkId(op.name);
  if (idx.isInstance(el)) throw new EditError(`\`${op.path}\` is already an instance of module \`${el.node.kind}\``);
  if (idx.project.kinds[op.name] || idx.modules.has(op.name)) throw new EditError(`\`${op.name}\` is already a kind or module name`);
  const path = op.path;
  const inside = (p: string) => p.startsWith(path + '.');
  const rel = (e: Endpoint) => endText(e).slice(path.length + 1);
  const range = idx.stmtRange(el.node);
  const info = new Map(idx.diagramElements.map((e) => [e.path, e]));

  // Module-wide names: the parts at its top level and the ports added so far.
  const taken = new Set(idx.diagramElements.filter((e) => e.path.startsWith(path + '.') && !e.path.slice(path.length + 1).includes('.')).map((e) => e.id));
  const ports = new Map<string, string>(); // key (inner end + arrow side) -> port id
  const portStmts: string[] = [];
  const portOf = (inner: Endpoint, side: string): string => {
    const key = `${endText(inner)}|${side}`;
    let id = ports.get(key);
    if (!id) {
      const base = `${(inner.port ?? inner.path.split('.').pop()!).replace(/-/g, '_')}_${side}`;
      id = base;
      for (let i = 2; taken.has(id); i++) id = `${base}${i}`;
      taken.add(id);
      ports.set(key, id);
      const label = inner.port ? info.get(inner.path)?.ports.find((p) => p.id === inner.port)?.label : info.get(inner.path)?.label;
      portStmts.push(`port ${id}${label ? ' ' + quote(label) : ''}`);
    }
    return id;
  };

  const cuts: Splice[] = [];
  const innerStmts: string[] = [];
  const outer: { piece: string; ends: [Endpoint, Endpoint] }[] = [];
  const inner = new Set<string>();
  const rewired = new Map<string, [Endpoint, Endpoint]>();
  for (const c of idx.conns) {
    const ins = c.written.map((e) => inside(e.path));
    const r = idx.stmtRange(c.node);
    const textInside = r.start >= range.start && r.end <= range.end;
    if (!ins[0] && !ins[1] && !textInside) continue;
    cuts.push({ start: r.start, end: r.end, text: '' });
    const refNodes = [GrammarUtils.findNodeForProperty(c.node.$cstNode, 'from')!, GrammarUtils.findNodeForProperty(c.node.steps[0]!.$cstNode, 'to')!];
    const local = refNodes.map((n, i) => ({ start: n.offset - r.start, end: n.end - r.start, text: MARK[i]! }));
    const piece = splice(idx.text.slice(r.start, r.end), local).trim();
    if (ins[0] && ins[1]) {
      // Between two parts: into the module, as written.
      inner.add(c.model.id);
      innerStmts.push(piece.replace(MARK[0], rel(c.written[0])).replace(MARK[1], rel(c.written[1])));
    } else if (ins[0] || ins[1]) {
      // Across the border: split at a port.
      const i = ins[0] ? 0 : 1;
      const arrow = c.node.steps[0]!.op;
      const into = (arrow === '->' && i === 1) || (arrow === '<-' && i === 0);
      const outOf = (arrow === '->' && i === 0) || (arrow === '<-' && i === 1);
      const port = portOf(c.written[i]!, into ? 'in' : outOf ? 'out' : 'io');
      const halves = [port, port];
      halves[i] = rel(c.written[i]!);
      innerStmts.push(`${halves[0]} ${arrow} ${halves[1]}`);
      const ends = [...c.written] as [Endpoint, Endpoint];
      ends[i] = { path, port };
      outer.push({ piece, ends });
      const m: [Endpoint, Endpoint] = arrow === '<-' ? [ends[1], ends[0]] : ends;
      rewired.set(c.model.id, m);
    } else {
      // Written inside but between outside elements: to where both ends are.
      outer.push({ piece, ends: [...c.written] as [Endpoint, Endpoint] });
    }
  }
  let text = splice(idx.text, cuts);

  // The element's parts leave its body; its kind becomes the module.
  const idx2 = new Index(idx.file, text, idx.project);
  const el2 = idx2.element(path);
  const parts = (el2.node.body?.items ?? []).filter((it) => ast.isElement(it) || ast.isPort(it));
  const partEdits: Splice[] = parts.map((it) => ({ ...idx2.stmtRange(it), text: '' }));
  const partText = parts.map((it) => {
    const r = idx2.stmtRange(it);
    return text.slice(r.start, r.end).trim();
  });
  const kindNode = GrammarUtils.findNodeForProperty(el2.node.$cstNode, 'kind')!;
  partEdits.push({ start: kindNode.offset, end: kindNode.end, text: op.name });
  text = splice(text, partEdits);

  // The outside halves, where both their ends are.
  if (outer.length) {
    const idx3 = new Index(idx.file, text, idx.project);
    const edits: Splice[] = [];
    for (const { piece, ends } of outer) {
      const owner = idx3.ownerOf(ends);
      const r = ends.map((e) => endText(e)).map((a) => (owner ? a.slice(owner.length + 1) : a));
      edits.push(...insertInto(idx3, owner, piece.replace(MARK[0], r[0]!).replace(MARK[1], r[1]!), 'connection'));
    }
    text = splice(text, edits);
  }

  const label = el.node.label !== undefined ? ' ' + quote(el.node.label) : ` ${quote(el.node.name)}`;
  const body = [...portStmts, ...partText, ...innerStmts].join('\n');
  text = `${text.trimEnd()}\n\nmodule ${op.name}${label} {${body ? `\n${body}\n` : ' '}}\n`;
  return { text, idDeltas: {}, dropped: [], expect: { kind: 'makeModule', path, name: op.name, inner, rewired } };
}

/**
 * Phase 1 rewrites connections affected by `map` (or by `override`); phase 2
 * is `structural`; phase 3 re-inserts the connections that had to leave their
 * container, into the container holding both their ends.
 */
function rewriteConnections(
  idx: Index,
  map: (p: string) => string,
  structural: (text: string) => string,
  rest: { idDeltas: Record<string, string>; expect: Expectation; added?: string[] },
  override?: (c: ConnInfo) => [Endpoint, Endpoint] | undefined,
): Plan {
  // Element paths once the edit is done: to find absolute ends that a new or
  // moved element would shadow.
  const paths = new Set(idx.diagramElements.map((e) => map(e.path)));
  for (const a of rest.added ?? []) paths.add(a);
  const shadowed = (abs: string, owner: string) => {
    const first = abs.split('.')[0]!;
    for (let s = owner; s; s = s.includes('.') ? s.slice(0, s.lastIndexOf('.')) : '') if (paths.has(`${s}.${first}`)) return true;
    return false;
  };
  const p1: Splice[] = [];
  const pending: { piece: string; ends: [Endpoint, Endpoint] }[] = [];
  for (const c of idx.conns) {
    const ends = (override?.(c) ?? c.written.map((e) => ({ ...e, path: map(e.path) }))) as [Endpoint, Endpoint];
    const owner = map(c.model.owner);
    const refNodes = [GrammarUtils.findNodeForProperty(c.node.$cstNode, 'from')!, GrammarUtils.findNodeForProperty(c.node.steps[0]!.$cstNode, 'to')!];
    const abs = ends.map(endText);
    const under = (a: string) => !!owner && a.startsWith(owner + '.');
    // A named connection keeps its container (its id depends on it) and writes
    // ends outside it as absolute paths, unless an element now shadows one: then
    // it moves to the container holding both its ends.
    const blocked = !!c.node.name && abs.some((a) => !under(a) && shadowed(a, owner));
    const same = ends.every((e, i) => endText(e) === endText(c.written[i]!)) && owner === c.model.owner;
    if (same && !blocked) continue;
    // In a sequence the place of a message is its time (ADR-0027): it stays there, whatever becomes of its ends.
    const seq = !blocked && sequenceAround(idx, c.model.owner);
    if (seq) {
      const top = map(seq);
      const near = (a: string) => {
        if (under(a)) return a.slice(owner.length + 1);
        const short = a.startsWith(top + '.') ? a.slice(top.length + 1) : a;
        // A nearer body with a part of that name would take it.
        for (let p = c.model.owner; p !== seq; p = p.slice(0, p.lastIndexOf('.'))) if (idx.elems.has(join(p, short.split('.')[0]!))) return a;
        return short;
      };
      refNodes.forEach((n, i) => {
        if (n.text !== near(abs[i]!)) p1.push({ start: n.offset, end: n.end, text: near(abs[i]!) });
      });
      continue;
    }
    if (!blocked && (c.node.name || owner === idx.ownerOf(ends))) {
      const rel = abs.map((a) => (under(a) ? a.slice(owner.length + 1) : a));
      refNodes.forEach((n, i) => {
        if (n.text !== rel[i]) p1.push({ start: n.offset, end: n.end, text: rel[i]! });
      });
      continue;
    }
    const r = idx.stmtRange(c.node);
    const local = refNodes.map((n, i) => ({ start: n.offset - r.start, end: n.end - r.start, text: MARK[i]! }));
    pending.push({ piece: splice(idx.text.slice(r.start, r.end), local).trim(), ends });
    p1.push({ start: r.start, end: r.end, text: '' });
  }
  let text = structural(splice(idx.text, p1));
  if (pending.length) {
    const idx3 = new Index(idx.file, text, idx.project);
    const edits: Splice[] = [];
    for (const { piece, ends } of pending) {
      const owner = idx.ownerOf(ends);
      const rel = ends.map((e) => endText(e)).map((a) => (owner ? a.slice(owner.length + 1) : a));
      edits.push(...insertInto(idx3, owner, piece.replace(MARK[0], rel[0]!).replace(MARK[1], rel[1]!), 'connection'));
    }
    text = splice(text, edits);
  }
  return { text, idDeltas: rest.idDeltas, dropped: [], expect: rest.expect };
}

// ====================================================================== copy and paste

/** The selected elements as DSL text, for `paste`. */
export type CopyResult = { ok: true; text: string; roots: Record<string, string> } | EditFailure;

/**
 * Copies elements of `file` as DSL text that `paste` takes: each element with
 * its parts, comments and style, then the connections between the copied
 * elements that their own text does not hold, written from the top of the
 * text. `roots` maps each copied path to its top-level id in the text (two
 * copied elements with the same id get distinct ones). Parts of a copied
 * element are left out of `paths`'s roots; module definitions and parts of
 * instances cannot be copied.
 */
export function copyElements(project: ProjectInput, file: string, paths: string[]): CopyResult {
  try {
    return copyOnce(project, file, paths);
  } catch (e) {
    if (e instanceof EditError) return fail(e.message);
    throw e;
  }
}

function copyOnce(project: ProjectInput, file: string, paths: string[]): CopyResult {
  const src = project.files.find((f) => f.file === file);
  if (!src) return fail(`no file \`${file}\` in the project`);
  const norm = formatText(file, src.text);
  if (norm.error) return fail(norm.error);
  const idx = new Index(file, norm.text!, build(project, file, norm.text!));
  const picked = [...new Set(paths)].map((p) => {
    if (idx.defs.has(p)) throw new EditError(`\`${p}\` is a module definition; copy an instance or its parts`);
    return idx.element(p);
  });
  const under = (p: string, r: string) => p === r || p.startsWith(r + '.');
  const roots = picked
    .filter((e) => !picked.some((o) => o !== e && under(e.path, o.path)))
    .sort((a, b) => a.node.$cstNode!.offset - b.node.$cstNode!.offset);
  if (!roots.length) return fail('nothing to copy');
  const ids = new Map<string, string>();
  const used = new Set<string>();
  for (const r of roots) {
    const id = freeId(r.node.name, used);
    used.add(id);
    ids.set(r.path, id);
  }
  const pieces: string[] = [];
  const ranges: { start: number; end: number }[] = [];
  for (const r of roots) {
    const range = idx.stmtRange(r.node);
    ranges.push(range);
    const name = GrammarUtils.findNodeForProperty(r.node.$cstNode, 'name')!;
    const local = [{ start: name.offset - range.start, end: name.end - range.start, text: ids.get(r.path)! }];
    pieces.push(dedent(splice(idx.text.slice(range.start, range.end), local)));
  }
  const rootOf = (e: Endpoint) => roots.find((r) => under(e.path, r.path));
  const rel = (e: Endpoint) => {
    const r = rootOf(e)!;
    return endText({ ...e, path: ids.get(r.path)! + e.path.slice(r.path.length) });
  };
  const inside = (offset: number) => ranges.some((g) => offset >= g.start && offset < g.end);
  const conns: string[] = [];
  for (const c of idx.diagramConnections) {
    if (c.span.file !== file || inside(c.span.offset) || !rootOf(c.from) || !rootOf(c.to)) continue;
    const info = idx.conns.find((x) => x.model.id === c.id);
    if (info) {
      const range = idx.stmtRange(info.node);
      const refs = [GrammarUtils.findNodeForProperty(info.node.$cstNode, 'from')!, GrammarUtils.findNodeForProperty(info.node.steps[0]!.$cstNode, 'to')!];
      const local = refs.map((n, i) => ({ start: n.offset - range.start, end: n.end - range.start, text: rel(info.written[i]!) }));
      conns.push(dedent(splice(idx.text.slice(range.start, range.end), local)));
    } else {
      // One step of a chain (`a -> b -> c`): written on its own.
      conns.push(connectionText(c, rel(c.from), rel(c.to)));
    }
  }
  const text = [...pieces, ...conns].join('\n');
  const out = formatText('clipboard.abs', text);
  return { ok: true, text: out.text ?? text, roots: Object.fromEntries(ids) };
}

/** `id`, or `id_2`, `id_3`… when `id` is taken. */
function freeId(id: string, taken: Set<string>): string {
  if (!taken.has(id)) return id;
  const base = id.replace(/_\d+$/, '');
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}

/** Removes the indentation all non-blank lines share. */
function dedent(t: string): string {
  const lines = t.replace(/\s+$/, '').split('\n');
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return lines.map((l) => l.slice(Math.min(pad, l.length - l.trimStart().length))).join('\n');
}

function connectionText(c: Connection, from: string, to: string): string {
  const arrow = c.direction === 'both' ? '<->' : c.direction === 'none' ? '--' : '->';
  const attrs: string[] = [];
  if (c.type !== undefined) attrs.push(attrText('type', c.type));
  if (c.description !== undefined) attrs.push(attrText('description', c.description));
  if (c.tags.length) attrs.push(attrText('tags', c.tags));
  if (Object.keys(c.style).length) attrs.push(attrText('style', c.style));
  if (Object.keys(c.metadata).length) attrs.push(attrText('metadata', c.metadata));
  return `${from} ${arrow} ${to}${c.label !== undefined ? ' ' + quote(c.label) : ''}${attrs.length ? ` { ${attrs.join(' ')} }` : ''}`;
}

function paste(idx: Index, op: Extract<EditOp, { op: 'paste' }>): Plan {
  const pf = parseFile('clipboard.abs', op.text);
  if (pf.diagnostics.length) throw new EditError(`the pasted text is not valid: ${pf.diagnostics[0]!.message}`);
  const items = pf.ast.items;
  if (!items.length) throw new EditError('nothing to paste');
  for (const it of items) if (!ast.isElement(it) && !ast.isConnection(it)) throw new EditError('only elements and connections can be pasted');
  if (op.parent) {
    const p = idx.element(op.parent);
    if (idx.isInstance(p)) throw new EditError(`\`${op.parent}\` is an instance of module \`${p.node.kind}\`; paste into the module instead`);
  }
  const taken = new Set([...idx.elems.values()].filter((e) => e.parent === op.parent).map((e) => e.node.name));
  const ids = new Map<string, string>();
  const edits: Splice[] = [];
  for (const it of items) {
    if (!ast.isElement(it)) continue;
    if (ids.has(it.name)) throw new EditError(`the pasted text defines \`${it.name}\` twice`);
    const id = freeId(it.name, taken);
    taken.add(id);
    ids.set(it.name, id);
    const name = GrammarUtils.findNodeForProperty(it.$cstNode, 'name')!;
    if (id !== it.name) edits.push({ start: name.offset, end: name.end, text: id });
  }
  for (const it of items) {
    if (!ast.isConnection(it)) continue;
    const refs = [GrammarUtils.findNodeForProperty(it.$cstNode, 'from')!, ...it.steps.map((s) => GrammarUtils.findNodeForProperty(s.$cstNode, 'to')!)];
    const first = (n: { text: string }) => n.text.split('.')[0]!;
    if (!refs.some((n) => ids.has(first(n)))) throw new EditError(`\`${refs.map((n) => n.text).join(' -> ')}\` connects no pasted element; paste adds new elements and their connections`);
    for (const n of refs) {
      const to = ids.get(first(n));
      if (to && to !== first(n)) edits.push({ start: n.offset, end: n.offset + first(n).length, text: to });
    }
  }
  const stmt = splice(op.text.replace(/\r\n?/g, '\n'), edits).trim();
  const roots = [...ids.values()].map((id) => join(op.parent, id));
  const plan = rewriteConnections(
    idx,
    (p) => p,
    (text) => splice(text, insertInto(new Index(idx.file, text, idx.project), op.parent, stmt, 'part')),
    { idDeltas: {}, expect: { kind: 'paste', roots }, added: roots },
  );
  return { ...plan, pasted: Object.fromEntries([...ids].map(([from, id]) => [from, join(op.parent, id)])), addedComments: comments(pf.ast).map((c) => c.text) };
}

/**
 * The container a connection between two ends belongs in (the formatter's
 * rule). A port of a module definition is inside the module (`RadioLink.uart`).
 */
function commonOwner(ends: [Endpoint, Endpoint], defs: Set<string> = new Set()): string {
  const parent = (e: Endpoint) => (e.port && defs.has(e.path) ? e.path : e.path.includes('.') ? e.path.slice(0, e.path.lastIndexOf('.')) : '');
  const a = parent(ends[0]).split('.');
  const b = parent(ends[1]).split('.');
  const out: string[] = [];
  for (let i = 0; i < a.length && a[i] && a[i] === b[i]; i++) out.push(a[i]!);
  return out.join('.');
}

// ====================================================================== verification

type Expectation =
  | { kind: 'none' }
  | { kind: 'addElement'; path: string; op: Extract<EditOp, { op: 'addElement' }> }
  | { kind: 'element'; path: string; field: string; value: AttrValue | undefined; loose?: boolean }
  | { kind: 'remap'; map: (p: string) => string; relabel?: { path: string; label: string } }
  | { kind: 'diagram'; field: string; value: AttrValue | undefined }
  | { kind: 'deleteElement'; path: string }
  | { kind: 'connect'; sig: { from: Endpoint; to: Endpoint; direction: Connection['direction']; label: string | undefined; relation?: string | undefined; message?: string | undefined } }
  | { kind: 'reconnect'; id: string; from: Endpoint; to: Endpoint }
  | { kind: 'connection'; id: string; field: string; value: AttrValue | undefined }
  | { kind: 'deleteConnection'; id: string }
  | { kind: 'makeModule'; path: string; name: string; inner: Set<string>; rewired: Map<string, [Endpoint, Endpoint]> }
  | { kind: 'paste'; roots: string[] }
  /** A note's side and its links are the edit's own. */
  | { kind: 'note'; path: string; side: string | undefined };

type Sig = Record<string, unknown>;

function elementSig(e: Element): Sig {
  return {
    kind: e.kind,
    label: e.label,
    description: e.description,
    tech: e.tech,
    link: e.link,
    tooltip: e.tooltip,
    tags: e.tags,
    style: e.style,
    metadata: e.metadata,
    collapsed: e.collapsed,
    instanceOf: e.instanceOf,
    // Class rows (ADR-0026), under their DSL keys.
    fields: e.fields,
    methods: e.methods,
    stereotype: e.stereotype,
    icon: e.icon,
    numbered: e.numbered,
    side: e.side,
  };
}

function connectionSig(c: Connection): Sig {
  return {
    from: endText(c.from),
    to: endText(c.to),
    direction: c.direction,
    label: c.label,
    name: c.name,
    type: c.type,
    relation: c.relation,
    message: c.message,
    'from-label': c.fromLabel,
    'to-label': c.toLabel,
    description: c.description,
    tags: c.tags,
    style: c.style,
    metadata: c.metadata,
  };
}

/** Puts `value` at `field` (`a` or `a.b`) of a signature, the way the model reads it. */
function withField(sig: Sig, field: string, value: AttrValue | undefined): Sig {
  const [k1, k2] = field.split('.') as [string, string | undefined];
  const out = { ...sig };
  if (k2) {
    const inner = { ...((out[k1] as Record<string, unknown>) ?? {}) };
    if (value === undefined) delete inner[k2];
    else inner[k2] = value;
    out[k1] = inner;
  } else if (k1 === 'tags') out.tags = value ?? [];
  else if (k1 === 'style' || k1 === 'metadata') out[k1] = value ?? {};
  else out[k1] = value;
  return out;
}

const stable = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

/**
 * Checks that the new text is exactly the intended change: it parses, formats
 * to itself, keeps every comment that was not deleted on purpose, adds no new
 * kind of error, and its model differs from the old one only as the edit says.
 * Returns the connection id changes.
 */
function verify(idx: Index, plan: Plan, file: string, text: string, after: Project): Record<string, string | null> {
  const refuse = (why: string): never => {
    throw new EditError(`the edit was refused because ${why}; nothing was changed`);
  };
  const pf = parseFile(file, text);
  if (pf.diagnostics.length) refuse(`it would produce a syntax error (${pf.diagnostics[0]!.message})`);
  if (formatText(file, text).text !== text) refuse('its result is not stable under formatting (internal)');

  const want = comments(idx.doc).map((c) => c.text);
  for (const d of plan.dropped) want.splice(want.indexOf(d), 1);
  want.push(...(plan.addedComments ?? []));
  const got = comments(pf.ast).map((c) => c.text);
  if (stable([...want].sort()) !== stable([...got].sort())) refuse('a comment would be lost or duplicated (internal)');

  const count = (p: Project) => {
    const m = new Map<string, number>();
    for (const d of p.diagnostics) if (d.severity === 'error') m.set(d.code, (m.get(d.code) ?? 0) + 1);
    return m;
  };
  const cb = count(idx.project);
  for (const [code, n] of count(after)) {
    if (n > (cb.get(code) ?? 0)) refuse(`it would cause an error: ${after.diagnostics.find((d) => d.code === code && d.severity === 'error')!.message}`);
  }

  const diagram = withDefinitions(after.diagrams.find((d) => d.file === file)!);
  const mirror = mirrored(diagram);
  const ex = plan.expect;

  if (ex.kind === 'diagram' && ex.field === 'title' && diagram.title !== (ex.value ?? diagram.title)) refuse('the title would not come out as written');
  if (ex.kind === 'diagram' && ex.field === 'page' && (diagram.page ?? undefined) !== (ex.value ?? undefined)) refuse('the page type would not come out as written');

  // Elements.
  const map = ex.kind === 'remap' ? ex.map : (p: string) => p;
  const gone = (p: string) => (ex.kind === 'deleteElement' && (p === ex.path || p.startsWith(ex.path + '.'))) || (ex.kind === 'makeModule' && p.startsWith(ex.path + '.'));
  const wantEls = new Map<string, Sig>();
  for (const e of idx.diagramElements) {
    if (gone(e.path)) continue;
    let sig = elementSig(e);
    if (ex.kind === 'element' && e.path === ex.path) sig = withField(sig, ex.field, ex.value);
    if (ex.kind === 'note' && e.path === ex.path) sig = withField(sig, 'side', ex.side);
    if (ex.kind === 'remap' && ex.relabel?.path === map(e.path)) sig = { ...sig, label: ex.relabel.label };
    wantEls.set(map(e.path), sig);
  }
  const gotEls = new Map([...walkElements(diagram.elements)].filter((e) => !mirror.path(e.path)).map((e) => [e.path, elementSig(e)]));
  if (ex.kind === 'makeModule') {
    const inst = gotEls.get(ex.path);
    if (!inst || inst.instanceOf !== ex.name) refuse(`\`${ex.path}\` would not become an instance of \`${ex.name}\``);
    if (!gotEls.has(ex.name)) refuse(`the module \`${ex.name}\` would not be defined`);
    // The element becomes the instance; the module and its parts are new.
    wantEls.set(ex.path, inst!);
    for (const p of [...gotEls.keys()]) if (p === ex.name || p.startsWith(ex.name + '.')) gotEls.delete(p);
  }
  if (ex.kind === 'addElement') {
    const n = gotEls.get(ex.path);
    if (!n || n.kind !== ex.op.kind || n.label !== (ex.op.label ?? ex.op.id)) refuse(`\`${ex.path}\` would not come out as written`);
    gotEls.delete(ex.path);
    // Parts of a new module instance are new too.
    for (const p of [...gotEls.keys()]) if (p.startsWith(ex.path + '.')) gotEls.delete(p);
  }
  const pastedRoot = (p: string) => ex.kind === 'paste' && ex.roots.some((r) => p === r || p.startsWith(r + '.'));
  if (ex.kind === 'paste') {
    for (const r of ex.roots) if (!gotEls.has(r)) refuse(`\`${r}\` would not be pasted`);
    for (const p of [...gotEls.keys()]) if (pastedRoot(p)) gotEls.delete(p);
  }
  const loose = ex.kind === 'element' && ex.loose ? ex.path : undefined;
  for (const [p, sig] of wantEls) {
    if (loose && (p === loose || p.startsWith(loose + '.'))) {
      if (p === loose && !gotEls.has(p)) refuse(`\`${p}\` would disappear`);
      continue;
    }
    const g = gotEls.get(p);
    if (!g) refuse(`\`${p}\` would disappear`);
    if (stable(g) !== stable(sig)) refuse(`\`${p}\` would change unexpectedly`);
  }
  for (const p of gotEls.keys()) if (!wantEls.has(p) && !(loose && p.startsWith(loose + '.'))) refuse(`\`${p}\` would appear unexpectedly`);

  // Connections: match old to new by signature, after applying the expected change.
  const mapEnd = (e: Endpoint): Endpoint => ({ ...e, path: map(e.path) });
  const wantConns: { id: string | undefined; sig: string }[] = [];
  const ofNote = (c: Connection) => ex.kind === 'note' && (c.from.path === ex.path || c.to.path === ex.path);
  for (const c of idx.diagramConnections) {
    if (ofNote(c)) continue;
    const moved = ex.kind === 'makeModule' ? ex.rewired.get(c.id) : undefined;
    if (ex.kind === 'makeModule' && ex.inner.has(c.id)) continue;
    // What is written inside a deleted element goes with it: a sequence's frame holds messages between participants outside it.
    if (!moved && (gone(c.from.path) || gone(c.to.path) || (ex.kind === 'deleteElement' && gone(c.owner)))) continue;
    if (ex.kind === 'deleteConnection' && c.id === ex.id) continue;
    let sig = connectionSig(moved ? { ...c, from: moved[0], to: moved[1] } : { ...c, from: mapEnd(c.from), to: mapEnd(c.to) });
    if (ex.kind === 'connection' && c.id === ex.id) sig = withField(sig, ex.field, ex.value);
    if (ex.kind === 'reconnect' && c.id === ex.id) sig = { ...sig, from: endText(ex.from), to: endText(ex.to) };
    wantConns.push({ id: c.id, sig: stable(sig) });
  }
  if (ex.kind === 'connect') {
    const s = ex.sig;
    wantConns.push({ id: undefined, sig: stable({ from: endText(s.from), to: endText(s.to), direction: s.direction, label: s.label, relation: s.relation, message: s.message, name: undefined, type: undefined, description: undefined, tags: [], style: {}, metadata: {} }) });
  }
  // Connections inside a new or re-kinded module instance come from the module, not from this edit.
  const fresh = ex.kind === 'addElement' ? [ex.path] : ex.kind === 'paste' ? ex.roots : loose ? [loose] : [];
  const fromModule = (c: Connection) => c.span.file !== file && fresh.some((f) => [c.from.path, c.to.path].every((p) => p.startsWith(f + '.') || p === f));
  const hadConns = new Map(idx.diagramConnections.map((c) => [c.id, c]));
  for (let i = wantConns.length - 1; i >= 0; i--) {
    const c = hadConns.get(wantConns[i]!.id ?? '');
    if (c && fromModule(c)) wantConns.splice(i, 1);
  }
  const inNewModule = (c: Connection) => ex.kind === 'makeModule' && (c.owner === ex.name || c.owner.startsWith(ex.name + '.'));
  const gotConns = diagram.connections.filter((c) => !fromModule(c) && !mirror.connection(c) && !inNewModule(c) && !ofNote(c)).map((c) => ({ id: c.id, sig: stable(connectionSig(c)) }));
  const deltas: Record<string, string | null> = {};
  const unmatched = [...gotConns];
  for (const w of wantConns) {
    const i = unmatched.findIndex((g) => g.sig === w.sig);
    if (i < 0) refuse(`a connection would change unexpectedly (${JSON.parse(w.sig).from} -> ${JSON.parse(w.sig).to})`);
    const g = unmatched.splice(i, 1)[0]!;
    if (w.id && w.id !== g.id) deltas[w.id] = g.id;
  }
  // A paste brings the connections of the pasted elements.
  if (ex.kind === 'paste') for (let i = unmatched.length - 1; i >= 0; i--) {
    const c = diagram.connections.find((x) => x.id === unmatched[i]!.id)!;
    if (pastedRoot(c.from.path) || pastedRoot(c.to.path) || pastedRoot(c.owner)) unmatched.splice(i, 1);
  }
  if (unmatched.length) refuse(`a connection would appear unexpectedly (${unmatched[0]!.id})`);
  const wanted = new Set(wantConns.map((w) => w.id));
  for (const c of idx.diagramConnections) if (!fromModule(c) && !wanted.has(c.id)) deltas[c.id] = ex.kind === 'makeModule' && ex.inner.has(c.id) ? c.id : null;
  return deltas;
}
