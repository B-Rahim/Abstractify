/**
 * The layout of a sequence diagram (ADR-0027): not ELK, but time. Participants
 * sit in a row in the order written; every message, note and fragment edge
 * takes the next row down, in the order of the text. Activation bars are worked
 * out from calls and returns.
 */
import { FRAGMENT_KINDS, findElement, parentPath, walkElements, type Connection, type Diagram, type Element } from '@abstractify/core';
import { edgeLabelSize } from './elk.js';
import { fontSizeOf, lineCount, textWidth } from './measure.js';
import type { SequenceDecor, View, ViewEdge, ViewNode } from './types.js';

const PAD = 24;
const HEAD = 40;
const ACTOR_HEAD = 64;
/** A figure or an icon with its name under it. */
const tallHead = (p: Element) => p.shape === 'actor' || p.shape === 'actor-lifeline' || p.shape === 'icon';
const ROW = 38;
const SELF_W = 34;
const SELF_H = 20;
const BAR = 10;
const TAB_H = 22;
const GAP = 40;

/** A sequence's statements in the order written: its parts, messages, notes and fragments. */
type Step =
  | { kind: 'message'; c: Connection }
  | { kind: 'note'; el: Element; on?: string }
  | { kind: 'fragment'; el: Element; parts: { owner: string; guard?: string; steps: Step[] }[] };

export function isSequence(el: Element | undefined): boolean {
  return el?.kind === 'sequence';
}

/** The view of a sequence element, laid out by time. */
export function layoutSequence(diagram: Diagram, seqPath: string): View {
  const seq = findElement(diagram.elements, seqPath)!;
  const inside = (p: string) => p === seqPath || p.startsWith(seqPath + '.');
  const conns = diagram.connections.filter((c) => inside(c.owner));
  const notes = new Set([...walkElements(seq.children)].filter((e) => e.shape === 'note').map((e) => e.path));
  // A note is linked to its participant with a line; that line is not a message.
  const noteOn = new Map<string, string>();
  for (const c of conns) {
    if (notes.has(c.from.path) && !notes.has(c.to.path)) noteOn.set(c.from.path, c.to.path);
    else if (notes.has(c.to.path) && !notes.has(c.from.path)) noteOn.set(c.to.path, c.from.path);
  }
  const messages = conns.filter((c) => !notes.has(c.from.path) && !notes.has(c.to.path));

  // Statements of a body in text order: its elements (notes, fragments) and the messages written in it.
  const stepsOf = (owner: Element): Step[] => {
    const items: { at: number; step: Step }[] = [];
    for (const el of owner.children) {
      if (notes.has(el.path)) items.push({ at: el.span.offset, step: { kind: 'note', el, ...(noteOn.has(el.path) ? { on: noteOn.get(el.path)! } : {}) } });
      else if (FRAGMENT_KINDS.has(el.kind)) {
        const cases = el.children.filter((c) => c.kind === 'case');
        const parts = cases.length ? cases.map((c) => ({ owner: c.path, guard: c.label === c.id ? undefined : c.label, steps: stepsOf(c) })) : [{ owner: el.path, guard: el.label === el.id ? undefined : el.label, steps: stepsOf(el) }];
        items.push({ at: el.span.offset, step: { kind: 'fragment', el, parts } });
      }
    }
    for (const c of messages) if (c.owner === owner.path) items.push({ at: c.span.offset, step: { kind: 'message', c } });
    return items.sort((a, b) => a.at - b.at).map((i) => i.step);
  };
  const steps = stepsOf(seq);

  // Participants: the sequence's own elements, then anything outside it that a message reaches.
  const isPart = (e: Element) => !notes.has(e.path) && !FRAGMENT_KINDS.has(e.kind) && e.kind !== 'case';
  const parts: Element[] = seq.children.filter(isPart);
  const known = new Set(parts.map((p) => p.path));
  for (const c of messages)
    for (const p of [c.from.path, c.to.path]) {
      if (known.has(p)) continue;
      const el = findElement(diagram.elements, p);
      if (el) (parts.push(el), known.add(p));
    }
  const col = new Map(parts.map((p, i) => [p.path, i]));
  const headH = (parts.some((p) => tallHead(p)) ? ACTOR_HEAD : HEAD) + (Math.max(1, ...parts.map((p) => lineCount(p.label))) - 1) * 16;
  const widthOf = (p: Element) => Math.max(textWidth(p.label) + 28, tallHead(p) ? 70 : 96);

  // Columns: far enough apart for the heads and for the labels of the messages between them.
  const gaps = parts.slice(1).map((p, i) => widthOf(parts[i]!) / 2 + widthOf(p) / 2 + GAP);
  const rightRoom = parts.map(() => 0);
  for (const c of messages) {
    const a = col.get(c.from.path)!;
    const b = col.get(c.to.path)!;
    const need = (c.label ? edgeLabelSize(c).width - 10 : 0) + 36;
    if (a === b) rightRoom[a] = Math.max(rightRoom[a]!, need + SELF_W);
    else {
      const [lo, hi] = a < b ? [a, b] : [b, a];
      const have = gaps.slice(lo, hi).reduce((s, g) => s + g, 0);
      if (have < need) gaps[hi - 1]! += need - have;
    }
  }
  rightRoom.forEach((r, i) => {
    if (i < gaps.length && gaps[i]! < r) gaps[i] = r;
  });
  const xs: number[] = [];
  let x = PAD + widthOf(parts[0] ?? seq) / 2;
  parts.forEach((_, i) => {
    xs.push(Math.round(x));
    x += gaps[i] ?? 0;
  });

  // Rows: walk the statements in order.
  let y = PAD + headH + 24;
  const edges: ViewEdge[] = [];
  const noteNodes: ViewNode[] = [];
  const decor: SequenceDecor = { slots: [], activations: [], fragments: [] };
  const open = new Map<string, number[]>(); // participant -> start y of its open bars, innermost last
  // When each participant last sent a message: a call never answered ends its bar there.
  const lastSent = new Map<string, number>();
  const depth = (p: string) => open.get(p)?.length ?? 0;
  const barX = (p: string, d = depth(p)) => xs[col.get(p)!]! + (d > 0 ? (d - 1) * 4 : 0);
  /** Where a line leaves or reaches a participant: the side of its bars, if any are open. Nested ones stand out to the right, so on the left it is the outermost's: further in, its head would be under that one. */
  const edgeX = (p: string, towards: number) => {
    const d = depth(p);
    const cx = barX(p);
    return d > 0 ? (towards > cx ? cx + BAR / 2 : barX(p, 1) - BAR / 2) : cx;
  };
  const used = new Set<string>();
  const close = (p: string, at: number) => {
    const s = open.get(p)?.pop();
    if (s === undefined) return;
    const d = depth(p) + 1;
    decor.activations.push({ participant: p, x: barX(p, d) - BAR / 2, y: s, width: BAR, height: Math.max(12, at - s) });
  };

  const walk = (list: Step[], track: Set<string>, owner: string) => {
    for (const st of list) {
      // The place in time before this statement: where a drop just above its row lands.
      const before = st.kind === 'message' ? st.c.id : st.el.path;
      decor.slots.push({ y: Math.round(y + (st.kind === 'message' ? ROW / 2 : 9)), owner, before });
      if (st.kind === 'message') {
        const c = st.c;
        const a = c.from.path;
        const b = c.to.path;
        track.add(a), track.add(b), used.add(c.id);
        // A label of more lines, or of larger words, stands higher over its line.
        const size = edgeLabelSize(c);
        const more = Math.max(0, size.height - 16);
        y += ROW + more;
        const kind = c.message ?? 'call';
        lastSent.set(a, y + (a === b ? SELF_H : 0));
        let points: { x: number; y: number }[];
        if (a === b) {
          const x0 = edgeX(a, Infinity);
          if (kind === 'call') (open.get(a) ?? open.set(a, []).get(a)!).push(y + SELF_H - 4);
          const x1 = edgeX(a, Infinity);
          points = [{ x: x0, y }, { x: x0 + SELF_W, y }, { x: x0 + SELF_W, y: y + SELF_H }, { x: x1, y: y + SELF_H }];
          if (kind === 'call') close(a, y + SELF_H + 10);
          y += SELF_H;
        } else {
          if (kind === 'return') close(a, y);
          const x0 = edgeX(a, xs[col.get(b)!]!);
          if (kind === 'call') (open.get(b) ?? open.set(b, []).get(b)!).push(y);
          const x1 = edgeX(b, x0);
          points = [{ x: x0, y }, { x: x1, y }];
        }
        const e: ViewEdge = { id: c.id, connection: c.id, source: a, target: b, direction: c.direction, points };
        if (c.label) {
          e.label = c.label;
          const s = size;
          const mid = a === b ? { x: points[1]!.x + 6 + s.width / 2, y: Math.min(y - SELF_H / 2, y + 12 - s.height / 2) } : { x: (points[0]!.x + points[1]!.x) / 2, y: y - 2 - s.height / 2 };
          e.labelBox = { x: Math.round(mid.x - s.width / 2), y: Math.round(mid.y - s.height / 2), width: s.width, height: s.height };
        }
        edges.push(e);
      } else if (st.kind === 'note') {
        const w = Math.min(240, textWidth(st.el.label) + 28);
        const h = 34 + (lineCount(st.el.label) - 1) * 16;
        y += 14;
        const at = st.on !== undefined && col.has(st.on) ? xs[col.get(st.on)!]! : xs[0] ?? PAD;
        if (st.on) track.add(st.on);
        noteNodes.push({ id: st.el.path, role: 'element', element: st.el.path, label: st.el.label, drillable: false, x: Math.round(at + 14), y: Math.round(y), width: w, height: h, ports: [] });
        y += h;
      } else {
        const mine = new Set<string>();
        const top = (y += 18);
        // Larger words need a larger tab, and room under the later parts' guards.
        const size = (fontSizeOf(st.el) ?? 11.5) / 11.5;
        const tabH = Math.round(TAB_H * Math.max(1, size));
        y += tabH;
        const frame: SequenceDecor['fragments'][number] = { element: st.el.path, kind: st.el.kind, x: 0, y: top, width: 0, height: 0, tab: { width: Math.round(textWidth(st.el.kind, true) * size) + 24, height: tabH }, parts: [] };
        st.parts.forEach((p, i) => {
          if (i > 0) y += 24 + tabH - TAB_H;
          frame.parts.push({ y: i === 0 ? top : y - 14 - (tabH - TAB_H), ...(p.guard ? { guard: p.guard } : {}), ...(p.owner !== st.el.path ? { element: p.owner } : {}) });
          walk(p.steps, mine, p.owner);
        });
        y += 18;
        frame.height = y - top;
        mine.forEach((m) => track.add(m));
        const cols = [...mine].map((m) => col.get(m)!).filter((n) => n !== undefined);
        const lo = cols.length ? Math.min(...cols) : 0;
        const hi = cols.length ? Math.max(...cols) : 0;
        const guards = Math.max(0, ...frame.parts.map((p) => (p.guard ? textWidth(`[${p.guard.replace(/\n/g, ' ')}]`, true) * size : 0)));
        if (parts.length) {
          frame.x = xs[lo]! - Math.max(36, widthOf(parts[lo]!) / 2 - 10);
          const right = xs[hi]! + Math.max(36, widthOf(parts[hi]!) / 2 - 10) + (rightRoom[hi] && hi === parts.length - 1 ? rightRoom[hi]! : 0);
          frame.width = Math.max(right - frame.x, frame.tab.width + guards + 30);
        } else {
          // No participants yet (a new sequence page): the frame still shows, across the page.
          frame.x = PAD;
          frame.width = Math.max(EMPTY_W - 2 * PAD, frame.tab.width + guards + 30);
        }
        decor.fragments.push(frame);
      }
    }
    // The end of this body: just under its last row inside a frame, so it stays apart from the place after the frame.
    decor.slots.push({ y: Math.round(y + (owner === seqPath ? ROW / 2 : 4)), owner });
  };
  walk(steps, new Set(), seqPath);
  // Calls never answered: the bar runs to the participant's last message after it, or is short.
  for (const p of open.keys())
    while (depth(p)) {
      const start = open.get(p)![depth(p) - 1]!;
      const last = lastSent.get(p);
      close(p, last !== undefined && last > start ? last + 10 : start + 18);
    }
  // Outer fragments first, so inner ones draw on top; deeper frames are inset a little.
  decor.fragments.sort((a, b) => a.y - b.y || b.height - a.height);
  decor.slots.sort((a, b) => a.y - b.y);
  const bottom = y + 40;

  const nodes: ViewNode[] = parts.map((p, i) => {
    const w = widthOf(p);
    return { id: p.path, role: 'element', element: p.path, label: p.label, drillable: false, x: Math.round(xs[i]! - w / 2), y: PAD, width: Math.round(w), height: bottom - PAD, ports: [], lifeline: { head: headH } };
  });
  nodes.push(...noteNodes);
  // An empty sequence (a new sequence page) still has room to drop the first participants in.
  const width = Math.max(EMPTY_W - PAD, ...nodes.map((n) => n.x + n.width), ...decor.fragments.map((f) => f.x + f.width), ...edges.flatMap((e) => e.points.map((p) => p.x)), ...edges.map((e) => (e.labelBox ? e.labelBox.x + e.labelBox.width : 0))) + PAD;
  return { id: seqPath, diagram: diagram.file, title: seq.label, width: Math.round(width), height: Math.max(EMPTY_H, bottom + PAD), nodes, edges, sequence: decor };
}

/** The least room a sequence's view has, so an empty one can be drawn in. */
const EMPTY_W = 520;
const EMPTY_H = 300;

/** Whether a view id lies inside a sequence (its fragments and parts have no view of their own). */
export function insideSequence(diagram: Diagram, path: string): boolean {
  for (let p = parentPath(path); p; p = parentPath(p)) if (isSequence(findElement(diagram.elements, p))) return true;
  return false;
}
