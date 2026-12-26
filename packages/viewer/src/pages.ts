import { key, type Place, type ViewerBundle } from './data';

type Page = ViewerBundle['diagrams'][number];
const name = (d: Page) => d.file.replace(/\.abs$/, '');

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

/** The levels from the page down to the one shown, as the row above the drawing names them. */
export function levelsTo(bundle: ViewerBundle, place: Place): { label: string; view: string }[] {
  const out = [{ label: bundle.diagrams.find((d) => d.file === place.file)?.title ?? 'Top', view: '' }];
  if (!place.view) return out;
  const home = pageHome(bundle, place.file);
  const segs = place.view.split('.');
  for (let i = 1; i <= segs.length; i++) {
    const path = segs.slice(0, i).join('.');
    if (path === home) continue; // the page itself
    const el = bundle.elements[key(place.file, path)];
    if (el && bundle.views[key(place.file, path)]) out.push({ label: el.label, view: path });
  }
  return out;
}

/** What the browser tab says: the level shown first, since a tab cuts off the end. */
export const tabTitle = (levels: { label: string }[]): string => levels.map((l) => l.label).reverse().join(' - ');

/** The pages of one kind: a menu of the exported viewer. */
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
  for (const [label, kinds] of [['Architecture', [undefined]], ['Flows', ['flowchart', 'sequence']], ['Classes', ['class']], ['Entities', ['entity']]] as [string, Page['page'][]][]) {
    const pages = diagrams.filter((d) => kinds.includes(d.page));
    if (!pages.length) continue;
    pages.sort((a, b) => Number(b === main) - Number(a === main) || (name(a) < name(b) ? -1 : 1));
    groups.push({ label, pages });
  }
  return groups.sort((a, b) => Number(b.pages.includes(main!)) - Number(a.pages.includes(main!)));
}

/** A page in its group's menu. */
export interface PageRow {
  file: string;
  title: string;
  /** The title without the group's own name in front: `Camera`, for `Classes: camera` in Classes. */
  label: string;
  /** `classes-camera` is a detail of `classes`, which is its overview. */
  detail: boolean;
  overview: boolean;
}

/** The rows of a group's menu; with `find`, only the pages whose title holds it, and no levels. */
export function pageRows(group: PageGroup, find = ''): PageRow[] {
  const q = find.trim().toLowerCase();
  const prefix = `${group.label}: `.toLowerCase();
  const under = (a: Page, b: Page) => a !== b && name(a).startsWith(`${name(b)}-`);
  return group.pages
    .filter((d) => d.title.toLowerCase().includes(q))
    .map((d) => {
      const rest = d.title.toLowerCase().startsWith(prefix) ? d.title.slice(prefix.length).trim() : '';
      return {
        file: d.file,
        title: d.title,
        label: rest ? rest[0]!.toUpperCase() + rest.slice(1) : d.title,
        detail: !q && group.pages.some((o) => under(d, o)),
        overview: !q && group.pages.some((o) => under(o, d)),
      };
    });
}
