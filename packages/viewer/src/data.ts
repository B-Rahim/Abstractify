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
  const root = bundle.diagrams[0]?.file;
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
