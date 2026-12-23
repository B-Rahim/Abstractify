import { formatText, parseFile } from '@abstractify/core';

/** Replaces the lines [from, to) of the base. */
interface Hunk {
  from: number;
  to: number;
  lines: string[];
}

/** The formatter lines up columns: a line differing only in spaces is the same line. */
const plain = (l: string) => l.replace(/\s+/g, ' ').trim();

function hunks(base: string[], next: string[]): Hunk[] | undefined {
  const [a, b] = [base.map(plain), next.map(plain)];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let [i, j] = [a.length, b.length];
  while (i > start && j > start && a[i - 1] === b[j - 1]) (i--, j--);
  const [n, m] = [i - start, j - start];
  if (n * m > 4_000_000) return undefined;
  // Longest common lines of what is left.
  const len = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) len[x]![y] = a[start + x] === b[start + y] ? len[x + 1]![y + 1]! + 1 : Math.max(len[x + 1]![y]!, len[x]![y + 1]!);
  const out: Hunk[] = [];
  let [x, y] = [0, 0];
  while (x < n || y < m) {
    if (x < n && y < m && a[start + x] === b[start + y]) {
      (x++, y++);
      continue;
    }
    const h: Hunk = { from: start + x, to: start + x, lines: [] };
    while ((x < n || y < m) && !(x < n && y < m && a[start + x] === b[start + y])) {
      if (y >= m || (x < n && len[x + 1]![y]! >= len[x]![y + 1]!)) (x++, h.to++);
      else h.lines.push(next[start + y++]!);
    }
    out.push(h);
  }
  return out;
}

/**
 * `mine` and `theirs`, two changes of `base`, as one text; undefined when they
 * touch the same lines, or when the result would not parse although `mine`
 * does (a text left unfinished while typing stays as unfinished as it was).
 */
export function mergeTexts(file: string, base: string, mine: string, theirs: string): string | undefined {
  if (plain(base) === plain(theirs)) return mine;
  const [lines, other] = [base.split('\n'), theirs.split('\n')];
  const [a, b] = [hunks(lines, mine.split('\n')), hunks(lines, other)];
  if (!a || !b) return undefined;
  for (const p of a) for (const q of b) if (p.from < q.to && q.from < p.to) return undefined;
  // An insertion in the middle of what the other replaced.
  for (const [ps, qs] of [[a, b], [b, a]] as const) for (const p of ps) for (const q of qs) if (p.from === p.to && q.from < p.from && p.from < q.to) return undefined;
  const all = [...a, ...b].sort((p, q) => p.from - q.from || p.to - q.to);
  // Lines nobody changed are taken as they have them, spaces included.
  const shown = new Map<number, string>();
  let shift = 0;
  let at = 0;
  for (const h of [...b, { from: lines.length, to: lines.length, lines: [] }]) {
    for (; at < h.from; at++) shown.set(at, other[at + shift]!);
    shift += h.lines.length - (h.to - h.from);
    at = h.to;
  }
  const out: string[] = [];
  let i = 0;
  for (const h of all) {
    for (; i < h.from; i++) out.push(shown.get(i) ?? lines[i]!);
    out.push(...h.lines);
    i = Math.max(i, h.to);
  }
  for (; i < lines.length; i++) out.push(shown.get(i) ?? lines[i]!);
  const text = out.join('\n');
  if (parseFile(file, text).diagnostics.length && !parseFile(file, mine).diagnostics.length) return undefined;
  // Written by the formatter before: written by it again.
  return formatText(file, theirs).text === theirs ? (formatText(file, text).text ?? text) : text;
}
