import type { ConnectionInfo, ElementInfo, View, ViewerBundle, ViewNode } from '@abstractify/layout';

export type { ConnectionInfo, ElementInfo, View, ViewerBundle, ViewNode };

/** Reads the bundle the CLI embedded in the page. In dev, fetches a sample. */
export async function loadBundle(): Promise<ViewerBundle> {
  const el = document.getElementById('abstractify-data');
  const raw = el?.textContent?.trim() ?? '';
  if (raw && !raw.startsWith('__ABSTRACTIFY')) return JSON.parse(raw) as ViewerBundle;
  const res = await fetch('/dev-bundle.json');
  if (!res.ok) throw new Error('No diagram data in this page. Export it with `abstractify export`.');
  return (await res.json()) as ViewerBundle;
}

export const key = (file: string, id: string) => `${file}#${id}`;

/** Location in the URL hash: `#view` or `#file::view`, plus `/element` when one is selected. */
export interface Place {
  file: string;
  view: string;
  selected?: string;
}

export function readHash(bundle: ViewerBundle): Place {
  const root = bundle.diagrams[0]?.file ?? '';
  const h = decodeURIComponent(location.hash.slice(1));
  const [loc, selected] = h.split('/');
  const [a, b] = (loc ?? '').split('::');
  const file = b !== undefined ? a! : root;
  const view = b !== undefined ? b : (a ?? '');
  if (!bundle.views[key(file, view)]) return { file: root, view: '' };
  return selected ? { file, view, selected } : { file, view };
}

export function writeHash(bundle: ViewerBundle, p: Place): void {
  const root = bundle.diagrams[0]?.file;
  const loc = p.file === root ? p.view : `${p.file}::${p.view}`;
  const h = loc + (p.selected ? `/${p.selected}` : '');
  const next = h ? `#${encodeURIComponent(h).replace(/%2F/g, '/').replace(/%3A/g, ':')}` : ' ';
  if (location.hash !== next) history.replaceState(null, '', next === ' ' ? location.pathname + location.search : next);
}
