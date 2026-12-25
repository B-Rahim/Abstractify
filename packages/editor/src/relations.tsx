import type { ReactNode } from 'react';

/** The choices for a line between two tables (ADR-0044). `many-to-one` is one-to-many with the line turned around. */
export const TABLE_CHOICES = ['one-to-many', 'many-to-one', 'one-to-one', 'many-to-many'] as const;

/** Plain names for UML relations (ADR-0026), as the editor shows them. */
const LABELS: Record<string, string> = {
  association: 'Association (linked)',
  inheritance: 'Inheritance (extends)',
  realization: 'Realization (implements)',
  composition: 'Composition (owns)',
  aggregation: 'Aggregation (has)',
  dependency: 'Dependency (uses)',
  'one-to-many': 'One to many',
  'many-to-one': 'Many to one',
  'one-to-one': 'One to one',
  'many-to-many': 'Many to many',
};

export function relationLabel(r: string): string {
  return LABELS[r] ?? r;
}

/** Crow's feet: two bars for one, three toes for many. */
const FEET: Record<string, ['one' | 'many', 'one' | 'many']> = {
  'one-to-many': ['one', 'many'],
  'many-to-one': ['many', 'one'],
  'one-to-one': ['one', 'one'],
  'many-to-many': ['many', 'many'],
};

/** A short line with a relation's head, as a picture (ADR-0026). */
export function RelationGlyph({ relation }: { relation: string }) {
  if (relation in FEET) {
    const [from, to] = FEET[relation]!;
    return (
      <svg width="42" height="20" viewBox="0 0 42 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <path d={`M2,10 H40 ${from === 'one' ? 'M6,5 V15 M10,5 V15' : 'M13,10 L2,4 M13,10 L2,16'} ${to === 'one' ? 'M36,5 V15 M32,5 V15' : 'M29,10 L40,4 M29,10 L40,16'}`} />
      </svg>
    );
  }
  const dashed = relation === 'realization' || relation === 'dependency' || relation === 'create';
  const head: Record<string, ReactNode> = {
    plain: <path d="M32,6 L40,10 L32,14 z" fill="currentColor" />,
    inheritance: <path d="M30,4 L40,10 L30,16 z" fill="var(--panel, #fff)" />,
    realization: <path d="M30,4 L40,10 L30,16 z" fill="var(--panel, #fff)" />,
    composition: <path d="M2,10 L9,5 L16,10 L9,15 z" fill="currentColor" />,
    aggregation: <path d="M2,10 L9,5 L16,10 L9,15 z" fill="var(--panel, #fff)" />,
    dependency: <path d="M32,5 L40,10 L32,15" fill="none" />,
    create: <path d="M22,5 L30,10 L22,15 M30,4 h11 v12 h-11 z" fill="none" />,
    destroy: <path d="M24,6 L32,10 L24,14 z M33,5 l8,10 m0,-10 l-8,10" fill="currentColor" />,
    association: <path d="M32,5 L40,10 L32,15" fill="none" />,
  };
  const [x1, x2] = relation === 'composition' || relation === 'aggregation' ? [16, 40] : [2, relation === 'inheritance' || relation === 'realization' ? 30 : relation === 'plain' ? 34 : relation === 'create' ? 30 : relation === 'destroy' ? 26 : 40];
  return (
    <svg width="42" height="20" viewBox="0 0 42 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <line x1={x1} y1="10" x2={x2} y2="10" strokeDasharray={dashed ? '4 3' : undefined} />
      {head[relation]}
    </svg>
  );
}
