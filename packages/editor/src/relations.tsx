import type { ReactNode } from 'react';

/** Plain names for UML relations (ADR-0026), as the editor shows them. */
const LABELS: Record<string, string> = {
  association: 'Association (linked)',
  inheritance: 'Inheritance (extends)',
  realization: 'Realization (implements)',
  composition: 'Composition (owns)',
  aggregation: 'Aggregation (has)',
  dependency: 'Dependency (uses)',
};

export function relationLabel(r: string): string {
  return LABELS[r] ?? r;
}

/** A short line with a relation's head, as a picture (ADR-0026). */
export function RelationGlyph({ relation }: { relation: string }) {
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
