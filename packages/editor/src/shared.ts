import { buildProject } from '@abstractify/core';
import { buildBundle, upgradeSidecar, type Sidecar, type ViewerBundle } from '@abstractify/layout';
import { sidecarFile } from './model';

/** What an HTML export with its project holds (packages/cli/src/embed.ts writes it). */
export interface SharedProject {
  name: string;
  root: string;
  libraries: string[];
  files: Record<string, string>;
  /** The pictures, as data URIs, by their path in the project. */
  images: Record<string, string>;
}

export type Read = { ok: true; project: SharedProject } | { ok: false; error: string };

const strings = (v: unknown): Record<string, string> => Object.fromEntries(Object.entries(Object(v ?? {}) as object).filter((e): e is [string, string] => typeof e[1] === 'string'));

/** Reads the data in an HTML file's script `id`; the page's scripts never run. */
function data(doc: Document, id: string): Record<string, unknown> | undefined {
  const text = doc.getElementById(id)?.textContent;
  return text ? (Object(JSON.parse(text)) as Record<string, unknown>) : undefined;
}

/** The project in an HTML export called `file`, or why there is none. */
export function readShared(file: string, html: string): Read {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  try {
    const page = data(doc, 'abstractify-data');
    if (!page) return { ok: false, error: `${file} was not exported from Abstractify.` };
    const p = data(doc, 'abstractify-project');
    if (!p) return { ok: false, error: `${file} is for viewing only. Ask the sender to export it again with “Include the project”.` };
    if (p.version !== 1) return { ok: false, error: `${file} was made with a newer Abstractify. Update yours to open it.` };
    const images = Object.fromEntries(Object.entries(strings(page.images)).filter(([, uri]) => uri.startsWith('data:image/')));
    const project = { name: String(p.name || 'project'), root: String(p.root || 'main.abs'), libraries: Array.isArray(p.libraries) ? p.libraries.map(String) : [], files: strings(p.files), images };
    if (!Object.keys(project.files).some((f) => f.endsWith('.abs'))) throw new Error('no diagrams');
    return { ok: true, project };
  } catch {
    return { ok: false, error: `${file} is damaged and can’t be opened. Ask for it again.` };
  }
}

/** The project drawn for its picture: from its own files, as it will be once opened. */
export async function drawShared(p: SharedProject): Promise<ViewerBundle> {
  const files = Object.entries(p.files).flatMap(([file, text]) => (file.endsWith('.abs') ? [{ file, text }] : []));
  const project = buildProject({ name: p.name, root: p.root, libraries: p.libraries, files });
  const layouts: Record<string, Sidecar | undefined> = {};
  for (const { file } of files) {
    try {
      layouts[file] = upgradeSidecar(JSON.parse(p.files[sidecarFile(file)] ?? 'null') as Sidecar);
    } catch {
      // Laid out again.
    }
  }
  const { bundle } = await buildBundle(project, layouts).catch(() => buildBundle(project, {}));
  return { ...bundle, images: p.images };
}
