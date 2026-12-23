/** A location in a source file. Lines and columns are 1-based, offsets 0-based. */
export interface SourceSpan {
  file: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  offset: number;
  endOffset: number;
}

export interface Diagnostic {
  severity: 'error' | 'warning';
  /** Stable, kebab-case code, e.g. `unknown-kind`. Agents and tests match on it. */
  code: string;
  /** One sentence naming the problem, with the fix when there is an obvious one. */
  message: string;
  span: SourceSpan;
  /** Optional extra line: context, the list of valid choices, or an example. */
  help?: string;
}

export function offsetToPosition(text: string, offset: number): { line: number; column: number } {
  const starts = lineStarts(text);
  const end = Math.min(offset, text.length);
  // The last line that starts at or before it.
  let [lo, hi] = [0, starts.length - 1];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= end) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: end - starts[lo]! + 1 };
}

/** Where the lines of the texts asked about last start: a build asks for thousands of places in the same few texts. */
const known = new Map<string, number[]>();
function lineStarts(text: string): number[] {
  let starts = known.get(text);
  if (starts) return starts;
  starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  if (known.size >= 8) known.delete(known.keys().next().value!);
  known.set(text, starts);
  return starts;
}

/**
 * Formats diagnostics the way compilers do (`file:line:col: error[code]: message`),
 * a shape LLMs already know, plus an indented `help:` line. See ADR-0019.
 */
export function formatDiagnostic(d: Diagnostic): string {
  const head = `${d.span.file}:${d.span.line}:${d.span.column}: ${d.severity}[${d.code}]: ${d.message}`;
  return d.help ? `${head}\n  help: ${d.help}` : head;
}

/** Levenshtein distance, for "did you mean" suggestions. */
export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

/** The closest candidate, if it is close enough to be a likely typo. */
export function suggest(word: string, candidateList: Iterable<string>): string | undefined {
  const candidates = [...candidateList];
  let best: string | undefined;
  let bestDistance = Infinity;
  const lower = word.toLowerCase();
  for (const c of candidates) {
    const d = editDistance(lower, c.toLowerCase());
    if (d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  const limit = Math.max(1, Math.floor(word.length / 3));
  if (best !== undefined && bestDistance <= limit) return best;
  // A truncated name (`inp` for `input`) is a likely typo too.
  if (lower.length >= 2) {
    for (const c of candidates) if (c.toLowerCase().startsWith(lower)) return c;
  }
  return undefined;
}

export function didYouMean(word: string, candidates: Iterable<string>): string {
  const s = suggest(word, candidates);
  return s ? ` Did you mean \`${s}\`?` : '';
}
