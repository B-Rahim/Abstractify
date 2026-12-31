import type { Anchor, Arrow, ArrowEnd, ConnectionInfo, ElementInfo, ShowSetup, View, ViewerBundle, ViewNode, ViewPort } from '@abstractify/layout';

export type { Anchor, Arrow, ArrowEnd, ConnectionInfo, ElementInfo, ShowSetup, View, ViewerBundle, ViewNode, ViewPort };

/** Reads the bundle the CLI embedded in the page. In dev, fetches a sample. */
export async function loadBundle(): Promise<ViewerBundle> {
  const el = document.getElementById('abstractify-data');
  const raw = el?.textContent?.trim() ?? '';
  if (raw && !raw.startsWith('__ABSTRACTIFY')) return JSON.parse(raw) as ViewerBundle;
  const res = await fetch('/dev-bundle.json');
  if (!res.ok) throw new Error('No diagram data in this page. Export it with `abstract export`.');
  return (await res.json()) as ViewerBundle;
}

export const key = (file: string, id: string) => `${file}#${id}`;

/** Location in the URL hash: `#view` or `#file::view`, plus `/element` when one is selected. */
export interface Place {
  file: string;
  view: string;
  selected?: string;
}

/** The page a link without a file means: the first one that is not blank. */
const rootFile = (bundle: ViewerBundle) => (bundle.diagrams.find((d) => !d.modulesOnly) ?? bundle.diagrams[0])?.file;

export function readHash(bundle: ViewerBundle): Place {
  const root = rootFile(bundle) ?? '';
  let h = '';
  try {
    h = decodeURIComponent(location.hash.slice(1));
  } catch {
    // A malformed link opens the top view.
  }
  // `#view/selected` or `#file::view/selected`; the file may contain `/`, ids never do.
  const sep = h.indexOf('::');
  const file = sep >= 0 ? h.slice(0, sep) : root;
  const rest = sep >= 0 ? h.slice(sep + 2) : h;
  const slash = rest.indexOf('/');
  const view = slash >= 0 ? rest.slice(0, slash) : rest;
  const selected = slash >= 0 ? rest.slice(slash + 1) : '';
  if (!bundle.views[key(file, view)]) return { file: root, view: '' };
  return selected ? { file, view, selected } : { file, view };
}

export function writeHash(bundle: ViewerBundle, p: Place): void {
  const root = rootFile(bundle);
  const loc = p.file === root ? p.view : `${p.file}::${p.view}`;
  const h = loc + (p.selected ? `/${p.selected}` : '');
  const next = h ? `#${encodeURIComponent(h).replace(/%2F/g, '/').replace(/%3A/g, ':')}` : ' ';
  if (location.hash === next) return;
  try {
    history.replaceState(null, '', next === ' ' ? location.pathname + location.search : next);
  } catch {
    // Some hosts (sandboxed previews, opaque origins) refuse URL changes: navigation still works, links just aren't kept.
  }
}

/**
 * The element a node dropped at `point` (view coordinates) belongs in: the
 * innermost open frame under the point, else the container the view shows.
 * `exclude` is the dragged node, which can't go into itself or its contents.
 */
export function dropParent(view: View, point: { x: number; y: number }, exclude?: string, accepts: (element: string) => boolean = () => true): string {
  // The container a drill-in view shows can't leave it from here.
  if (exclude && exclude === view.id) return view.id.includes('.') ? view.id.slice(0, view.id.lastIndexOf('.')) : '';
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const inside = (n: ViewNode, id: string): boolean => {
    for (let p: ViewNode | undefined = n; p; p = p.parent ? byId.get(p.parent) : undefined) if (p.id === id) return true;
    return false;
  };
  let best: ViewNode | undefined;
  let bestDepth = -1;
  for (const n of view.nodes) {
    if (n.role !== 'frame' || !n.element || !accepts(n.element)) continue;
    if (exclude && inside(n, exclude)) continue;
    if (point.x < n.x || point.y < n.y || point.x > n.x + n.width || point.y > n.y + n.height) continue;
    let depth = 0;
    for (let p = n.parent; p; p = byId.get(p)?.parent) depth++;
    if (depth > bestDepth) {
      best = n;
      bestDepth = depth;
    }
  }
  return best?.element ?? view.id;
}
