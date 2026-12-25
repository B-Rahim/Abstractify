import type { ViewerBundle } from './data';

type Page = ViewerBundle['diagrams'][number];

/** The pages of one kind: a tab of the exported viewer. */
export interface PageGroup {
  label: string;
  pages: Page[];
}

/**
 * The pages by kind, the main page's kind first. In a group the pages follow
 * their names, so `classes` comes before `classes-camera`; the main page leads.
 */
export function pageGroups(diagrams: Page[]): PageGroup[] {
  const groups: PageGroup[] = [];
  const main = diagrams[0];
  const name = (d: Page) => d.file.replace(/\.abs$/, '');
  for (const [label, kind] of [['Architecture', undefined], ['Flows', 'sequence'], ['Classes', 'class']] as const) {
    const pages = diagrams.filter((d) => d.page === kind);
    if (!pages.length) continue;
    pages.sort((a, b) => Number(b === main) - Number(a === main) || (name(a) < name(b) ? -1 : 1));
    groups.push({ label, pages });
  }
  return groups.sort((a, b) => Number(b.pages.includes(main!)) - Number(a.pages.includes(main!)));
}
