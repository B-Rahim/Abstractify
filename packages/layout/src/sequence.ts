/**
 * The layout of a sequence diagram (ADR-0027): not ELK, but time. Participants
 * sit in a row in the order written; every message, note and fragment edge
 * takes the next row down, in the order of the text. Activation bars are worked
 * out from calls and returns. A `container` of participants is a box around
 * their columns, and a message can create or end the participant it reaches.
 */
import { FRAGMENT_KINDS, findElement, parentPath, walkElements, type Connection, type Diagram, type Element } from '@abstractify/core';
import { edgeLabelSize } from './elk.js';
import { fontSizeOf, lineCount, textWidth, wrappedLines } from './measure.js';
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
/** Between a group's box and what it holds, and the height of its name. */
const GROUP_PAD = 14;
const GROUP_TITLE = 24;
/** How far a note over a participant, or over several, reaches past their lines. */
const NOTE_OVER = 30;

/** A message's words as drawn: its number, if its sequence is numbered, and its label. */
function messageText(label: string | undefined, number: number | undefined): string | undefined {
  return number === undefined ? label : label ? `${number}. ${label}` : String(number);
}

/** A sequence's statements in the order written: its parts, messages, notes and fragments. */
type Step =
  | { kind: 'message'; c: Connection }
  | { kind: 'note'; el: Element; on: string[] }
  | { kind: 'fragment'; el: Element; parts: Part[] };
/** A part of a fragment. `next`: the case after it, when the part is written in the fragment itself. */
type Part = { owner: string; guard?: string | undefined; next?: string; steps: Step[] };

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
  const noteOn = new Map<string, string[]>();
  const link = (note: string, to: string) => noteOn.set(note, [...(noteOn.get(note) ?? []), to]);
  for (const c of conns) {
    if (notes.has(c.from.path) && !notes.has(c.to.path)) link(c.from.path, c.to.path);
    else if (notes.has(c.to.path) && !notes.has(c.from.path)) link(c.to.path, c.from.path);
  }
  const messages = conns.filter((c) => !notes.has(c.from.path) && !notes.has(c.to.path));

  // A group: a container with participants in it, that no message reaches itself.
  const reached = new Set(messages.flatMap((c) => [c.from.path, c.to.path]));
  const isPart = (e: Element) => !notes.has(e.path) && !FRAGMENT_KINDS.has(e.kind) && e.kind !== 'case';
  const isGroup = (e: Element) => e.kind === 'container' && !reached.has(e.path) && e.children.some(isPart);

  // Statements of a body in text order: its elements (notes, fragments) and the messages written in it.
  const stepsOf = (owner: Element): Step[] => itemsOf(owner).sort((a, b) => a.at - b.at).map((i) => i.step);
  const itemsOf = (owner: Element): { at: number; step: Step }[] => {
    const items: { at: number; step: Step }[] = [];
    for (const el of owner.children) {
      // What is written inside a group happens where it is written.
      if (isGroup(el)) items.push(...itemsOf(el));
      else if (notes.has(el.path)) items.push({ at: el.span.offset, step: { kind: 'note', el, on: noteOn.get(el.path) ?? [] } });
      else if (FRAGMENT_KINDS.has(el.kind)) {
        const parts = partsOf(el);
        items.push({ at: el.span.offset, step: { kind: 'fragment', el, parts } });
      }
      // Messages written in a participant's braces, or in a case outside a fragment, still happen.
      else if (!isSequence(el)) items.push(...itemsOf(el));
    }
    for (const c of messages) if (c.owner === owner.path) items.push({ at: c.span.offset, step: { kind: 'message', c } });
    return items;
  };
  /** A fragment's parts: its cases, and what is written beside them, which is a part of its own so that no step is lost. */
  const partsOf = (el: Element): Part[] => {
    const cases = el.children.filter((c) => c.kind === 'case');
    const loose = itemsOf({ ...el, children: el.children.filter((c) => c.kind !== 'case') }).sort((a, b) => a.at - b.at);
    if (!cases.length) return [{ owner: el.path, guard: el.guard, steps: loose.map((i) => i.step) }];
    const parts: Part[] = [];
    let from = -Infinity;
    for (const c of [...cases, undefined]) {
      const to = c?.span.offset ?? Infinity;
      const steps = loose.filter((i) => i.at > from && i.at < to).map((i) => i.step);
      // Before the first case it is under the fragment's own words.
      if (steps.length) parts.push({ owner: el.path, guard: from === -Infinity ? el.guard : undefined, ...(c ? { next: c.path } : {}), steps });
      if (c) parts.push({ owner: c.path, guard: c.guard, steps: stepsOf(c) });
      from = to;
    }
    return parts;
  };
  const steps = stepsOf(seq);

  // The messages in time: their numbers, and which one a participant is first and last in.
  const inTime = (list: Step[]): Connection[] => list.flatMap((s) => (s.kind === 'message' ? [s.c] : s.kind === 'fragment' ? s.parts.flatMap((p) => inTime(p.steps)) : []));
  const told = inTime(steps);
  const number = new Map(seq.numbered ? told.map((c, i) => [c.id, i + 1]) : []);
  const first = new Map<string, Connection>();
  const last = new Map<string, Connection>();
  for (const c of told) for (const p of [c.from.path, c.to.path]) (first.has(p) || first.set(p, c), last.set(p, c));
  /** Whether a message brings its target in: nothing reached it before. */
  const creates = (c: Connection) => c.message === 'create' && c.from.path !== c.to.path && first.get(c.to.path) === c;
  const sizeOf = (c: Connection) => edgeLabelSize(c, messageText(c.label, number.get(c.id)));

  // Participants: the sequence's own elements and those of its groups, then anything outside it that a message reaches.
  const parts: Element[] = [];
  const groups: { el: Element; from: number; to: number; inside: number }[] = [];
  /** Adds a body's participants; returns how many groups are nested in it. */
  const collect = (list: Element[]): number => {
    let deepest = 0;
    for (const el of list.filter(isPart)) {
      if (!isGroup(el)) {
        parts.push(el);
        continue;
      }
      const g = { el, from: parts.length, to: 0, inside: 0 };
      groups.push(g);
      g.inside = collect(el.children);
      g.to = parts.length - 1;
      deepest = Math.max(deepest, g.inside + 1);
    }
    return deepest;
  };
  const top = PAD + collect(seq.children) * GROUP_TITLE;
  const known = new Set(parts.map((p) => p.path));
  for (const c of messages)
    for (const p of [c.from.path, c.to.path]) {
      if (known.has(p)) continue;
      const el = findElement(diagram.elements, p);
      if (el) (parts.push(el), known.add(p));
    }
  const col = new Map(parts.map((p, i) => [p.path, i]));
  const headH = (parts.some((p) => tallHead(p)) ? ACTOR_HEAD : HEAD) + (Math.max(1, ...parts.map((p) => lineCount(p.label))) - 1) * 16;
  const widthOf = (p: Element) => Math.max(textWidth(p.label) + (p.shape === 'queue' ? 44 : 28), tallHead(p) ? 70 : 96);

  // Columns: far enough apart for the heads and for the labels of the messages between them.
  const gaps = parts.slice(1).map((p, i) => widthOf(parts[i]!) / 2 + widthOf(p) / 2 + GAP);
  const rightRoom = parts.map(() => 0);
  /** How many fragments a message is in: each stands a little further out around its words. */
  const framesAround = new Map<string, number>();
  const countFrames = (list: Step[], n: number): void => list.forEach((s) => (s.kind === 'message' ? framesAround.set(s.c.id, n) : s.kind === 'fragment' && s.parts.forEach((p) => countFrames(p.steps, n + 1))));
  countFrames(steps, 0);
  for (const c of messages) {
    const a = col.get(c.from.path)!;
    const b = col.get(c.to.path)!;
    // A participant that is created stands in the row: the line ends at its side.
    const need = (messageText(c.label, number.get(c.id)) ? sizeOf(c).width - 10 : 0) + 36 + (creates(c) ? widthOf(parts[b]!) / 2 : 0);
    if (a === b) rightRoom[a] = Math.max(rightRoom[a]!, need + SELF_W + 10 * (framesAround.get(c.id) ?? 0));
    else {
      const [lo, hi] = a < b ? [a, b] : [b, a];
      const have = gaps.slice(lo, hi).reduce((s, g) => s + g, 0);
      if (have < need) gaps[hi - 1]! += need - have;
    }
  }
  rightRoom.forEach((r, i) => {
    if (i < gaps.length && gaps[i]! < r) gaps[i] = r;
  });
  // A group's sides stand between its columns and the next ones; a name longer than its columns makes room for itself.
  const sideOf = (g: (typeof groups)[number]) => GROUP_PAD * (g.inside + 1);
  for (const g of groups) {
    if (g.from > 0) gaps[g.from - 1]! += GROUP_PAD;
    if (g.to < gaps.length) gaps[g.to]! += GROUP_PAD;
    const width = widthOf(parts[g.from]!) / 2 + gaps.slice(g.from, g.to).reduce((s, w) => s + w, 0) + widthOf(parts[g.to]!) / 2 + 2 * sideOf(g);
    const short = textWidth(g.el.label) * ((fontSizeOf(g.el) ?? 13) / 13) + 28 - width;
    if (short > 0) rightRoom[g.to] = Math.max(rightRoom[g.to]!, widthOf(parts[g.to]!) / 2 + short);
    if (short > 0 && g.to < gaps.length) gaps[g.to]! += short;
  }
  // Notes: beside their participant, or over it or several.
  const noteSpot = (el: Element, on: string[], xs: number[]) => {
    const cols = on.map((p) => col.get(p)).filter((n) => n !== undefined);
    const [a, b] = [xs[Math.min(...cols)] ?? xs[0] ?? PAD, xs[Math.max(...cols)] ?? xs[0] ?? PAD];
    const text = Math.min(240, textWidth(el.label) + 28);
    const over = cols.length > 1 || el.side === 'over';
    const width = over ? Math.max(text, b - a + 2 * NOTE_OVER) : text;
    return { x: over ? (a + b) / 2 - width / 2 : el.side === 'left' ? a - 14 - width : a + 14, width };
  };

  const xs: number[] = [];
  let x = 0;
  parts.forEach((_, i) => {
    xs.push(Math.round(x));
    x += gaps[i] ?? 0;
  });
  // The leftmost of it all, a head, a group or a note, stands at the padding.
  const lefts = [
    -widthOf(parts[0] ?? seq) / 2,
    ...groups.map((g) => xs[g.from]! - widthOf(parts[g.from]!) / 2 - sideOf(g)),
    ...[...walkElements(seq.children)].filter((e) => notes.has(e.path)).map((e) => noteSpot(e, noteOn.get(e.path) ?? [], xs).x),
  ];
  const shift = Math.round(PAD - Math.min(...lefts));
  xs.forEach((v, i) => (xs[i] = v + shift));

  // Rows: walk the statements in order.
  let y = top + headH + 24;
  const edges: ViewEdge[] = [];
  const noteNodes: ViewNode[] = [];
  const decor: SequenceDecor = { slots: [], activations: [], fragments: [], groups: [] };
  /** Where a participant's head stands, when a message creates it, and where messages end it. */
  const headAt = new Map<string, number>();
  const crosses = new Map<string, number[]>();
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
  const close = (p: string, at: number) => {
    const s = open.get(p)?.pop();
    if (s === undefined) return;
    const d = depth(p) + 1;
    decor.activations.push({ participant: p, x: barX(p, d) - BAR / 2, y: s, width: BAR, height: Math.max(12, at - s) });
  };

  /** What a fragment holds: the columns it reaches, and how far its notes stand out. */
  type Reach = { cols: Set<string>; lo: number; hi: number };
  const walk = (list: Step[], track: Reach, body: string, next?: string) => {
    for (const st of list) {
      // The place in time before this statement: where a drop just above its row lands.
      const before = st.kind === 'message' ? st.c.id : st.el.path;
      const owner = st.kind === 'message' ? st.c.owner : parentPath(st.el.path);
      decor.slots.push({ y: Math.round(y + (st.kind === 'message' ? ROW / 2 : 9)), owner, before });
      if (st.kind === 'message') {
        const c = st.c;
        const a = c.from.path;
        const b = c.to.path;
        track.cols.add(a), track.cols.add(b);
        // A label of more lines, or of larger words, stands higher over its line.
        const label = messageText(c.label, number.get(c.id));
        const size = sizeOf(c);
        const more = Math.max(0, size.height - 16);
        const made = creates(c);
        // A head in the row needs its half above and under the line.
        y += Math.max(ROW + more, made ? headH / 2 + 16 : 0);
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
          const from = Math.sign(x0 - xs[col.get(b)!]!);
          // The end of a participant closes its bars, and the line stops at its cross.
          if (kind === 'destroy') while (depth(b)) close(b, y);
          const x1 = made ? xs[col.get(b)!]! + (from * widthOf(parts[col.get(b)!]!)) / 2 : kind === 'destroy' ? xs[col.get(b)!]! + from * CROSS : edgeX(b, x0);
          points = [{ x: Math.round(x0), y }, { x: Math.round(x1), y }];
        }
        if (made) {
          headAt.set(b, y - headH / 2);
          // The whole head stands in the frames around its message.
          const [at, half] = [xs[col.get(b)!]!, widthOf(parts[col.get(b)!]!) / 2];
          track.lo = Math.min(track.lo, at - half);
          track.hi = Math.max(track.hi, at + half);
        }
        if (kind === 'destroy') {
          const at = a === b ? y + 12 : y;
          if (a === b) while (depth(b)) close(b, at);
          (crosses.get(b) ?? crosses.set(b, []).get(b)!).push(at);
        }
        const e: ViewEdge = { id: c.id, connection: c.id, source: a, target: b, direction: c.direction, points };
        if (c.label) e.label = c.label;
        if (label && label !== c.label) e.text = label;
        if (label) {
          const s = size;
          const mid = a === b ? { x: points[1]!.x + 6 + s.width / 2, y: Math.min(y - SELF_H / 2, y + 12 - s.height / 2) } : { x: (points[0]!.x + points[1]!.x) / 2, y: y - 2 - s.height / 2 };
          e.labelBox = { x: Math.round(mid.x - s.width / 2), y: Math.round(mid.y - s.height / 2), width: s.width, height: s.height };
          // The words of a message to itself stand beside its line: the frames around it hold them too.
          if (a === b) track.hi = Math.max(track.hi, e.labelBox.x + s.width);
        }
        edges.push(e);
        // Room for the rest of a new head, and for a cross.
        if (made) y += headH / 2;
        else if (kind === 'destroy' && a === b) y += 12;
      } else if (st.kind === 'note') {
        const spot = noteSpot(st.el, st.on, xs);
        const h = 34 + (wrappedLines(st.el.label, Math.round(spot.width) - 26) - 1) * 16;
        y += 14;
        for (const p of st.on) if (col.has(p)) track.cols.add(p);
        track.lo = Math.min(track.lo, spot.x);
        track.hi = Math.max(track.hi, spot.x + spot.width);
        noteNodes.push({ id: st.el.path, role: 'element', element: st.el.path, label: st.el.label, drillable: false, x: Math.round(spot.x), y: Math.round(y), width: Math.round(spot.width), height: h, ports: [] });
        y += h;
      } else {
        const mine: Reach = { cols: new Set(), lo: Infinity, hi: -Infinity };
        const start = (y += 18);
        // Larger words need a larger tab, and room under the later parts' guards.
        const size = (fontSizeOf(st.el) ?? 11.5) / 11.5;
        const tabH = Math.round(TAB_H * Math.max(1, size));
        y += tabH;
        const frame: SequenceDecor['fragments'][number] = { element: st.el.path, kind: st.el.kind, x: 0, y: start, width: 0, height: 0, tab: { width: Math.round(textWidth(st.el.kind, true) * size) + 24, height: tabH }, parts: [] };
        st.parts.forEach((p, i) => {
          if (i > 0) y += 24 + tabH - TAB_H;
          frame.parts.push({ y: i === 0 ? start : y - 14 - (tabH - TAB_H), ...(p.guard ? { guard: p.guard } : {}), ...(p.owner !== st.el.path ? { element: p.owner } : {}) });
          walk(p.steps, mine, p.owner, p.next);
        });
        y += 18;
        frame.height = y - start;
        mine.cols.forEach((m) => track.cols.add(m));
        track.lo = Math.min(track.lo, mine.lo - 10);
        track.hi = Math.max(track.hi, mine.hi + 10);
        const cols = [...mine.cols].map((m) => col.get(m)!).filter((n) => n !== undefined);
        const lo = cols.length ? Math.min(...cols) : 0;
        const hi = cols.length ? Math.max(...cols) : 0;
        const guards = Math.max(0, ...frame.parts.map((p) => (p.guard ? textWidth(`[${p.guard.replace(/\n/g, ' ')}]`, true) * size : 0)));
        if (parts.length) {
          frame.x = Math.round(Math.min(xs[lo]! - Math.max(36, widthOf(parts[lo]!) / 2 - 10), mine.lo - 10));
          const right = Math.max(mine.hi + 10, xs[hi]! + Math.max(36, widthOf(parts[hi]!) / 2 - 10) + (rightRoom[hi] && hi === parts.length - 1 ? rightRoom[hi]! : 0));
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
    decor.slots.push({ y: Math.round(y + (body === seqPath ? ROW / 2 : 4)), owner: body, ...(next ? { before: next } : {}) });
  };
  walk(steps, { cols: new Set(), lo: 0, hi: 0 }, seqPath);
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
    const from = Math.round(headAt.get(p.path) ?? top);
    const ends = crosses.get(p.path);
    // It stops at its cross, unless a message still reaches it after that (in another case of an alt).
    const over = ends && last.get(p.path)?.message === 'destroy' && last.get(p.path)!.to.path === p.path;
    return { id: p.path, role: 'element', element: p.path, label: p.label, drillable: false, x: Math.round(xs[i]! - w / 2), y: from, width: Math.round(w), height: Math.round(over ? ends.at(-1)! : bottom) - from, ports: [], lifeline: { head: headH, ...(ends ? { crosses: ends.map((v) => Math.round(v) - from) } : {}) } };
  });
  nodes.push(...noteNodes);
  for (const g of groups) {
    const [side, lo, hi] = [sideOf(g), parts[g.from]!, parts[g.to]!];
    const x0 = Math.round(xs[g.from]! - widthOf(lo) / 2 - side);
    const x1 = Math.round(xs[g.to]! + Math.max(widthOf(hi) / 2, rightRoom[g.to]!) + side);
    const y0 = top - (g.inside + 1) * GROUP_TITLE;
    decor.groups.push({ element: g.el.path, label: g.el.label, x: x0, y: y0, width: x1 - x0, height: Math.round(bottom + (g.inside + 1) * 8 - y0) });
  }
  // An empty sequence (a new sequence page) still has room to drop the first participants in.
  const width = Math.max(EMPTY_W - PAD, ...nodes.map((n) => n.x + n.width), ...[...decor.fragments, ...decor.groups].map((f) => f.x + f.width), ...edges.flatMap((e) => e.points.map((p) => p.x)), ...edges.map((e) => (e.labelBox ? e.labelBox.x + e.labelBox.width : 0))) + PAD;
  return { id: seqPath, diagram: diagram.file, title: seq.label, width: Math.round(width), height: Math.max(EMPTY_H, bottom + PAD, ...decor.groups.map((g) => g.y + g.height + PAD)), nodes, edges, sequence: decor };
}

/** The least room a sequence's view has, so an empty one can be drawn in. */
const EMPTY_W = 520;
const EMPTY_H = 300;
/** Half a cross: where a line to a participant's end stops. */
const CROSS = 8;

/** Whether a view id lies inside a sequence (its fragments and parts have no view of their own). */
export function insideSequence(diagram: Diagram, path: string): boolean {
  for (let p = parentPath(path); p; p = parentPath(p)) if (isSequence(findElement(diagram.elements, p))) return true;
  return false;
}
