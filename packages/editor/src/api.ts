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
