// Throwaway prototype (M2 risk 1): write canvas edits back into DSL text with
// comments preserved.
//
// Pipeline per edit ("splice, then re-print"):
//   1. normalize: run the canonical formatter, so chains are expanded and every
//      connection already sits in the smallest container holding both ends;
//   2. splice: small text edits located through the Langium CST (insert a
//      statement, replace a name or endpoint token, cut/paste a statement with
//      the comments attached to it);
//   3. re-print with the canonical formatter, which also moves connections to
//      their smallest container and makes their endpoints relative again;
//   4. verify: re-parse, no comment lost (except those of deleted statements),
//      formatting is stable, and the model shows the intended change.
import { GrammarUtils, CstUtils, isLeafCstNode, type AstNode } from 'langium';
import { formatText, parseFile } from '@abstractify/core';
import * as ast from '../../../packages/core/src/generated/ast.js';

export type Op =
  | { op: 'add'; parent: string; id: string; kind: string; label?: string }
  | { op: 'connect'; from: string; to: string; label?: string }
  | { op: 'set'; path: string; key: string; value: string }
  | { op: 'unset'; path: string; key: string }
  | { op: 'rename'; path: string; id: string }
  | { op: 'move'; path: string; parent: string }
  | { op: 'delete'; path: string };

export interface EditResult {
  text?: string;
  error?: string;
  /** Old element path -> new path, so the canvas can carry positions and selection over. */
  idDeltas?: Record<string, string>;
  /** Comments removed on purpose, with the statements they belonged to. */
  droppedComments?: string[];
}

interface Splice {
  start: number;
  end: number;
  text: string;
}

export interface EditContext {
  /** Project-wide module names: their instances take attributes only, no parts. */
  modules?: string[];
}

export function applyEdit(file: string, source: string, op: Op, ctx: EditContext = {}): EditResult {
  const norm = formatText(file, source);
  if (norm.error) return { error: norm.error };
  const text = norm.text!;
  const idx = new Index(file, text);
  idx.modules = new Set(ctx.modules ?? []);

  let out: { text: string; idDeltas?: Record<string, string>; dropped?: string[] } | { error: string };
  switch (op.op) {
    case 'add':
      out = addElement(idx, op);
      break;
    case 'connect':
      out = connect(idx, op);
      break;
    case 'set':
      out = setAttr(idx, op.path, op.key, op.value);
      break;
    case 'unset':
      out = setAttr(idx, op.path, op.key, undefined);
      break;
    case 'rename':
    case 'move':
      out = relocate(file, idx, op);
      break;
    case 'delete':
      out = remove(file, idx, op.path);
      break;
  }
  if ('error' in out) return { error: out.error };

  const printed = formatText(file, out.text);
  if (printed.error) return { error: `edit produced text the formatter refuses: ${printed.error}` };
  const res: EditResult = { text: printed.text! };
  if (out.idDeltas) res.idDeltas = out.idDeltas;
  if (out.dropped?.length) res.droppedComments = out.dropped;
  return res;
}

// ------------------------------------------------------------------ index

interface ElemInfo {
  node: ast.Element;
  path: string;
  parent: string;
}

interface ConnInfo {
  node: ast.Connection;
  owner: string;
  /** Absolute targets of the two ends: element path plus trailing port part. */
  ends: { element: string; rest: string }[];
}

class Index {
  doc: ast.Document;
  elems = new Map<string, ElemInfo>();
  conns: ConnInfo[] = [];
  modules = new Set<string>();

  constructor(
    public file: string,
    public text: string,
  ) {
    const pf = parseFile(file, text);
    if (pf.diagnostics.length) throw new Error(`internal: ${file} does not parse: ${pf.diagnostics[0]!.message}`);
    this.doc = pf.ast;
    this.walk(this.doc.items, '');
    this.walkConns(this.doc.items, ['']);
  }

  private walk(items: (ast.TopItem | ast.BodyItem)[], parent: string): void {
    for (const it of items) {
      if (!ast.isElement(it)) continue;
      const path = parent ? `${parent}.${it.name}` : it.name;
      this.elems.set(path, { node: it, path, parent });
      if (it.body) this.walk(it.body.items, path);
    }
  }

  private walkConns(items: (ast.TopItem | ast.BodyItem)[], chain: string[]): void {
    for (const it of items) {
      if (ast.isElement(it) && it.body) this.walkConns(it.body.items, [join(chain[0]!, it.name), ...chain]);
      if (!ast.isConnection(it)) continue;
      const refs = [it.from, ...it.steps.map((s) => s.to)];
      const ends = refs.map((r) => this.resolve(r, chain));
      if (ends.some((e) => !e)) continue; // unresolved: left alone, the checker reports it
      this.conns.push({ node: it, owner: chain[0]!, ends: ends as ConnInfo['ends'] });
    }
  }

  /** Same scope rule as the builder: innermost container first, then outwards. */
  resolve(ref: string, chain: string[]): { element: string; rest: string } | undefined {
    const segs = ref.split('.');
    const start = chain.map((s) => join(s, segs[0]!)).find((p) => this.elems.has(p));
    if (!start) return undefined;
    let path = start;
    let i = 1;
    for (; i < segs.length && this.elems.has(`${path}.${segs[i]}`); i++) path = `${path}.${segs[i]}`;
    if (segs.length - i > 1) return undefined;
    return { element: path, rest: segs.slice(i).join('.') };
  }

  /** Where a statement starts and ends, with the comments the formatter attaches to it. */
  stmtRange(node: AstNode): { start: number; end: number } {
    const t = this.text;
    let start = node.$cstNode!.offset;
    let end = node.$cstNode!.end;
    const lineStart = t.lastIndexOf('\n', start - 1) + 1;
    if (t.slice(lineStart, start).trim() === '') start = lineStart;
    // Comment-only lines directly above belong to the statement.
    while (start > 0) {
      const prevStart = t.lastIndexOf('\n', start - 2) + 1;
      if (!t.slice(prevStart, start).trim().startsWith('#')) break;
      start = prevStart;
    }
    const eol = t.indexOf('\n', end);
    const rest = t.slice(end, eol < 0 ? t.length : eol);
    if (rest.trim() === '' || rest.trim().startsWith('#')) end = eol < 0 ? t.length : eol + 1;
    return { start, end };
  }

  commentsIn(start: number, end: number): string[] {
    return comments(this.doc).filter((c) => c.offset >= start && c.offset < end).map((c) => c.text);
  }
}

export function comments(doc: ast.Document): { offset: number; text: string }[] {
  if (!doc.$cstNode) return [];
  return [...CstUtils.streamCst(doc.$cstNode)]
    .filter((n) => isLeafCstNode(n) && n.hidden && n.tokenType.name === 'COMMENT')
    .map((n) => ({ offset: n.offset, text: n.text.trimEnd() }));
}

// ------------------------------------------------------------------ helpers

function join(a: string, b: string): string {
  return a ? `${a}.${b}` : b;
}

function splice(text: string, edits: Splice[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.end > sorted[i - 1]!.start) throw new Error('internal: overlapping splices');
  }
  return sorted.reduce((t, e) => t.slice(0, e.start) + e.text + t.slice(e.end), text);
}

/** Where a new statement goes in a container: before its `}`, or a new body. */
function insertInto(idx: Index, parent: string, stmt: string): Splice | { error: string } {
  if (!parent) return { start: idx.text.length, end: idx.text.length, text: `\n${stmt}\n` };
  const p = idx.elems.get(parent);
  if (!p) return { error: `no element \`${parent}\`` };
  if (idx.modules.has(p.node.kind)) return { error: `\`${parent}\` is a module instance; add parts to module \`${p.node.kind}\` instead` };
  const cst = p.node.$cstNode!;
  if (p.node.body) {
    const close = p.node.body.$cstNode!.end - 1;
    return { start: close, end: close, text: `\n${stmt}\n` };
  }
  return { start: cst.end, end: cst.end, text: ` {\n${stmt}\n}` };
}

function quote(s: string): string {
  return JSON.stringify(s);
}

const ID = /^[A-Za-z_][A-Za-z0-9_]*(-[A-Za-z0-9_]+)*$/;

// ------------------------------------------------------------------ operations

function addElement(idx: Index, op: Extract<Op, { op: 'add' }>) {
  if (!ID.test(op.id)) return { error: `\`${op.id}\` is not a valid id` };
  if (idx.elems.has(join(op.parent, op.id))) return { error: `\`${join(op.parent, op.id)}\` already exists` };
  const stmt = `${op.id} = ${op.kind}${op.label ? ' ' + quote(op.label) : ''}`;
  const s = insertInto(idx, op.parent, stmt);
  if ('error' in s) return s;
  return { text: splice(idx.text, [s]) };
}

function connect(idx: Index, op: Extract<Op, { op: 'connect' }>) {
  for (const p of [op.from, op.to]) if (!idx.elems.has(p)) return { error: `no element \`${p}\`` };
  // Written with absolute paths at the top level: the formatter moves it into the
  // smallest container holding both ends and shortens the paths.
  const stmt = `${op.from} -> ${op.to}${op.label ? ' ' + quote(op.label) : ''}`;
  return { text: splice(idx.text, [{ start: idx.text.length, end: idx.text.length, text: `\n${stmt}\n` }]) };
}

/** `key` may be one level deep, e.g. `style.fill`. `value` is DSL source; undefined removes. */
function setAttr(idx: Index, path: string, key: string, value: string | undefined) {
  const el = idx.elems.get(path);
  if (!el) return { error: `no element \`${path}\`` };
  const [k1, k2] = key.split('.') as [string, string | undefined];
  const attrs = (el.node.body?.items ?? []).filter(ast.isAttribute);
  const a = attrs.find((x) => x.key === k1);

  if (!k2) {
    if (a) {
      const cst = a.$cstNode!;
      if (value === undefined) return { text: splice(idx.text, [{ start: cst.offset, end: cst.end, text: '' }]) };
      return { text: splice(idx.text, [{ start: cst.offset, end: cst.end, text: `${k1}: ${value}` }]) };
    }
    if (value === undefined) return { text: idx.text };
    const s = insertInto(idx, path, `${k1}: ${value}`);
    return 'error' in s ? s : { text: splice(idx.text, [s]) };
  }

  // Nested: `style { fill: red }`.
  const block = a && ast.isBlock(a.value) ? a.value : undefined;
  if (!block) {
    if (value === undefined) return { text: idx.text };
    if (a) return { error: `\`${k1}\` is not a block` };
    const s = insertInto(idx, path, `${k1} { ${k2}: ${value} }`);
    return 'error' in s ? s : { text: splice(idx.text, [s]) };
  }
  const entry = block.entries.find((x) => x.key === k2);
  if (entry) {
    const cst = entry.$cstNode!;
    return { text: splice(idx.text, [{ start: cst.offset, end: cst.end, text: value === undefined ? '' : `${k2}: ${value}` }]) };
  }
  if (value === undefined) return { text: idx.text };
  const close = block.$cstNode!.end - 1;
  return { text: splice(idx.text, [{ start: close, end: close, text: ` ${k2}: ${value} ` }]) };
}

/**
 * Rename and move share one plan: every element path under `path` maps to a new
 * path; connections whose endpoint text would change are rewritten.
 */
function relocate(file: string, idx: Index, op: Extract<Op, { op: 'rename' } | { op: 'move' }>) {
  const el = idx.elems.get(op.path);
  if (!el) return { error: `no element \`${op.path}\`` };
  const newParent = op.op === 'move' ? op.parent : el.parent;
  const newId = op.op === 'rename' ? op.id : el.node.name;
  if (!ID.test(newId)) return { error: `\`${newId}\` is not a valid id` };
  if (newParent && !idx.elems.has(newParent)) return { error: `no element \`${newParent}\`` };
  if (newParent === op.path || newParent.startsWith(op.path + '.')) return { error: `cannot move \`${op.path}\` into itself` };
  const newPath = join(newParent, newId);
  if (newPath === op.path) return { text: idx.text, idDeltas: {} };
  if (idx.elems.has(newPath)) return { error: `\`${newPath}\` already exists` };

  const map = (p: string) => (p === op.path ? newPath : p.startsWith(op.path + '.') ? newPath + p.slice(op.path.length) : p);
  const idDeltas: Record<string, string> = {};
  for (const p of idx.elems.keys()) if (map(p) !== p) idDeltas[p] = map(p);

  // Phase 1: rewrite affected connections in the original text.
  const p1: Splice[] = [];
  const appended: string[] = [];
  for (const c of idx.conns) {
    const newOwner = map(c.owner);
    const newEnds = c.ends.map((e) => ({ element: map(e.element), rest: e.rest }));
    const abs = newEnds.map((e) => (e.rest ? `${e.element}.${e.rest}` : e.element));
    const inOwner = newEnds.every((e) => !newOwner || e.element.startsWith(newOwner + '.'));
    const refNodes = [GrammarUtils.findNodeForProperty(c.node.$cstNode, 'from')!, GrammarUtils.findNodeForProperty(c.node.steps[0]!.$cstNode, 'to')!];
    const oldText = refNodes.map((n) => n.text);
    if (inOwner) {
      const rel = abs.map((a) => (newOwner ? a.slice(newOwner.length + 1) : a));
      if (rel.every((r, i) => r === oldText[i])) continue;
      refNodes.forEach((n, i) => p1.push({ start: n.offset, end: n.end, text: rel[i]! }));
    } else {
      // Leaves its container: cut it (with its comments) and re-add it at the top
      // level with absolute paths. The formatter places it again.
      const r = idx.stmtRange(c.node);
      appended.push(spliceWithin(idx.text, r, refNodes, abs));
      p1.push({ start: r.start, end: r.end, text: '' });
    }
  }
  let text = splice(idx.text, p1);
  if (appended.length) text += '\n' + appended.map((s) => s.trim()).join('\n') + '\n';

  // Phase 2: the structural change, on the re-parsed text.
  const idx2 = new Index(file, text);
  const el2 = idx2.elems.get(op.path)!;
  if (op.op === 'rename') {
    const nameNode = GrammarUtils.findNodeForProperty(el2.node.$cstNode, 'name')!;
    text = splice(text, [{ start: nameNode.offset, end: nameNode.end, text: newId }]);
  } else {
    const r = idx2.stmtRange(el2.node);
    const stmt = text.slice(r.start, r.end).trim();
    idx2.modules = idx.modules;
    const ins = insertInto(idx2, newParent, stmt);
    if ('error' in ins) return ins;
    text = splice(text, [{ start: r.start, end: r.end, text: '' }, ins]);
  }
  return { text, idDeltas };
}

/** The statement text of range `r` with its reference tokens replaced. */
function spliceWithin(text: string, r: { start: number; end: number }, refs: { offset: number; end: number }[], repl: string[]): string {
  const local = refs.map((n, i) => ({ start: n.offset - r.start, end: n.end - r.start, text: repl[i]! }));
  return splice(text.slice(r.start, r.end), local);
}

function remove(file: string, idx: Index, path: string) {
  const el = idx.elems.get(path);
  if (!el) return { error: `no element \`${path}\`` };
  const inside = (p: string) => p === path || p.startsWith(path + '.');
  const r = idx.stmtRange(el.node);
  const edits: Splice[] = [{ start: r.start, end: r.end, text: '' }];
  const dropped = idx.commentsIn(r.start, r.end);
  for (const c of idx.conns) {
    if (!c.ends.some((e) => inside(e.element))) continue;
    const cr = idx.stmtRange(c.node);
    if (cr.start >= r.start && cr.end <= r.end) continue; // goes with the element
    edits.push({ start: cr.start, end: cr.end, text: '' });
    dropped.push(...idx.commentsIn(cr.start, cr.end));
  }
  void file;
  return { text: splice(idx.text, edits), dropped };
}
