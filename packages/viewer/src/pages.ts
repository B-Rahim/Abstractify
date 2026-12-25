import { key, type Place, type ViewerBundle } from './data';

type Page = ViewerBundle['diagrams'][number];

/** The view a page opens on: a sequence page opens in its sequence, unless something else stands beside it (ADR-0028). */
export function pageHome(bundle: ViewerBundle, file: string): string {
  if (bundle.diagrams.find((d) => d.file === file)?.page !== 'sequence') return '';
  const nodes = bundle.views[key(file, '')]?.nodes ?? [];
  const only = nodes.length === 1 ? nodes[0]!.id : '';
  return bundle.views[key(file, only)]?.sequence ? only : '';
}

/** Where a place is shown: the top level of a page is the view it opens on. */
export function shownPlace(bundle: ViewerBundle, p: Place): Place {
  const home = p.view ? '' : pageHome(bundle, p.file);
  if (!home) return p;
  return p.selected && p.selected !== home ? { file: p.file, view: home, selected: p.selected } : { file: p.file, view: home };
}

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
