import { key, type ViewerBundle } from '@abstractify/viewer/data';

/**
 * The levels from a page's top down to the open one (the row above the canvas).
 * A module is edited in a view of its own, beside the page and not inside the
 * block that uses it, so its path does not say how the user got there: the
 * levels do.
 */
export interface Level {
  file: string;
  view: string;
  /** The element opened to get here, in the level before. A page's top level has none. */
  from?: string;
}

const same = (a: Level, b: { file: string; view: string }) => a.file === b.file && a.view === b.view;

/** Where a module is edited: the view of its definition, in the file that defines it. */
export function definitionOf(bundle: ViewerBundle, module: string): { file: string; view: string } | undefined {
  for (const [k, e] of Object.entries(bundle.elements)) if (e.definition && e.path === module) return { file: k.slice(0, k.length - module.length - 1), view: module };
  return undefined;
}

/** Adds the levels met from the last one down through `ids`; a module's block leads to the module's own view. */
function descend(bundle: ViewerBundle, levels: Level[], at: string, ids: string[]): Level[] {
  const out = [...levels];
  let file = out.at(-1)!.file;
  let path = at;
  for (const id of ids) {
    const from = path ? `${path}.${id}` : id;
    const module = bundle.elements[key(file, from)]?.instanceOf;
    const def = module ? definitionOf(bundle, module) : undefined;
    const next: Level = def && bundle.views[key(def.file, def.view)] ? { ...def, from } : { file, view: from, from };
    if (bundle.views[key(next.file, next.view)] && !same(next, out.at(-1)!)) out.push(next);
    file = next.file;
    path = next.view;
  }
  return out;
}

/** The levels after opening `path` from the last one; undefined when it is not inside that level. */
export function openedFrom(bundle: ViewerBundle, levels: Level[], path: string): Level[] | undefined {
  const at = levels.at(-1);
  if (!at) return undefined;
  if (at.view && !path.startsWith(`${at.view}.`)) return undefined;
  return descend(bundle, levels, at.view, path.slice(at.view ? at.view.length + 1 : 0).split('.'));
}

/** The blocks drawn right in the last level that can be opened, in the page's order, each with the levels after opening it. */
export function insideOf(bundle: ViewerBundle, levels: Level[]): { path: string; levels: Level[] }[] {
  const at = levels.at(-1);
  if (!at) return [];
  return (bundle.views[key(at.file, at.view)]?.nodes ?? []).flatMap((n) => {
    if (!n.element || !n.drillable || n.element === at.view || (n.parent && n.parent !== at.view)) return [];
    const to = openedFrom(bundle, levels, n.element);
    return to && to.length > levels.length ? [{ path: n.element, levels: to }] : [];
  });
}

/** The levels of a view opened directly (a link, the search): a module's go through a place that uses it. */
function direct(bundle: ViewerBundle, home: (file: string) => string, file: string, path: string, seen: Set<string>): Level[] {
  const top: Level = { file, view: home(file) };
  if (!path || path === top.view) return [top];
  const [root, ...rest] = path.split('.') as [string, ...string[]];
  // A page of modules shows them on its top level: they are opened from there.
  const shown = bundle.views[key(file, top.view)]?.nodes.some((n) => n.element === root);
  if (bundle.elements[key(file, root)]?.definition && !shown && !seen.has(root)) {
    const uses = Object.entries(bundle.elements)
      .filter(([, e]) => e.instanceOf === root)
      .map(([k, e]) => {
        const f = k.slice(0, k.length - e.path.length - 1);
        const inModule = !!bundle.elements[key(f, e.path.split('.')[0]!)]?.definition;
        return { file: f, path: e.path, rank: (f === file ? 0 : 1000) + (inModule ? 100 : 0) + e.path.split('.').length };
      })
      .sort((a, b) => a.rank - b.rank);
    for (const u of uses) {
      const via = direct(bundle, home, u.file, u.path, new Set([...seen, root]));
      if (same(via.at(-1)!, { file, view: root })) return descend(bundle, via, root, rest);
    }
  }
  return descend(bundle, [top], '', path.split('.'));
}

/**
 * The levels down to a place: the route taken as far as it leads there and its
 * parts still exist, else the direct ones.
 */
export function levelsTo(bundle: ViewerBundle, home: (file: string) => string, place: { file: string; view: string }, route: Level[] | undefined): Level[] {
  const end = route?.findIndex((l) => same(l, place)) ?? -1;
  if (route && end >= 0) {
    const taken = route.slice(0, end + 1);
    if (taken.every((l, i) => !!bundle.views[key(l.file, l.view)] && (i === 0 || !!bundle.elements[key(taken[i - 1]!.file, l.from!)]))) return taken;
  }
  return direct(bundle, home, place.file, place.view, new Set());
}
