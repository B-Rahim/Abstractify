import type { ProjectInput } from '@abstractify/core';

/** What `abstractify serve` sends: see packages/cli/src/serve.ts. */
export interface Snapshot {
  project: ProjectInput;
  versions: Record<string, string>;
  sidecars: Record<string, unknown>;
}

export interface Change {
  file: string;
  text: string | null;
  version: string | null;
}

export type WriteResult = { ok: true; version: string } | { ok: false; conflict: true; text: string | null; version: string | null } | { ok: false; error: string };

const token = () => document.querySelector<HTMLMetaElement>('meta[name="abstractify-token"]')?.content ?? '';

export async function loadSnapshot(): Promise<Snapshot> {
  const res = await fetch('/api/project', { headers: { 'x-abstractify-token': token() } });
  if (!res.ok) throw new Error(`Could not load the project (${res.status}). Is \`abstractify serve\` still running?`);
  return (await res.json()) as Snapshot;
}

/** Writes a file if it is still at `base`; a sidecar is written whatever its version. */
export async function writeFile(file: string, text: string, base: string | null): Promise<WriteResult> {
  const res = await fetch('/api/file', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-abstractify-token': token() },
    body: JSON.stringify({ file, text, base }),
  });
  return (await res.json()) as WriteResult;
}

/** Changes made on disk by someone else. Returns a function that stops listening. */
export function watchChanges(onChange: (c: Change) => void, onStatus: (connected: boolean) => void): () => void {
  const es = new EventSource(`/api/events?token=${encodeURIComponent(token())}`);
  es.onopen = () => onStatus(true);
  es.onerror = () => onStatus(false);
  es.onmessage = (e) => onChange(JSON.parse(e.data as string) as Change);
  return () => es.close();
}
