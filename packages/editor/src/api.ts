import type { ProjectInput } from '@abstractify/core';

/** What `abstractify serve` sends: see packages/cli/src/serve.ts. */
export interface Snapshot {
  project: ProjectInput;
  configError?: string;
  versions: Record<string, string>;
  sidecars: Record<string, unknown>;
}

export interface Change {
  file: string;
  /** Set when another editor tab made the change. */
  by?: string;
  text: string | null;
  version: string | null;
}

export type WriteResult = { ok: true; version: string } | { ok: false; conflict: true; text: string | null; version: string | null; textVersion?: string | null } | { ok: false; error: string };

/** The diagram text a layout was laid out for (the server writes a layout only for the text on disk). */
export interface LayoutFor {
  file: string;
  version: string | null;
}

/** This tab, so the server does not send it back its own writes. */
const client = Math.random().toString(36).slice(2);

const token = () => document.querySelector<HTMLMetaElement>('meta[name="abstractify-token"]')?.content ?? '';

export async function loadSnapshot(): Promise<Snapshot> {
  const res = await fetch('/api/project', { headers: { 'x-abstractify-token': token() } });
  if (res.status === 403) throw new Error('The server was restarted: reload the page.');
  if (!res.ok) throw new Error(`Could not load the project (${res.status}). Is \`abstractify serve\` still running?`);
  return (await res.json()) as Snapshot;
}

/** Writes a file if it is still at `base`; a layout sidecar also only for the diagram text it names. */
export async function writeFile(file: string, text: string, base: string | null, layoutFor?: LayoutFor): Promise<WriteResult> {
  const body = JSON.stringify({ file, text, base, ...(layoutFor ? { for: layoutFor } : {}) });
  const res = await fetch('/api/file', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-abstractify-token': token(), 'x-abstractify-client': client },
    body,
    // A save made as the page closes (the last keys typed) still arrives; browsers allow it up to 64 KB.
    keepalive: body.length < 60_000,
  });
  try {
    return (await res.json()) as WriteResult;
  } catch {
    return { ok: false, error: `could not save ${file} (${res.status})` };
  }
}

/** Saves a picture in the project's `images/` folder; answers the path to name in `icon:`. */
export async function uploadImage(file: Blob & { name?: string }): Promise<{ ok: true; file: string } | { ok: false; error: string }> {
  if (file.size > 12 * 1024 * 1024) return { ok: false, error: 'pictures up to 12 MB' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const ext = file.type.split('/')[1]?.replace('svg+xml', 'svg').replace('jpeg', 'jpg') ?? 'png';
  const name = file.name && /\.[a-z0-9]+$/i.test(file.name) ? file.name : `pasted.${ext}`;
  const res = await fetch('/api/image', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-abstractify-token': token(), 'x-abstractify-client': client },
    body: JSON.stringify({ name, data: btoa(bin) }),
  });
  try {
    return (await res.json()) as { ok: true; file: string } | { ok: false; error: string };
  } catch {
    return { ok: false, error: `could not save the picture (${res.status})` };
  }
}

/** The project as one self-contained viewer page (File > Export as HTML). */
export async function exportHtml(): Promise<{ ok: true; html: string } | { ok: false; error: string }> {
  const res = await fetch('/api/export', { headers: { 'x-abstractify-token': token() } });
  if (res.ok) return { ok: true, html: await res.text() };
  try {
    return { ok: false, error: ((await res.json()) as { error?: string }).error ?? `error ${res.status}` };
  } catch {
    return { ok: false, error: `error ${res.status}` };
  }
}

/** Where the editor shows a picture of the project from: this server. */
export const imageUrl = (path: string) => `/api/image?file=${encodeURIComponent(path)}&token=${encodeURIComponent(token())}`;

/** Deletes a page (and its layout) if it is still at `base`. */
export async function removeFile(file: string, base: string): Promise<WriteResult> {
  const res = await fetch('/api/file', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json', 'x-abstractify-token': token(), 'x-abstractify-client': client },
    body: JSON.stringify({ file, base }),
  });
  try {
    return (await res.json()) as WriteResult;
  } catch {
    return { ok: false, error: `could not delete ${file} (${res.status})` };
  }
}

/**
 * Changes made by someone else (on disk, or by another tab). `onStatus` gets
 * `reconnected` after a lost connection: changes in between were missed.
 * Returns a function that stops listening.
 */
export function watchChanges(onChange: (c: Change) => void, onStatus: (connected: boolean, reconnected: boolean) => void): () => void {
  const es = new EventSource(`/api/events?token=${encodeURIComponent(token())}&client=${client}`);
  let lost = false;
  es.onopen = () => {
    onStatus(true, lost);
    lost = false;
  };
  es.onerror = () => {
    lost = true;
    onStatus(false, false);
  };
  es.onmessage = (e) => onChange(JSON.parse(e.data as string) as Change);
  return () => es.close();
}
