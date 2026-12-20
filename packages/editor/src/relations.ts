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
