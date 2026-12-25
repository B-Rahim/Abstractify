import type { ElementInfo } from './data';

type ClassBox = NonNullable<ElementInfo['classBox']>;

/** What a class box says it is: each has its own colour and icon (ADR-0040). */
export type ClassType = 'class' | 'interface' | 'data' | 'error' | 'entity';

const WORDS: Record<Exclude<ClassType, 'class' | 'entity'>, readonly string[]> = {
  interface: ['interface', 'protocol', 'trait'],
  data: ['data', 'dataclass', 'data class', 'model', 'entity', 'record', 'struct', 'table', 'type', 'value', 'value object', 'dto', 'enum', 'enumeration'],
  error: ['error', 'exception', 'fault'],
};

/** A table of an entity diagram (ADR-0044): rows with keys, no methods. */
export const isTable = (shape: string | undefined): boolean => shape === 'entity' || shape === 'link-table';

/** From what is written, its shape and its stereotype, never guessed from its rows: so the text can always change it. */
export function classType(shape: string, stereotype: string | undefined): ClassType {
  if (isTable(shape)) return 'entity';
  const word = stereotype?.trim().toLowerCase();
  for (const [type, words] of Object.entries(WORDS)) if (word && words.includes(word)) return type as ClassType;
  return shape === 'interface' ? 'interface' : 'class';
}

/** The heads of a loose line that will connect tables: the same as core's `lineLook` gives the connection. */
export function looseHeads(direction: 'forward' | 'both' | 'none', relation: string | undefined): { source: string; target: string } {
  if (relation === 'one-to-many') return { source: 'cf-one-required', target: 'crowfoot' };
  if (relation === 'one-to-one') return { source: 'cf-one-required', target: 'cf-one-required' };
  if (relation === 'many-to-many') return { source: 'crowfoot', target: 'crowfoot' };
  return { source: direction === 'both' ? 'arrow' : 'none', target: direction === 'none' ? 'none' : 'arrow' };
}

/** 24 x 24, drawn as lines. */
export const CLASS_ICONS: Record<ClassType, string> = {
  class: 'M4 4h16v16H4z M4 10h16',
  interface: 'M14 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0z M14 12h7',
  data: 'M4 5h16v14H4z M4 10h16 M4 14.5h16 M10 10v9',
  entity: 'M4 5h16v14H4z M4 10h16 M4 14.5h16 M10 10v9',
  error: 'M12 4 21 20H3z M12 10v4.5 M12 17.2v.3',
};

/** An empty part takes 12 px in the layout; a class with one filled part shows that part in the middle of the room. */
const HALF_EMPTY = 6;

/**
 * The box as it is drawn. Compartments with nothing in them are not shown: a
 * class without rows is its name alone, one with only fields or only methods
 * has no line between them. The size stays the layout's.
 */
export function shownBox(box: ClassBox, height: number): ClassBox & { split: boolean } {
  const [fields, methods] = [box.fields.length > 0, box.methods.length > 0];
  if (!fields && !methods) return { ...box, head: height, split: false };
  if (fields && methods) return { ...box, split: true };
  return fields ? { ...box, fieldsTop: box.fieldsTop + HALF_EMPTY, split: false } : { ...box, methodsTop: box.methodsTop - HALF_EMPTY, split: false };
}

/** The size of a class's name when the canvas is too far out for its rows: as large as fits, never smaller than usual. */
export function farSize(label: string, width: number, height: number): number {
  const lines = label.split('\n');
  const longest = Math.max(...lines.map((l) => l.length), 1);
  return Math.round(Math.max(13, Math.min(30, (width - 16) / (longest * 0.62), (height - 8) / (lines.length * 1.25))));
}
