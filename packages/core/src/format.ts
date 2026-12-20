import { CstUtils, isLeafCstNode, type AstNode } from 'langium';
import * as ast from './generated/ast.js';
import { ORDERED_KINDS } from './kinds.js';
import { parseFile } from './parse.js';

/**
 * Canonical formatting (ADR-0002). A printer, not a whitespace fixer:
 * - body order: attributes, ports, elements, connections, styles;
 * - chains expand to one connection per line;
 * - each connection moves to the smallest container holding both ends;
 * - consecutive one-line declarations are aligned in columns;
 * - a comment stays with the statement after it, or the one it trails on the same line.
 * It refuses files with syntax errors, and returns an error instead of
 * output if it would drop a comment.
 */
export interface FormatResult {
  text?: string;
  error?: string;
}

export function formatText(file: string, text: string): FormatResult {
  const pf = parseFile(file, text);
  if (pf.diagnostics.length) return { error: `${file} has syntax errors; fix them before formatting` };
  return new Printer(text, pf.ast).run();
}

const INDENT = '  ';
const MAX_LINE = 100;

/** Section order inside a body. */
const SECTION = { attr: 0, port: 1, elem: 2, conn: 3, styles: 4 } as const;

type Item = ast.TopItem | ast.BodyItem;
type Container = ast.Document | ast.Body | ast.Block | ast.Library | ast.Styles | ast.ListValue;

interface Comment {
  offset: number;
  end: number;
  text: string;
  attached: boolean;
}

interface Attached {
  leading: string[];
  trailing?: string;
  blankBefore: boolean;
}

interface Stmt extends Attached {
  section: number;
  /** Rendered lines, relative to this level's indentation. */
  lines: string[];
  /** Columns for alignment: set on one-line element declarations. */
  cols?: [string, string, string, string];
}

/** Element tree of the file, used to move connections. */
interface TreeNode {
  path: string;
  children: Map<string, TreeNode>;
  hasBody: boolean;
  incoming: { node: ast.Connection; step: number; from: string; to: string }[];
  /** A sequence, a fragment or a part of one, or inside one: its order is time (ADR-0027). */
  ordered?: boolean;
}

class Printer {
  private comments: Comment[];
  private attached = new Map<AstNode, Attached>();
  private dangling = new Map<Container, string[]>();
  private tree: TreeNode = { path: '', children: new Map(), hasBody: true, incoming: [] };
  private treeOf = new Map<Container, TreeNode>();
  /** For each connection step: the body it is printed in and its rewritten ends. */
  private placement = new Map<ast.Connection, { target: TreeNode; from: string; to: string }[]>();

  constructor(
    private text: string,
    private doc: ast.Document,
  ) {
    this.comments = doc.$cstNode
      ? [...CstUtils.streamCst(doc.$cstNode)]
          .filter((n) => isLeafCstNode(n) && n.hidden && n.tokenType.name === 'COMMENT')
          .map((n) => ({ offset: n.offset, end: n.end, text: n.text.trimEnd(), attached: false }))
      : [];
    this.treeOf.set(doc, this.tree);
    this.buildTree(doc.items, this.tree);
    this.place(doc.items, [this.tree]);
    this.attach(doc, doc.items, 0, text.length);
  }

  run(): FormatResult {
    const lost = this.comments.filter((c) => !c.attached);
    if (lost.length) return { error: `formatting would drop the comment "${lost[0]!.text}". Please report this; the file was left unchanged.` };
    let lines: string[];
    try {
      lines = this.renderBody(this.doc, this.doc.items, 0);
    } catch (e) {
      if (e instanceof FormatError) return { error: `${e.message}; the file was left unchanged.` };
      throw e;
    }
    return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n' };
  }

  // ------------------------------------------------------------ comments

  /** Attaches every comment between `start` and `end` to a child, recursively. */
  private attach(owner: Container, children: AstNode[], start: number, end: number): void {
    let prevEnd = start;
    for (const child of children) {
      const cst = child.$cstNode!;
      const leading: string[] = [];
      let firstStart = cst.offset;
      for (const c of this.comments) {
        if (c.attached || c.offset < prevEnd || c.end > cst.offset) continue;
        c.attached = true;
        leading.push(c.text);
        firstStart = Math.min(firstStart, c.offset);
      }
      const gap = this.text.slice(prevEnd, firstStart);
      const a: Attached = { leading, blankBefore: (gap.match(/\n/g)?.length ?? 0) >= 2 };
      const lineEnd = this.text.indexOf('\n', cst.end);
      const t = this.comments.find((c) => !c.attached && c.offset >= cst.end && c.end <= (lineEnd < 0 ? this.text.length : lineEnd));
      // A comment on the line where a statement ends belongs to that statement,
      // also after a closing brace. It stays trailing only if the statement prints
      // on one line; otherwise it is printed above the statement.
      if (t && /^\s*,?\s*$/.test(this.text.slice(cst.end, t.offset))) {
        t.attached = true;
        a.trailing = t.text;
      }
      this.attached.set(child, a);
      this.attachInside(child);
      prevEnd = t?.attached && a.trailing ? t.end : cst.end;
    }
    const rest: string[] = [];
    for (const c of this.comments) {
      if (c.attached || c.offset < prevEnd || c.end > end) continue;
      c.attached = true;
      rest.push(c.text);
    }
    if (rest.length) this.dangling.set(owner, rest);
  }

  private attachInside(node: AstNode): void {
    const inner = (c: Container, kids: AstNode[]) => {
      const cst = c.$cstNode!;
      const open = this.text.indexOf('{', cst.offset);
      this.attach(c, kids, open + 1, cst.end - 1);
    };
    if (ast.isElement(node) && node.body) inner(node.body, node.body.items);
    else if (ast.isModule(node)) inner(node.body, node.body.items);
    else if (ast.isLibrary(node)) inner(node, node.kinds);
    else if (ast.isStyles(node)) inner(node, node.rules);
    const block = ast.isAttribute(node) && ast.isBlock(node.value) ? node.value : 'body' in node && ast.isBlock(node.body) ? node.body : undefined;
    if (block) inner(block, block.entries);
    if (ast.isAttribute(node) && ast.isBlock(node.value)) {
      for (const e of node.value.entries) this.attachInside(e);
    }
    // A list with comments is printed one item per line, comments kept.
    if (ast.isAttribute(node) && ast.isListValue(node.value) && this.hasComments(node.value)) {
      const list = node.value;
      const cst = list.$cstNode!;
      this.attach(list, list.items, this.text.indexOf('[', cst.offset) + 1, cst.end - 1);
    }
  }

  private hasComments(node: AstNode): boolean {
    const cst = node.$cstNode!;
    return this.comments.some((c) => c.offset >= cst.offset && c.end <= cst.end);
  }

  // ------------------------------------------------------------ moving connections

  private buildTree(items: Item[], parent: TreeNode): void {
    for (const item of items) {
      if (!ast.isElement(item)) continue;
      const path = parent.path ? `${parent.path}.${item.name}` : item.name;
      const node: TreeNode = { path, children: new Map(), hasBody: !!item.body, incoming: [], ...(parent.ordered || ORDERED_KINDS.has(item.kind) ? { ordered: true } : {}) };
      parent.children.set(item.name, node);
      if (item.body) {
        this.treeOf.set(item.body, node);
        this.buildTree(item.body.items, node);
      }
    }
  }

  private place(items: Item[], chain: TreeNode[]): void {
    for (const item of items) {
      if (ast.isElement(item) && item.body) this.place(item.body.items, [chain[0]!.children.get(item.name)!, ...chain]);
      if (!ast.isConnection(item)) continue;
      const refs = [item.from, ...item.steps.map((s) => s.to)];
      const ends = refs.map((r) => this.resolve(r, chain));
      const here = chain[0]!;
      const plan = item.steps.map((_, i) => {
        const a = ends[i];
        const b = ends[i + 1];
        if (!a || !b || item.name) return { target: here, from: refs[i]!, to: refs[i + 1]! };
        const owner = this.nodeAt(commonPrefix(parentOf(a.element), parentOf(b.element)));
        // In a sequence the place of a message is its time: it is never moved in or out, and keeps its ends as written (ADR-0027).
        if (here.ordered || owner?.ordered) return { target: here, from: refs[i]!, to: refs[i + 1]! };
        const target = owner && owner.hasBody ? owner : here;
        return { target, from: this.relative(a, target), to: this.relative(b, target) };
      });
      this.placement.set(item, plan);
      plan.forEach((p, i) => {
        if (p.target !== here) p.target.incoming.push({ node: item, step: i, from: p.from, to: p.to });
      });
    }
  }

  /** The element a reference names, plus any trailing part (a module port). */
  private resolve(ref: string, chain: TreeNode[]): { element: string; rest: string } | undefined {
    const segs = ref.split('.');
    let node = chain.map((s) => s.children.get(segs[0]!)).find(Boolean);
    if (!node) return undefined;
    let i = 1;
    for (; i < segs.length && node.children.has(segs[i]!); i++) node = node.children.get(segs[i]!)!;
    if (segs.length - i > 1) return undefined;
    return { element: node.path, rest: segs.slice(i).join('.') };
  }

  private relative(e: { element: string; rest: string }, target: TreeNode): string {
    const rel = target.path ? e.element.slice(target.path.length + 1) : e.element;
    return e.rest ? `${rel}.${e.rest}` : rel;
  }

  private nodeAt(path: string): TreeNode | undefined {
    let node: TreeNode | undefined = this.tree;
    if (path) for (const id of path.split('.')) node = node?.children.get(id);
    return node;
  }

  // ------------------------------------------------------------ bodies

  private renderBody(owner: ast.Document | ast.Body, items: Item[], depth: number): string[] {
    const stmts: Stmt[] = [];
    const here = this.treeOf.get(owner);
    for (const item of items) {
      // A connection's comments belong to its first step, wherever that step is printed.
      const movedAway = ast.isConnection(item) && this.placement.get(item)?.[0]?.target !== here && !!here && this.placement.has(item);
      const a = movedAway ? { leading: [], blankBefore: false } : this.attached.get(item)!;
      this.renderItem(item, depth, here).forEach((r, k) => stmts.push(k === 0 ? { ...a, ...r } : { leading: [], blankBefore: false, ...r }));
    }
    for (const inc of here?.incoming ?? []) {
      const line = this.connectionLine(inc.node, inc.from, inc.node.steps[inc.step]!.op, inc.to, depth);
      const a = inc.step === 0 ? { ...this.attached.get(inc.node)!, blankBefore: false } : { leading: [], blankBefore: false };
      stmts.push({ ...a, section: SECTION.conn, lines: line });
    }
    // In a sequence, elements (notes, fragments) and messages stay in the order written: it is time.
    if (here?.ordered) for (const st of stmts) if (st.section === SECTION.conn) st.section = SECTION.elem;
    stmts.sort((x, y) => x.section - y.section); // stable: source order within a section

    const out: string[] = [];
    let prevSection = -1;
    for (let i = 0; i < stmts.length; ) {
      const s = stmts[i]!;
      let j = i + 1;
      if (s.cols) {
        while (j < stmts.length) {
          const n = stmts[j]!;
          if (!n.cols || n.blankBefore || n.leading.length || n.section !== s.section) break;
          j++;
        }
      }
      const prevMulti = i > 0 && stmts[i - 1]!.lines.length > 1;
      if (out.length && (s.section !== prevSection || s.blankBefore || s.lines.length > 1 || prevMulti)) out.push('');
      out.push(...s.leading);
      if (s.cols) out.push(...alignGroup(stmts.slice(i, j)));
      else if (s.lines.length > 1) out.push(...(s.trailing ? [s.trailing] : []), ...s.lines);
      else out.push(s.lines[0]! + (s.trailing ? ` ${s.trailing}` : ''));
      prevSection = s.section;
      i = j;
    }
    const dangling = this.dangling.get(owner);
    if (dangling) {
      if (out.length) out.push('');
      out.push(...dangling);
    }
    return out;
  }

  private renderItem(item: Item, depth: number, here: TreeNode | undefined): Omit<Stmt, keyof Attached>[] {
    if (ast.isAttribute(item)) return [{ section: SECTION.attr, lines: this.attributeLines(item, depth) }];
    if (ast.isPort(item)) {
      const lines = this.withBlock(`port ${item.name}${label(item.label)}`, item.body, depth);
      if (lines.length > 1) return [{ section: SECTION.port, lines }];
      const rest = item.body ? lines[0]!.slice(lines[0]!.indexOf('{')) : '';
      return [{ section: SECTION.port, lines, cols: ['port', item.name, item.label !== undefined ? quote(item.label) : '', rest] }];
    }
    if (ast.isElement(item)) return [this.renderElement(item, depth)];
    if (ast.isModule(item)) return [{ section: SECTION.elem, lines: this.bodyLines(`module ${item.name}${label(item.label)}`, item.body, depth) }];
    if (ast.isConnection(item)) {
      // A named chain is an error the checker reports; print it as written rather than duplicate the name.
      if (item.name && item.steps.length > 1) {
        const head = `${item.name} = ${item.from}${item.steps.map((st) => ` ${st.op} ${st.to}`).join('')}${label(item.label)}`;
        const block = item.body ? this.withBlock('', item.body, depth) : [''];
        return [{ section: SECTION.conn, lines: [`${head} ${block[0]}`.trimEnd(), ...block.slice(1)] }];
      }
      const plan = this.placement.get(item);
      // Module bodies are not part of the file's element tree: print them as written.
      if (!plan || !here) {
        return item.steps.map((step, i) => ({ section: SECTION.conn, lines: this.connectionLine(item, i === 0 ? item.from : item.steps[i - 1]!.to, step.op, step.to, depth) }));
      }
      return item.steps.flatMap((step, i) =>
        plan[i]!.target === here ? [{ section: SECTION.conn, lines: this.connectionLine(item, plan[i]!.from, step.op, plan[i]!.to, depth) }] : [],
      );
    }
    if (ast.isLibrary(item)) {
      const inner = this.children(item, item.kinds, (k) => this.withBlock(`kind ${k.name}${label(k.label)}`, k.body, depth + 1));
      return [{ section: SECTION.elem, lines: [`library ${item.name}${label(item.label)} {`, ...inner, '}'] }];
    }
    if (ast.isStyles(item)) {
      const inner = this.children(item, item.rules, (r) => this.withBlock(`tag ${r.name}`, r.body, depth + 1));
      return [{ section: SECTION.styles, lines: ['styles {', ...inner, '}'] }];
    }
    return [];
  }

  /** Simple child statements (kinds, tag rules, block entries) with their comments. */
  private children<T extends AstNode>(owner: Container, kids: T[], render: (c: T) => string[]): string[] {
    const out: string[] = [];
    for (const c of kids) {
      const a = this.attached.get(c) ?? { leading: [], blankBefore: false };
      if (a.blankBefore && out.length) out.push('');
      const lines = render(c);
      const above = lines.length > 1 && a.trailing ? [a.trailing] : [];
      for (const l of [...a.leading, ...above]) out.push(INDENT + l);
      lines.forEach((l, k) => out.push(INDENT + l + (k === 0 && a.trailing && !above.length ? ` ${a.trailing}` : '')));
    }
    for (const l of this.dangling.get(owner) ?? []) out.push(INDENT + l);
    return out;
  }

  private renderElement(el: ast.Element, depth: number): Omit<Stmt, keyof Attached> {
    const lbl = el.label !== undefined ? quote(el.label) : '';
    const head = `${el.name} = ${el.kind}${lbl ? ' ' + lbl : ''}`;
    if (!el.body) return { section: SECTION.elem, lines: [head], cols: [el.name, el.kind, lbl, ''] };
    const inline = this.inlineBody(el.body);
    if (inline !== undefined && head.length + inline.length + depth * 2 < MAX_LINE) {
      return { section: SECTION.elem, lines: [`${head} ${inline}`], cols: [el.name, el.kind, lbl, inline] };
    }
    return { section: SECTION.elem, lines: this.bodyLines(head, el.body, depth) };
  }

  private bodyLines(head: string, body: ast.Body, depth: number): string[] {
    const inner = this.renderBody(body, body.items, depth + 1);
    if (!inner.length) return [`${head} {}`];
    return [`${head} {`, ...inner.map((l) => (l ? INDENT + l : '')), '}'];
  }

  /** `{ a: x, b: y }` when the body holds at most three short attributes and no comments. */
  private inlineBody(body: ast.Body): string | undefined {
    if (body.items.length > 3 || !body.items.every(ast.isAttribute) || this.hasComments(body)) return undefined;
    if (!body.items.length) return '{}';
    const parts = (body.items as ast.Attribute[]).map((a) => this.inlineAttribute(a));
    return parts.every((p) => p !== undefined) ? `{ ${parts.join(', ')} }` : undefined;
  }

  /** `force`: inside a list, where line breaks are impossible, escape them instead. */
  private inlineAttribute(a: ast.Attribute, force = false): string | undefined {
    if (ast.isBlock(a.value)) {
      const inner = this.inlineBlock(a.value, force);
      return inner === undefined ? undefined : `${a.key} ${inner}`;
    }
    const v = this.valueText(a.value, !force);
    return v.includes('\n') ? undefined : `${a.key}: ${v}`;
  }

  private inlineBlock(block: ast.Block, force = false): string | undefined {
    if (this.hasComments(block)) return undefined;
    if (!block.entries.length) return '{}';
    const parts = block.entries.map((e) => this.inlineAttribute(e, force));
    return parts.every((p) => p !== undefined) ? `{ ${parts.join(', ')} }` : undefined;
  }

  private attributeLines(a: ast.Attribute, depth: number): string[] {
    if (ast.isBlock(a.value)) return this.withBlock(a.key, a.value, depth);
    if (ast.isListValue(a.value) && this.hasComments(a.value)) {
      return [`${a.key}: [`, ...this.children(a.value, a.value.items, (i) => [`${this.valueText(i)},`]), ']'];
    }
    const v = this.valueText(a.value, true);
    if (!v.includes('\n')) return [`${a.key}: ${v}`];
    return [`${a.key}: """`, ...v.split('\n').map((l) => (l ? INDENT + l : '')), '"""'];
  }

  /** `head { ... }`: on one line when short and comment-free. */
  private withBlock(head: string, block: ast.Block | undefined, depth: number): string[] {
    if (!block) return [head];
    const inline = this.inlineBlock(block);
    if (inline !== undefined && head.length + inline.length + depth * 2 < MAX_LINE) return [`${head} ${inline}`.trimStart()];
    const inner = this.children(block, block.entries, (e) => this.attributeLines(e, depth + 1));
    return [`${head} {`.trimStart(), ...inner, '}'];
  }

  private connectionLine(c: ast.Connection, from: string, op: string, to: string, depth: number): string[] {
    const head = `${c.name ? c.name + ' = ' : ''}${from} ${op} ${to}${label(c.label)}`;
    if (!c.body) return [head];
    const block = this.withBlock('', c.body, depth);
    return [`${head} ${block[0]}`, ...block.slice(1)];
  }

  /**
   * A value on one line, except a top-level multi-line string, which is
   * returned raw for `attributeLines` to wrap in triple quotes.
   */
  private valueText(v: ast.Value | undefined, top = false): string {
    if (!v) return '""';
    if (ast.isStringValue(v)) return top && v.value.includes('\n') && !v.value.includes('"""') ? v.value : quote(v.value);
    if (ast.isNumberValue(v)) return numberText(v.value);
    if (ast.isIdValue(v)) return v.value;
    if (ast.isListValue(v)) return `[${v.items.map((i) => this.valueText(i)).join(', ')}]`;
    const inline = this.inlineBlock(v, true);
    if (inline === undefined) throw new FormatError('a block inside a list cannot be printed on one line; move it out of the list or remove its comments');
    return inline;
  }
}

/** Aligns `id = kind "Label" { ... }` columns across a run of one-line declarations. */
function alignGroup(group: Stmt[]): string[] {
  const w = [0, 1, 2].map((k) => Math.max(...group.map((g) => g.cols![k]!.length)));
  return group.map((g) => {
    const [id, kind, lbl, rest] = g.cols!;
    // Ports read `port name "Label"`; declarations read `id = kind "Label"`.
    // Tell ports apart by section, not by the `port` marker: `port` is also a valid element id.
    const isPort = g.section === SECTION.port;
    let line = isPort ? `port ${kind.padEnd(w[1]!)}`.trimEnd() : `${id.padEnd(w[0]!)} = ${kind}`;
    if (isPort) return (lbl || rest ? `port ${kind.padEnd(w[1]!)}${lbl ? ' ' + lbl.padEnd(rest ? w[2]! : 0) : ''}${rest ? ' ' + rest : ''}` : line).trimEnd() + (g.trailing ? ` ${g.trailing}` : '');
    if (lbl || rest) line = line.padEnd(w[0]! + 3 + w[1]!) + (lbl ? ` ${lbl}` : '');
    if (rest) line = line.padEnd(w[0]! + 3 + w[1]! + (w[2]! ? w[2]! + 1 : 0)) + ` ${rest}`;
    return line.trimEnd() + (g.trailing ? ` ${g.trailing}` : '');
  });
}

function label(l: string | undefined): string {
  return l !== undefined ? ' ' + quote(l) : '';
}

class FormatError extends Error {}

/** Plain decimal notation: `String()` switches to exponent form, which the grammar does not accept. */
function numberText(n: number): string {
  const s = String(n);
  return /e/i.test(s) ? n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : s;
}

function quote(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
}

function parentOf(path: string): string {
  const i = path.lastIndexOf('.');
  return i < 0 ? '' : path.slice(0, i);
}

function commonPrefix(a: string, b: string): string {
  const x = a ? a.split('.') : [];
  const y = b ? b.split('.') : [];
  const out: string[] = [];
  for (let i = 0; i < Math.min(x.length, y.length) && x[i] === y[i]; i++) out.push(x[i]!);
  return out.join('.');
}
