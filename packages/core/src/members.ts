/**
 * Class members and relations (ADR-0026): reading a member string, the size of
 * a class box from its rows, and what a relation looks like. Pure functions,
 * shared by the layout (sizes) and the viewer (drawing), so the two agree.
 */

export type Visibility = '+' | '-' | '#' | '~';

export interface Member {
  /** The string as written. */
  text: string;
  visibility?: Visibility;
  /** The name, with a method's `(params)`. */
  name: string;
  /** After `:`, without it. */
  type?: string;
  method: boolean;
  abstract: boolean;
  static: boolean;
  /** On a table's row: what it is a key of, as written after its type (ADR-0044). */
  keys?: string[];
}

/** What a table's row can say after its type: primary key, foreign key, unique key. */
export const COLUMN_KEYS = ['PK', 'FK', 'UK'] as const;

/**
 * Reads `{abstract} +pay(amount: Money): bool` or `-id: int`. Anything that
 * does not fit is kept as its name, so a member is never refused.
 */
export function parseMember(text: string): Member {
  let s = text.trim();
  const m: Member = { text, name: s, method: false, abstract: false, static: false };
  for (;;) {
    const mod = /^\{(abstract|static)\}\s*/.exec(s);
    if (!mod) break;
    if (mod[1] === 'abstract') m.abstract = true;
    else m.static = true;
    s = s.slice(mod[0].length);
  }
  if (/^[+\-#~]/.test(s)) {
    m.visibility = s[0] as Visibility;
    s = s.slice(1).trim();
  }
  // A method's name runs to its closing parenthesis; the type follows the last `:` after it.
  const close = s.indexOf('(') >= 0 ? matchParen(s, s.indexOf('(')) : -1;
  const head = close >= 0 ? close + 1 : 0;
  const colon = s.indexOf(':', head);
  if (close >= 0) m.method = true;
  if (colon >= 0) {
    m.name = s.slice(0, colon).trim();
    const t = s.slice(colon + 1).trim();
    if (t) m.type = t;
  } else {
    m.name = s.trim();
  }
  return m;
}

/** Reads a table's row (ADR-0044): `customer_id: int FK`, `id: int PK`, `sku: string UK`; both marks for a key that is also a reference. */
export function parseColumn(text: string): Member {
  const keys = /\s((?:PK|FK|UK)(?:[\s,]+(?:PK|FK|UK))*)$/.exec(text.trimEnd());
  const m = parseMember(keys ? text.slice(0, keys.index) : text);
  return { ...m, text, ...(keys ? { keys: keys[1]!.split(/[\s,]+/) } : {}) };
}

function matchParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return i;
  }
  return s.length - 1;
}

/** The tables of an entity diagram (ADR-0044): a name and its rows, without methods. */
export const ENTITY_SHAPES: ReadonlySet<string> = new Set(['entity', 'link-table']);
/** The shapes drawn as a class box, with compartments. */
export const CLASS_SHAPES: ReadonlySet<string> = new Set(['class', 'interface', ...ENTITY_SHAPES]);

/** Row geometry of a class box, in pixels. */
export const CLASS_ROW = 18;
const PAD = 5;
const NAME_H = 30;
const STEREO_H = 15;
const EMPTY_H = 12;
/** One key mark, with the space after it. */
const KEY_W = 24;

export interface ClassBox {
  /** Height of the name part (with its «stereotype» line). */
  head: number;
  /** Top of the field rows and of the method rows. */
  fieldsTop: number;
  methodsTop: number;
  /** Height of one row. */
  row: number;
  /** Where the line under the fields is drawn. */
  divider: number;
  height: number;
  /** The room for the key marks in front of a table's rows. */
  keys?: number;
  /** The width the rows need (without the minimum). */
  contentWidth: number;
}

/**
 * The layout of a class box. `measure` gives a text's width (the layout's
 * estimate, or the browser's); rows are 12px, the name 13px bold, and all of
 * it grows with a larger `fontSize`.
 */
export function classBox(
  label: string,
  stereotype: string | undefined,
  fields: readonly Member[],
  methods: readonly Member[],
  measure: (text: string, small: boolean) => number,
  fontSize = 13,
): ClassBox {
  const k = fontSize / 13;
  const row = Math.round(CLASS_ROW * k);
  // The space around the text stays; only the text itself grows.
  const grow = (px: number) => Math.round(px * (k - 1));
  const names = label.split('\n').length;
  const head = NAME_H + (stereotype ? STEREO_H : 0) + (names - 1) * 16 + Math.max(0, grow(names * 16));
  const part = (rows: readonly Member[]) => (rows.length ? rows.length * row + PAD * 2 : EMPTY_H);
  const fieldsTop = head + PAD;
  const divider = head + part(fields);
  const methodsTop = divider + PAD;
  const height = divider + part(methods);
  const keys = Math.max(0, ...fields.map((r) => r.keys?.length ?? 0)) * KEY_W;
  const rowText = (r: Member) => `${r.visibility ?? ''} ${r.name}${r.type ? `: ${r.type}` : ''}`;
  const widest = Math.max(
    measure(label, false) + 8,
    stereotype ? measure(`«${stereotype}»`, true) : 0,
    ...[...fields, ...methods].map((r) => measure(rowText(r), false) + 6 + keys),
  );
  return { head, fieldsTop, methodsTop, row, divider, height, ...(keys ? { keys: Math.round(keys * k) } : {}), contentWidth: Math.ceil(widest * k + 24) };
}

/** What a line between classes means (ADR-0026). */
export const CLASS_RELATIONS = ['association', 'inheritance', 'realization', 'composition', 'aggregation', 'dependency'] as const;
/** What a line between tables means (ADR-0044), written from the "one" to the "many". */
export const ENTITY_RELATIONS = ['one-to-many', 'one-to-one', 'many-to-many'] as const;
export const RELATIONS = [...CLASS_RELATIONS, ...ENTITY_RELATIONS] as const;
export type Relation = (typeof RELATIONS)[number];

/**
 * The heads a line can have, with D2's names where D2 has them. The `cf-` ones
 * are crow's feet: one or none, exactly one, none or more, one or more.
 */
export const ARROWHEADS = ['none', 'arrow', 'open', 'triangle', 'diamond', 'filled-diamond', 'crowfoot', 'cf-one', 'cf-one-required', 'cf-many', 'cf-many-required'] as const;
export type Arrowhead = (typeof ARROWHEADS)[number];

export interface LineLook {
  source: Arrowhead;
  target: Arrowhead;
  dashed: boolean;
}

/**
 * How a line looks: from its relation, else from its direction; `style`
 * `source-arrowhead` / `target-arrowhead` win over both.
 */
export function lineLook(
  direction: 'forward' | 'both' | 'none',
  relation: string | undefined,
  style: Record<string, string | number | boolean> = {},
  message?: string,
): LineLook {
  let look: LineLook;
  // A sequence's message (ADR-0027): a return is dashed, and so is one that creates its target (UML); an async message has an open head.
  const kind = message === 'return' || message === 'create' ? 'return' : message === 'async' ? 'async' : relation;
  switch (kind) {
    case 'return':
      look = { source: 'none', target: 'open', dashed: true };
      break;
    case 'async':
      look = { source: 'none', target: 'open', dashed: false };
      break;
    case 'inheritance':
      look = { source: 'none', target: 'triangle', dashed: false };
      break;
    case 'realization':
      look = { source: 'none', target: 'triangle', dashed: true };
      break;
    case 'composition':
      look = { source: 'filled-diamond', target: 'none', dashed: false };
      break;
    case 'aggregation':
      look = { source: 'diamond', target: 'none', dashed: false };
      break;
    case 'dependency':
      look = { source: 'none', target: 'open', dashed: true };
      break;
    case 'one-to-many':
      look = { source: 'cf-one-required', target: 'crowfoot', dashed: false };
      break;
    case 'one-to-one':
      look = { source: 'cf-one-required', target: 'cf-one-required', dashed: false };
      break;
    case 'many-to-many':
      look = { source: 'crowfoot', target: 'crowfoot', dashed: false };
      break;
    case 'association':
      look = { source: direction === 'both' ? 'open' : 'none', target: direction === 'none' ? 'none' : 'open', dashed: false };
      break;
    default:
      look = { source: direction === 'both' ? 'arrow' : 'none', target: direction === 'none' ? 'none' : 'arrow', dashed: false };
  }
  const head = (v: unknown): Arrowhead | undefined => ((ARROWHEADS as readonly string[]).includes(String(v)) ? (String(v) as Arrowhead) : undefined);
  const s = head(style['source-arrowhead']);
  const t = head(style['target-arrowhead']);
  if (s) look.source = s;
  if (t) look.target = t;
  return look;
}

/** Relations drawn with the parent above the child: the layout reverses them. */
export function pointsUp(relation: string | undefined): boolean {
  return relation === 'inheritance' || relation === 'realization';
}
